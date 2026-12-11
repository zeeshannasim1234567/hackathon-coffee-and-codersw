"""Orders, the approval queue (drafts), approval log and manifest export."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel
from sqlmodel import Session, select
from ..db import get_session
from ..models import Customer, Order, Draft, ApprovalLog, Message
from ..services import approval

r = APIRouter(prefix="/api")


@r.get("/orders")
def list_orders(s: Session = Depends(get_session)):
    return [o.to_dict() for o in s.exec(select(Order).order_by(Order.id.desc())).all()]


@r.get("/drafts")
def list_drafts(status: str = "pending", s: Session = Depends(get_session)):
    q = select(Draft).order_by(Draft.id.desc())
    if status != "all":
        q = q.where(Draft.status == status)
    out = []
    names = {c.phone: c.name for c in s.exec(select(Customer)).all()}
    for d in s.exec(q).all():
        x = d.to_dict()
        if d.order_id:
            o = s.get(Order, d.order_id)
            x["order"] = o.to_dict() if o else None
        if d.message_id:
            m = s.get(Message, d.message_id)
            x["message_text"] = m.text if m else ""
            x["message"] = {"text": m.text, "phone": m.phone, "sender": m.sender, "channel": m.channel, "audio_url": m.audio_url} if m else None
        o = x.get("order")
        phone = (o or {}).get("phone") or (x.get("message") or {}).get("phone") or x["payload"].get("phone", "")
        x["who"] = (o or {}).get("customer_name") or names.get(phone) or phone
        out.append(x)
    return out


class Decision(BaseModel):
    edits: dict | None = None
    actor: str = "owner"
    reason: str = ""


@r.post("/drafts/{draft_id}/approve")
def approve(draft_id: int, body: Decision, s: Session = Depends(get_session)):
    try:
        return approval.execute_approved(s, draft_id, body.actor, body.edits).to_dict()
    except approval.ApprovalError as e:
        raise HTTPException(400, str(e))


@r.post("/drafts/{draft_id}/reject")
def reject(draft_id: int, body: Decision, s: Session = Depends(get_session)):
    try:
        return approval.reject(s, draft_id, body.actor, body.reason).to_dict()
    except approval.ApprovalError as e:
        raise HTTPException(400, str(e))


class PhoneIn(BaseModel):
    phone: str


@r.post("/orders/{oid}/phone")
def set_phone(oid: int, body: PhoneIn, s: Session = Depends(get_session)):
    """Add or fix the customer's number (needed for the confirmation call). Changes no status."""
    from ..services.parser import normalize_phone, phone_valid
    from ..services import risk
    o = s.get(Order, oid)
    if not o:
        raise HTTPException(404, "Order not found")
    ph = normalize_phone(body.phone)
    if not phone_valid(ph):
        raise HTTPException(400, "That doesn't look like a Pakistani mobile number (like 0300 1234567)")
    o.phone = ph
    risk.score_order(s, o, use_llm=False)
    s.add(ApprovalLog(draft_id=0, action="edit_phone", decision="approved", actor="owner", details=f"Order #{o.id}: phone set to {ph}"))
    s.commit()
    return o.to_dict()


class CancelChoice(BaseModel):
    cancel: bool


@r.post("/orders/{oid}/cancel-request")
def decide_cancel(oid: int, body: CancelChoice, s: Session = Depends(get_session)):
    """The owner answers a customer's cancel request from the order card: cancel it, or keep it. Logged as an approval."""
    o = s.get(Order, oid)
    if not o or o.status != "cancel_requested":
        raise HTTPException(400, "This order has no open cancel request")
    d = s.exec(select(Draft).where(Draft.order_id == oid, Draft.action == "cancel_order", Draft.status == "pending")).first() \
        or approval.request_approval(s, "cancel_order", {}, f"Cancel #{o.id} {o.customer_name} (customer asked)", o.id)
    if body.cancel:
        return approval.execute_approved(s, d.id).to_dict()
    return approval.reject(s, d.id, reason="(kept the order)").to_dict()


@r.get("/approvals")
def approval_log(s: Session = Depends(get_session)):
    return s.exec(select(ApprovalLog).order_by(ApprovalLog.id.desc()).limit(50)).all()


@r.post("/manifest/request")
def request_manifest(s: Session = Depends(get_session)):
    n = len(s.exec(select(Order).where(Order.status == "booked")).all())
    if not n:
        raise HTTPException(400, "No booked orders to export")
    d = approval.request_approval(s, "export_manifest", {"count": n}, f"Export courier manifest ({n} booked orders)")
    return d.to_dict()
