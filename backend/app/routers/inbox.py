"""Inbox (text + voice), customer-phone simulator, confirmation calls (F1), tracking (F3), parcels."""
import uuid
from fastapi import APIRouter, Depends, File, Form, HTTPException, UploadFile
from pydantic import BaseModel
from sqlmodel import Session, select
from ..db import get_session
from ..models import Message, Order, Parcel, Customer
from ..services import pipeline, replies, courier_mock
from ..services.address import clean
from ..services.parser import phone_valid, normalize_phone
from ..providers import stt, storage

r = APIRouter(prefix="/api")


class Incoming(BaseModel):
    text: str
    phone: str = ""
    sender: str = "customer"   # customer | owner
    channel: str = "text"      # text | voice


@r.post("/inbox/message")
def incoming(m: Incoming, s: Session = Depends(get_session)):
    if not m.text.strip():
        raise HTTPException(400, "Empty message")
    return pipeline.process_incoming(s, m.text.strip(), m.phone, m.sender, m.channel)


class OwnerReply(BaseModel):
    text: str


@r.post("/chats/{phone}/reply")
def owner_reply(phone: str, body: OwnerReply, s: Session = Depends(get_session)):
    """The owner types a reply in a customer chat. It still goes through the one approval gate:
    pressing Send is the owner's approval, so it is executed straight away and logged like any other."""
    import json
    from ..models import Draft
    from ..services import approval
    phone, text = normalize_phone(phone), body.text.strip()
    if not phone or not text:
        raise HTTPException(400, "Write a message first")
    # the assistant's suggested replies for this chat are no longer needed: the owner answered in their own words
    for d in s.exec(select(Draft).where(Draft.status == "pending", Draft.action == "send_reply")).all():
        if json.loads(d.payload or "{}").get("phone") == phone:
            approval.reject(s, d.id, reason="(owner replied in their own words)")
    o = s.exec(select(Order).where(Order.phone == phone).order_by(Order.id.desc())).first()
    d = approval.request_approval(s, "send_reply", {"phone": phone, "text": text, "intent": "owner"}, f"Your reply to {phone}", o.id if o else None)
    approval.execute_approved(s, d.id, actor="owner")
    return {"sent": True, "draft_id": d.id}


@r.post("/inbox/voice")
async def incoming_voice(file: UploadFile = File(...), phone: str = Form(""), sender: str = Form("customer"), s: Session = Depends(get_session)):
    """WhatsApp-style voice note: keep the recording, transcribe it (Whisper / Amazon Transcribe), then process like text."""
    data = await file.read()
    if len(data) < 1500:
        raise HTTPException(400, "Voice note was too short. Hold for at least a second.")
    try:
        text = stt.transcribe(data, file.filename or "note.webm")
    except Exception as e:
        raise HTTPException(502, f"Could not transcribe the voice note: {e}")
    if text is None:
        raise HTTPException(501, "Server speech-to-text is not set up (pip install faster-whisper, or STT_PROVIDER=transcribe).")
    if not text.strip():
        raise HTTPException(422, "Couldn't hear any words in that voice note. Try again a little closer to the mic.")
    from ..providers.audio import save_note
    saved = save_note(storage, data, f"voice_{uuid.uuid4().hex[:10]}")
    out = pipeline.process_incoming(s, text.strip(), phone, sender, "voice")
    m = s.get(Message, out["message_id"])
    m.audio_url = saved["url"]
    s.add(m)
    s.commit()
    return {**out, "transcript": text.strip(), "audio_url": saved["url"]}


@r.get("/messages")
def messages(phone: str = "", s: Session = Depends(get_session)):
    q = select(Message)
    if phone == "me":
        return s.exec(q.where(Message.sender == "owner").order_by(Message.id)).all()
    if phone:
        q = q.where(Message.phone == normalize_phone(phone)).order_by(Message.id)
        return s.exec(q).all()
    return s.exec(q.where(Message.direction == "in").order_by(Message.id.desc()).limit(60)).all()


class AddrIn(BaseModel):
    text: str
    city: str = ""


@r.post("/address/clean")
def address_clean(a: AddrIn):
    return clean(a.text, a.city)


@r.get("/customers")
def customers(s: Session = Depends(get_session)):
    return s.exec(select(Customer)).all()


# ---- F1 confirmation calls ----
@r.post("/calls/run")
def run_calls(s: Session = Depends(get_session)):
    waiting = s.exec(select(Order).where(Order.status.in_(["call_pending", "no_answer", "unclear"]))).all()
    orders = [o for o in waiting if phone_valid(o.phone)]
    skipped = [o for o in waiting if not phone_valid(o.phone)]   # can't call without a number: the owner adds one first
    for o in orders:
        o.status = "calling"
    s.commit()
    return {"queued": len(orders), "calls": [{"order_id": o.id, "name": o.customer_name, "phone": o.phone, "city": o.city} for o in orders],
            "skipped": [{"order_id": o.id, "name": o.customer_name or "Unknown"} for o in skipped]}


