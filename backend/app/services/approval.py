"""THE single approval gate. Every risky action (message a customer, book, cancel, export) is a Draft
created by request_approval() and only ever executed by execute_approved() after the owner clicks Approve."""
import csv
import io
import json
from datetime import datetime
from uuid import uuid4
from sqlmodel import Session, select
from ..models import Draft, ApprovalLog, Order, Message, Parcel, Activity, now
from ..providers import storage
from . import courier_mock, replies, risk
from .address import clean
from .parser import phone_valid, normalize_phone
from .. import config


class ApprovalError(Exception):
    pass


ONE_PER_ORDER = ("book_order", "dispatch", "cancel_order", "return_parcel")   # one open decision of each kind per order


def request_approval(s: Session, action: str, payload: dict, title: str, order_id=None, message_id=None) -> Draft:
    if action in ONE_PER_ORDER and order_id:
        old = s.exec(select(Draft).where(Draft.action == action, Draft.order_id == order_id, Draft.status == "pending")).first()
        if old:   # e.g. a second confirmation call: refresh the open decision instead of adding a duplicate
            old.payload, old.title, old.created_at = json.dumps(payload, ensure_ascii=False), title, now()
            old.message_id = message_id or old.message_id
            s.add(old); s.commit(); s.refresh(old)
            return old
    d = Draft(action=action, payload=json.dumps(payload, ensure_ascii=False), title=title, order_id=order_id, message_id=message_id)
    s.add(d)
    s.commit()
    s.refresh(d)
    return d


def _send(s: Session, phone: str, text: str, order_id=None, draft_id=None, auto=False):
    """The ONLY function that sends a message to a customer (mock WhatsApp: shows up in the Customer phone)."""
    if phone and text:
        s.add(Message(phone=phone, sender="shop", direction="out", text=text, order_id=order_id, draft_id=draft_id, auto=auto))


def send_auto_status(s: Session, phone: str, text: str, order_id=None):
    """Read-only facts from the records (parcel, price, order status, address) are the one allowed auto-send (owner's policy)."""
    _send(s, phone, text, order_id, auto=True)


def _book_order(s, d, p):
    o = s.get(Order, d.order_id)
    for k in ("customer_name", "phone", "city", "items", "qty", "cod_amount", "courier", "address_raw"):
        if k in p.get("order", {}) and not (k == "phone" and not p["order"][k]):   # a blank never erases a number added later
            setattr(o, k, normalize_phone(p["order"][k]) if k == "phone" else p["order"][k])
    if "address" in p.get("order", {}):
        a = p["order"]["address"]
        base = clean(o.address_raw, o.city)
        base.update({k: v for k, v in a.items() if k in ("house", "street", "area", "landmark", "city", "province")})
        o.address_json = json.dumps(base, ensure_ascii=False)
    if not phone_valid(o.phone):
        raise ApprovalError("Add the customer's phone number first: the confirmation call needs it. Tap Edit to add it.")
    o.status = "call_pending"
    risk.score_order(s, o, use_llm=False)
    _send(s, o.phone, p.get("reply", ""), o.id, d.id)
    s.add(Activity(kind="order_booked", minutes_saved=4, note="Order parsed & typed for you"))
    return {"order_id": o.id, "status": o.status}


def _dispatch(s, d, p):
    o = s.get(Order, d.order_id)
    if o.status not in ("confirmed", "unclear", "no_answer", "call_pending"):
        raise ApprovalError(f"Order is {o.status}, cannot dispatch")
    parcel = courier_mock.book(o)
    s.add(parcel)
    o.tracking_id, o.status = parcel.tracking_id, "booked"
    _send(s, o.phone, replies.dispatch(o, parcel.tracking_id), o.id, d.id)
    s.add(Activity(kind="dispatch", minutes_saved=3, note="Booked on courier (mock)"))
    return {"tracking_id": parcel.tracking_id}


def _cancel(s, d, p):
    o = s.get(Order, d.order_id)
    o.status = "cancelled"
    _send(s, o.phone, p.get("reply") or replies.cancelled(o), o.id, d.id)
    s.add(Activity(kind="cancel", rs_saved=config.RETURN_SHIPPING_COST, note="Refused-COD shipping avoided"))
    return {"order_id": o.id, "status": "cancelled"}


