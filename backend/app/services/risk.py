"""Explainable COD risk 0-100: deterministic rules (always) blended 70/30 with an LLM opinion (if available)."""
import json
import re
from pydantic import AliasChoices, BaseModel, Field
from sqlmodel import Session, select
from ..models import Customer, Order
from ..providers import llm
from .parser import phone_valid

SUSPECT = r"\b(urgent|jaldi|abhi\s+bhejo|foran|fauran|asap|kal\s+tak\s+zaroor|advance\s+nahi|check\s+kar\s+ke\s+paise)\b"


def band(score: int) -> str:
    return "safe" if score <= 30 else "check" if score <= 60 else "risky"


def compute(order: dict, addr: dict, hist: dict, call_outcome: str = "") -> tuple[int, list[dict]]:
    r: list[tuple[int, str]] = []
    first = hist.get("delivered", 0) == 0 and hist.get("refused", 0) == 0
    cod = order.get("cod_amount", 0) or 0
    if first:
        r.append((15, "First-time customer, no order history"))
        if cod >= 5000:
            r.append((15, f"High COD (Rs. {cod:,}) on a first order"))
    elif cod >= 15000:
        r.append((8, f"Very high COD (Rs. {cod:,})"))
    if hist.get("refused", 0):
        r.append((min(40, 20 * hist["refused"]), f"Refused {hist['refused']} earlier {'order' if hist['refused'] == 1 else 'orders'} at the door"))
    if hist.get("delivered", 0) >= 2 and not hist.get("refused"):
        r.append((-15, f"Trusted buyer: {hist['delivered']} earlier orders delivered"))
    if not phone_valid(order.get("phone", "")):
        r.append((25, "Phone number is invalid or incomplete"))
    if hist.get("names_on_phone", 0) >= 2:
        r.append((20, f"Same phone used with {hist['names_on_phone']} different names"))
    conf = addr.get("confidence", 0)
    if addr.get("landmark_only"):
        r.append((15, "Address is only a landmark, with no house or street number"))
    elif conf < 0.5:
        r.append((15, f"Address is incomplete (only {int(conf * 100)}% of the details)"))
    if not order.get("city"):
        r.append((10, "City is missing"))
    if (order.get("qty") or 1) >= 8:
        r.append((10, f"Large quantity for one buyer ({order['qty']} items)"))
    if re.search(SUSPECT, order.get("raw_text", ""), re.I):
        r.append((10, "Pushy wording like 'urgent' or 'send now'"))
    # Call outcome policy. The call is the strongest evidence we have, so it can override the order signals:
    #   cancel / machine -> 100 (do not ship: the buyer refused, or no human ever confirmed the order)
    #   no answer -> at least 70 (Risky: unverified)   unclear -> at least 45 (Check)   confirmed -> -35
    co = {"confirmed": (-35, "Customer confirmed the order on the call", None),
          "cancel_requested": (100, "Customer asked to cancel on the call: do not ship", 100),
          "machine": (100, "A machine answered (voicemail, network message or bot), so no human confirmed the order", 100),
          "no_answer": (40, "Did not answer the confirmation call, so the order is unverified", 70),
          "unclear": (25, "Answer on the call was unclear, so the order is unverified", 45)}.get(call_outcome)
    if co:
        r.append(co[:2])
    score = max(0, min(100, 5 + sum(p for p, _ in r)))
    if co and co[2] is not None:
        score = max(score, co[2])
    reasons = [{"points": p, "text": t} for p, t in sorted(r, key=lambda x: -abs(x[0]))]
    return score, reasons


class LLMRisk(BaseModel):
    # models name these fields differently ("risk_score", "explanation"...): accept the common spellings
    score: int = Field(validation_alias=AliasChoices("score", "risk_score", "risk"))
    reason: str = Field(default="", validation_alias=AliasChoices("reason", "explanation", "reasons", "why"))


def history(s: Session, phone: str, exclude_order: int | None = None, current_name: str = "") -> dict:
    c = s.exec(select(Customer).where(Customer.phone == phone)).first() if phone else None
    names = {o.customer_name.strip().lower().split()[0] for o in s.exec(select(Order).where(Order.phone == phone)).all()
             if o.customer_name and o.id != exclude_order} if phone else set()
    if c:
        names.add(c.name.lower().split()[0])
    if current_name:
        names.add(current_name.strip().lower().split()[0])
    return {"delivered": c.delivered if c else 0, "refused": c.refused if c else 0, "names_on_phone": len(names)}


def score_order(s: Session, o: Order, use_llm: bool = True) -> None:
    d = o.to_dict()
    h = history(s, o.phone, o.id, o.customer_name)
    sc, reasons = compute(d, d["address"], h, o.call_outcome)
    if use_llm and llm.available():
        ai = llm.json_call(
            "You are a COD fraud analyst for Pakistani e-commerce. Score refusal/fake-order risk 0-100 and give one short reason in plain English.",
            json.dumps({"order": {k: d[k] for k in ("customer_name", "phone", "city", "items", "qty", "cod_amount", "raw_text", "call_outcome")},
                        "address": d["address"], "history": h}), LLMRisk)
        if ai:
            sc = round(0.7 * sc + 0.3 * max(0, min(100, ai.score)))
            reasons.append({"points": 0, "text": f"AI: {ai.reason}"})
    o.risk_score, o.risk_reasons = sc, json.dumps(reasons, ensure_ascii=False)