@r.get("/calls/waiting")
def calls_waiting(s: Session = Depends(get_session)):
    """Orders that still need a confirmation call (before Start calls rings them)."""
    q = select(Order).where(Order.status.in_(["call_pending", "no_answer", "unclear"])).order_by(Order.id)
    return [{"order_id": o.id, "name": o.customer_name or "Unknown", "phone": o.phone, "city": o.city, "cod_amount": o.cod_amount,
             "status": o.status, "has_phone": phone_valid(o.phone)} for o in s.exec(q).all()]


@r.get("/calls/queue")
def call_queue(phone: str = "", s: Session = Depends(get_session)):
    q = select(Order).where(Order.status == "calling")
    if phone:
        q = q.where(Order.phone == normalize_phone(phone))
    out = []
    for o in s.exec(q.order_by(Order.id)).all():
        out.append({"order": o.to_dict(), "script": replies.call_script(o), "scripts": replies.call_scripts(o), "menu": replies.IVR_MENU,
                    "reprompts": replies.call_reprompts(), "closings": {oc: replies.call_closings(oc) for oc in ("confirmed", "cancel_requested", "later")}})
    return out


class Answer(BaseModel):
    answer: str
    script: str = ""


class EchoIn(BaseModel):
    heard: str
    script: str


@r.post("/calls/echo-check")
def echo_check(e: EchoIn):
    """Speaker check: is this transcript the bot's own voice coming back through the mic?"""
    sc = pipeline.echo_score(e.heard, e.script)
    return {"echo": sc >= 0.6, "score": sc, "speaker": "bot (echo)" if sc >= 0.6 else "customer (human)"}


class PreviewIn(BaseModel):
    answer: str
    script: str = ""
    alternatives: list[str] = []


@r.post("/calls/classify")
def classify_preview(p: PreviewIn):
    """Dry run (nothing saved): who spoke and what they meant. Lets the call re-ask or ignore echoes before committing."""
    outcome, best = pipeline.classify_best([p.answer, *p.alternatives], p.script)
    echo = pipeline.echo_score(best, p.script)
    if echo >= 0.6 and pipeline.strip_prompt(best, p.script) and outcome in ("confirmed", "cancel_requested"):
        echo = 0.0  # the bot's words were in there, but so was a real answer after them
    sig = pipeline.machine_signals(best)
    return {"outcome": outcome, "text": best, "clean": pipeline.strip_prompt(best, p.script), "echo": echo >= 0.6, "echo_score": echo,
            "machine": bool(sig), "machine_signals": sig, "matched": pipeline.explain_answer(best, p.script),
            "speaker": "bot (echo)" if echo >= 0.6 else "machine" if sig else "human"}


@r.get("/calls/{order_id}/reprompt")
def reprompt(order_id: int, s: Session = Depends(get_session)):
    o = s.get(Order, order_id)
    return {"text": replies.call_reprompt(o) if o else "", "texts": replies.call_reprompts()}


@r.post("/calls/{order_id}/answer")
def answer_call(order_id: int, a: Answer, s: Session = Depends(get_session)):
    o = s.get(Order, order_id)
    if not o or o.status != "calling":
        raise HTTPException(400, "No active call for this order")
    return pipeline.record_call(s, o, a.answer, a.script)


PERSONA_ANSWER = {"confirm": "Ji haan bilkul, bhej dein", "cancel": "Nahi bhai maine order nahi kiya, cancel karo",
                  "no_answer": "", "unclear": "Abhi busy hoon baad mein baat karte hain",
                  "machine": "The number you have dialed is not available at the moment. Please try again later."}


@r.post("/calls/auto")
def auto_calls(s: Session = Depends(get_session)):
    """Simulate the remaining queued calls using each demo customer's persona."""
    res = []
    for o in s.exec(select(Order).where(Order.status == "calling")).all():
        c = s.exec(select(Customer).where(Customer.phone == o.phone)).first()
        persona = c.persona if c else ("no_answer" if o.risk_score > 60 else "confirm")
        res.append(pipeline.record_call(s, o, PERSONA_ANSWER[persona]))
    return res


# ---- F3 tracking ----
@r.get("/parcels")
def parcels(s: Session = Depends(get_session)):
    return [courier_mock.view(p) for p in s.exec(select(Parcel).order_by(Parcel.last_update)).all()]


@r.get("/track")
def track(q: str, s: Session = Depends(get_session)):
    p = pipeline.find_parcel(s, q, normalize_phone(q))
    lang = replies.detect_lang(q)
    return {"parcel": courier_mock.view(p) if p else None, "reply": replies.tracking(p, lang) if p else replies.not_found(lang)}