def _send_reply(s, d, p):
    _send(s, p["phone"], p["text"], d.order_id, d.id)
    if p.get("intent") != "owner":  # the owner's own typed reply saved no time
        s.add(Activity(kind="reply", minutes_saved=2, note="Reply drafted for you"))
    return {"sent": True}


def _export(s, d, p):
    orders = s.exec(select(Order).where(Order.status == "booked")).all()
    buf = io.StringIO()
    w = csv.writer(buf)
    w.writerow(["DEMO DATA - not real customers"])
    w.writerow(["order_id", "tracking_id", "courier", "consignee", "phone", "city", "address", "items", "qty", "cod_amount"])
    for o in orders:
        a = json.loads(o.address_json or "{}")
        addr = ", ".join(x for x in [a.get("house"), a.get("street") and f"Street {a['street']}", a.get("area"), a.get("landmark")] if x) or o.address_raw
        w.writerow([o.id, o.tracking_id, o.courier, o.customer_name, o.phone, o.city, addr, o.items, o.qty, o.cod_amount])
    name = f"manifest_{datetime.now():%Y%m%d_%H%M%S}_{uuid4().hex}.csv"
    res = storage.save(name, buf.getvalue().encode("utf-8"))
    s.add(Activity(kind="manifest", minutes_saved=2 * max(1, len(orders)), note="Courier manifest prepared"))
    return {**res, "count": len(orders), "file": name}


def _return_parcel(s, d, p):
    """A shipped order the customer wants to cancel. The owner picks: call the parcel back, or let delivery go ahead."""
    o = s.get(Order, d.order_id)
    if p.get("choice") == "keep":
        _send(s, o.phone, p.get("keep_reply") or replies.keep_sale(o), o.id, d.id)
        return {"order_id": o.id, "choice": "keep"}
    parcel = s.exec(select(Parcel).where(Parcel.order_id == o.id)).first()
    if parcel and parcel.status not in ("Delivered", "Returned"):
        parcel.status, parcel.location, parcel.last_update = "Returning", f"Coming back to {o.courier} origin", now()
    o.status = "returning"
    _send(s, o.phone, p.get("reply") or replies.send_back(o), o.id, d.id)
    s.add(Activity(kind="cancel", note="Shipped parcel called back before a refused delivery"))
    return {"order_id": o.id, "choice": "return"}


HANDLERS = {"book_order": _book_order, "dispatch": _dispatch, "cancel_order": _cancel, "return_parcel": _return_parcel,
            "send_reply": _send_reply, "export_manifest": _export}


def execute_approved(s: Session, draft_id: int, actor: str = "owner", edits: dict | None = None) -> Draft:
    d = s.get(Draft, draft_id)
    if not d:
        raise ApprovalError("Draft not found")
    if d.status != "pending":
        raise ApprovalError(f"Draft already {d.status}")
    p = json.loads(d.payload)
    if edits:
        for k, v in edits.items():
            p[k] = {**p.get(k, {}), **v} if isinstance(v, dict) and isinstance(p.get(k), dict) else v
        d.payload = json.dumps(p, ensure_ascii=False)
    try:
        result = HANDLERS[d.action](s, d, p)
        d.status = "approved"
    except ApprovalError:
        s.rollback()
        raise
    d.result = json.dumps(result, ensure_ascii=False)
    s.add(ApprovalLog(draft_id=d.id, action=d.action, decision="approved", actor=actor,
                      details=d.title + (" (edited)" if edits else "")))
    s.commit()
    s.refresh(d)
    return d


def reject(s: Session, draft_id: int, actor: str = "owner", reason: str = "") -> Draft:
    d = s.get(Draft, draft_id)
    if not d or d.status != "pending":
        raise ApprovalError("Draft not pending")
    d.status = "rejected"
    if d.action == "book_order" and d.order_id:
        s.get(Order, d.order_id).status = "rejected"
    if d.action == "cancel_order" and d.order_id and (o := s.get(Order, d.order_id)) and o.status == "cancel_requested":
        o.status = "confirmed"  # the owner chose to keep the order: it goes back to Ready to ship (shipping still needs Approve)
    s.add(ApprovalLog(draft_id=d.id, action=d.action, decision="rejected", actor=actor, details=f"{d.title} {reason}".strip()))
    s.commit()
    s.refresh(d)
    return d
