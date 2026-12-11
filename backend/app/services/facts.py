"""Answers that come straight from the shop's own records, so they can go out instantly without approval.

Owner's policy: a question whose answer is a fact already in the database (where is my parcel, how much is my order,
what did I order, is it confirmed / shipped, tracking number, courier, delivery address) is answered at once.
Anything that needs a judgment (complaints, refunds, exchanges, cancellations, questions the records can't answer)
still becomes a Draft and waits for the owner's Approve. Nothing here changes an order: it only reads.
"""
import re
from typing import Optional

from sqlmodel import Session, select

from ..models import Order, Parcel
from . import replies

TOPICS = {
    "price": r"price|kitne\s+ka|kitne\s+ki|kitna|kitni|kitne\s+(?:paise|paisay|rupay|rupees)|amount|total|bill|cost|how\s+much|payment|raqam|قیمت|کتنے|کتنا|رقم",
    "items": r"kya\s+(?:order|mangwaya|manga)|what\s+(?:did\s+i|have\s+i)\s+order|order\s+(?:detail|details)|my\s+order\s+details|kya\s+kya|کیا\s+(?:آرڈر|منگوایا)",
    "status": r"status|confirm\s*(?:hua|ho\s+gaya|hai|kiya)|confirmed|ship(?:ped)?|dispatch|bhej\s+di(?:ya|a)|bheja|order\s+ka\s+k(?:y|i)a\s+bana|scene|k(?:y|i)a\s+(?:bana|hua|howa|update)|update\s+(?:do|dein|den|kya|kia|hai)|order\s+ki\s+update|kahan\s+tak\s+pohnch|is\s+my\s+order|order\s+(?:ho\s+gaya|hua)|کنفرم|بھیج\s+دیا",
    "tracking_no": r"tracking\s*(?:no|number|id|#)?|kis\s+courier|which\s+courier|courier\s+(?:kaun|kon|konsa|name)|ٹریکنگ|کوریئر",
    "address": r"address|kis\s+(?:address|pate|jagah)|pata\s+(?:kya|kia|sahi)|ایڈریس|پتہ",
}


def _topics(text: str) -> list[str]:
    t = (text or "").lower()
    return [k for k, rx in TOPICS.items() if re.search(rx, t)]


def _status_line(o: Order, ur: bool) -> str:
    st = o.status
    if ur:
        return {"draft": "mil gaya hai, confirmation call ke baad dispatch hoga",
                "call_pending": "mil gaya hai, hum confirm karne ke liye jald call karenge", "calling": "confirm karne ke liye abhi call ho rahi hai",
                "no_answer": "confirm nahi ho saka kyun ke call receive nahi hui. Hum dobara call karenge",
                "unclear": "abhi confirm hona baqi hai. Hum dobara call karenge", "machine": "abhi confirm hona baqi hai. Hum dobara call karenge",
                "confirmed": "confirm ho gaya hai aur jald dispatch hoga",
                "booked": f"{o.courier} se dispatch ho chuka hai" + (f" (tracking {o.tracking_id})" if o.tracking_id else ""),
                "cancel_requested": "ki cancellation request hamare paas hai", "cancelled": "cancel ho chuka hai", "rejected": "cancel ho chuka hai", "returning": "cancel ho gaya hai aur parcel wapas aa raha hai",
                }.get(st, "process ho raha hai")
    return {"draft": "has been received and ships after a quick confirmation call",
            "call_pending": "has been received. We'll call you shortly to confirm it", "calling": "is being confirmed on a call right now",
            "no_answer": "isn't confirmed yet because we couldn't reach you. We'll call again",
            "unclear": "isn't confirmed yet. We'll call you again", "machine": "isn't confirmed yet. We'll call you again",
            "confirmed": "is confirmed and will ship soon",
            "booked": f"has shipped with {o.courier}" + (f" (tracking {o.tracking_id})" if o.tracking_id else ""),
            "cancel_requested": "has a cancellation request with us", "cancelled": "has been cancelled", "rejected": "has been cancelled", "returning": "has been cancelled and the parcel is coming back to us",
            }.get(st, "is being processed")


def _address(o: Order) -> str:
    return o.address_raw or o.city or ""


def answer(s: Session, text: str, phone: str, intent: str, ai_topics: Optional[list[str]] = None) -> Optional[tuple[str, Optional[int]]]:
    """(reply, order_id) if the records answer the question, else None (the owner must decide).
    ai_topics: what the AI understood a vague message to be asking about, added to the keyword matches."""
    if intent in ("complaint", "refund", "cancel", "order") or not phone:
        return None
    topics = list(dict.fromkeys(_topics(text) + (ai_topics or [])))
    if intent != "tracking" and not topics:
        return None
    ur = replies.detect_lang(text) == "ur"
    o = s.exec(select(Order).where(Order.phone == phone).order_by(Order.id.desc())).first()
    p = s.exec(select(Parcel).where(Parcel.phone == phone).order_by(Parcel.id.desc())).first()
    newer = None  # a newer order that hasn't shipped yet, besides the parcel
    if o and p and p.order_id != o.id and o.status != "booked":
        if p.status in ("Delivered", "Returned"):
            p = None      # the old parcel is done: talk about the newest order
        else:
            newer = o     # the old parcel is still moving: report it, then the newer order
    if not o and not p:
        return (replies.not_found("ur" if ur else "en"), None) if intent == "tracking" else None

    parts: list[str] = []
    if intent == "tracking" or "tracking_no" in topics or ("status" in topics and o and o.status == "booked"):
        if p:
            parts.append(replies.tracking(p, "ur" if ur else "en"))
        elif o:
            parts.append(f"Aap ka order #{o.id} {_status_line(o, True)}." if ur else f"Your order #{o.id} {_status_line(o, False)}.")
    elif "status" in topics and o:
        parts.append(f"Aap ka order #{o.id} {_status_line(o, True)}." if ur else f"Your order #{o.id} {_status_line(o, False)}.")
    if o and ("price" in topics or "items" in topics):
        parts.append(f"Order #{o.id}: {o.items or 'items'}, total Rs. {o.cod_amount:,} cash on delivery." if not ur
                     else f"Order #{o.id}: {o.items or 'items'}, total {o.cod_amount:,} rupay, cash on delivery.")
    if o and "address" in topics and _address(o):
        parts.append(f"Delivery address: {_address(o)}." if not ur else f"Delivery address: {_address(o)}.")
    if newer and parts:
        parts.append(f"Aap ka naya order #{newer.id} {_status_line(newer, True)}." if ur else f"Your newer order #{newer.id} {_status_line(newer, False)}.")
    if not parts:
        return None
    return " ".join(parts), (o.id if o else p.order_id if p else None)


def context(s: Session, phone: str) -> str:
    """The customer's records in plain lines, for the AI to answer vague questions with real facts only."""
    if not phone:
        return ""
    o = s.exec(select(Order).where(Order.phone == phone).order_by(Order.id.desc())).first()
    p = s.exec(select(Parcel).where(Parcel.phone == phone).order_by(Parcel.id.desc())).first()
    lines = []
    if o:
        lines.append(f"Latest order #{o.id}: {o.items or 'items'}, Rs. {o.cod_amount} cash on delivery, city {o.city or 'unknown'}, "
                     f"address '{o.address_raw or 'unknown'}', status: {_status_line(o, False)}.")
    if p:
        lines.append(f"Parcel {p.tracking_id} with {p.courier}: {p.status}, last seen at {p.location}"
                     + (" (no movement for 3+ days)" if replies.is_stuck(p) else "") + ".")
    return "\n".join(lines)
