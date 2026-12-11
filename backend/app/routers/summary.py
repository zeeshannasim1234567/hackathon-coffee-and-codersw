"""F4 daily owner summary, TTS/STT endpoints, config and demo reset."""
from collections import defaultdict
from datetime import datetime
from fastapi import APIRouter, Depends, File, HTTPException, UploadFile
from fastapi.responses import Response
from pydantic import BaseModel
from sqlmodel import Session, select
from .. import config
from ..db import get_session
from ..models import Activity, ApprovalLog, CallLog, Customer, Draft, Message, Order, Parcel
from ..providers import llm, stt, tts
from ..services import courier_mock

r = APIRouter(prefix="/api")


@r.get("/summary")
def summary(s: Session = Depends(get_session)):
    parcels = s.exec(select(Parcel)).all()
    stuck = [courier_mock.view(p) for p in parcels if courier_mock.is_stuck(p)]
    unpaid = defaultdict(lambda: {"amount": 0, "parcels": 0})
    for p in parcels:
        if p.status == "Delivered" and not p.cod_settled:
            unpaid[p.courier]["amount"] += p.cod_amount
            unpaid[p.courier]["parcels"] += 1
    orders = s.exec(select(Order)).all()
    pending = len(s.exec(select(Draft).where(Draft.status == "pending")).all())
    risky = [o for o in orders if o.risk_score > 60 and o.status not in ("cancelled", "rejected", "booked")]
    calls = len([o for o in orders if o.status in ("call_pending", "calling", "no_answer", "unclear")])
    acts = s.exec(select(Activity)).all()
    mins, rs = sum(a.minutes_saved for a in acts), sum(a.rs_saved for a in acts)
    unpaid_total = sum(v["amount"] for v in unpaid.values())
    top = max(unpaid.items(), key=lambda kv: kv[1]["amount"]) if unpaid else None
    ur = (f"Aaj ki report: {len(stuck)} parcel ruke hue hain. "
          f"Couriers ke paas Rs. {unpaid_total:,} COD ab tak baqi hai"
          + (f", sab se zyada {top[0]} ke paas Rs. {top[1]['amount']:,}" if top else "") + ". "
          f"{pending} kaam aap ki approval ka intezar kar rahe hain, {calls} confirmation calls baqi hain, "
          f"aur {len(risky)} order risky lag rahe hain. Aaj COD Shield ne aap ke takreeban {int(mins)} minute bachaye.")
    h = datetime.now().hour
    hello = "Good morning" if h < 12 else "Good afternoon" if h < 17 else "Good evening"
    num = lambda n, one, many: f"{n} {one if n == 1 else many}"
    parts = [f"{hello}. Here's your shop today."]
    if pending:
        parts.append(f"{num(pending, 'decision is', 'decisions are')} waiting for you.")
    if risky:
        parts.append(f"{num(len(risky), 'order looks', 'orders look')} risky, so check them before they ship.")
    if stuck:
        parts.append(f"{num(len(stuck), 'parcel has', 'parcels have')} stopped moving with the courier.")
    if unpaid_total:
        parts.append(f"Couriers still owe you Rs. {unpaid_total:,} of cash on delivery" + (f", most of it {top[0]}." if top else "."))
    if calls:
        parts.append(f"{num(calls, 'confirmation call is', 'confirmation calls are')} still to be made.")
    if mins:
        parts.append(f"The assistant has saved you about {int(mins)} minutes so far.")
    en = " ".join(parts)
    from ..services.urdu import to_urdu
    urdu = (f"آج کی رپورٹ۔ {len(stuck)} پارسل رکے ہوئے ہیں۔ کوریئرز کے پاس {unpaid_total:,} روپے ابھی باقی ہیں"
            + (f"، سب سے زیادہ {to_urdu(top[0])} کے پاس" if top else "") + "۔ "
            f"{pending} کام آپ کی منظوری کا انتظار کر رہے ہیں، {calls} تصدیقی کالز باقی ہیں، اور {len(risky)} آرڈر مشکوک لگ رہے ہیں۔ "
            f"آج کوڈ شیلڈ نے آپ کے تقریباً {int(mins)} منٹ بچائے۔")
    return {"date": datetime.now().strftime("%d %b %Y"), "text_ur": ur, "text_urdu": urdu, "text_en": en, "stuck": stuck,
            "unpaid_by_courier": [{"courier": k, **v} for k, v in sorted(unpaid.items())], "unpaid_total": unpaid_total,
            "pending_approvals": pending, "calls_pending": calls,
            "risky_orders": [o.to_dict() for o in risky],
            "status_counts": {st: len([o for o in orders if o.status == st]) for st in {o.status for o in orders}},
            "minutes_saved": round(mins), "rs_saved": rs, "demo": True}


@r.get("/stats")
def stats(s: Session = Depends(get_session)):
    acts = s.exec(select(Activity)).all()
    return {"minutes_saved": round(sum(a.minutes_saved for a in acts)), "rs_saved": sum(a.rs_saved for a in acts),
            "pending": len(s.exec(select(Draft).where(Draft.status == "pending")).all())}


@r.get("/feed")
def feed(s: Session = Depends(get_session)):
    """What the assistant did on its own + what the owner decided, newest first."""
    names = {c.phone: c.name for c in s.exec(select(Customer)).all()}
    orders = {o.id: o for o in s.exec(select(Order)).all()}
    out = [{"at": a.at.isoformat(), "who": "ai", "kind": a.kind, "text": a.note, "minutes": a.minutes_saved, "rs": a.rs_saved}
           for a in s.exec(select(Activity)).all() if a.kind not in ("call", "parse")]
    for c in s.exec(select(CallLog)).all():
        o = orders.get(c.order_id)
        out.append({"at": c.at.isoformat(), "who": "ai", "kind": "call", "outcome": c.outcome,
                    "text": f"Called {o.customer_name if o else 'customer'}" + (f" ({o.city})" if o and o.city else ""), "minutes": 4, "rs": 0})
    for l in s.exec(select(ApprovalLog)).all():
        out.append({"at": l.at.isoformat(), "who": "you", "kind": l.action, "decision": l.decision, "text": l.details})
    for m in s.exec(select(Message).where(Message.auto == True)).all():  # noqa: E712
        out.append({"at": m.created_at.isoformat(), "who": "ai", "kind": "auto_reply", "text": f"Answered {names.get(m.phone, m.phone)} automatically", "quote": m.text})
    out = [x for x in out if not (x["who"] == "ai" and x["kind"] == "tracking")]  # shown as auto_reply with the quote
    return sorted(out, key=lambda x: x["at"], reverse=True)[:40]


@r.get("/threads")
def threads(s: Session = Depends(get_session)):
    """Chats grouped by customer phone, like WhatsApp. The owner's own voice/text orders are one thread ("me")."""
    names = {c.phone: c.name for c in s.exec(select(Customer)).all()}
    for o in s.exec(select(Order)).all():
        names.setdefault(o.phone, o.customer_name)
    pending = {d.message_id for d in s.exec(select(Draft).where(Draft.status == "pending")).all() if d.message_id}
    by: dict = {}
    for m in s.exec(select(Message).order_by(Message.created_at)).all():
        key = m.phone if m.sender != "owner" and m.phone else "me"
        t = by.setdefault(key, {"phone": "" if key == "me" else key, "key": key,
                                "name": "My notes & voice orders" if key == "me" else names.get(key) or key,
                                "count": 0, "pending": 0})
        t.update(last=m.text, last_at=m.created_at.isoformat(), last_dir=m.direction, last_voice=m.channel == "voice")
        t["count"] += 1
        t["pending"] += m.id in pending
    return sorted(by.values(), key=lambda t: t["last_at"], reverse=True)


class TTSIn(BaseModel):
    text: str
    kind: str = ""
    voice: str = ""   # optional pick from tts.ALLOWED (the Urdu voice chosen in the UI)
    gap: str = "natural"  # pause between sentences: short | natural | off


@r.post("/tts")
def speak(t: TTSIn):
    try:
        audio = tts.synthesize(t.text, t.kind, t.voice, t.gap)
    except Exception as e:
        raise HTTPException(502, f"TTS failed: {e}")
    return Response(audio, media_type="audio/mpeg") if audio else Response(status_code=204)


class PrefetchIn(BaseModel):
    items: list[TTSIn]


@r.post("/tts/prefetch")
def tts_prefetch(p: PrefetchIn):
    """Warm the voice cache in the background (called while the phone is ringing), so the bot answers instantly."""
    import threading
    def work(it):
        try:
            tts.synthesize(it.text, it.kind, it.voice, it.gap)
        except Exception:  # noqa: BLE001
            pass
    for it in p.items[:12]:  # in parallel: the neural voice service takes 2-7 s per clip
        threading.Thread(target=work, args=(it,), daemon=True).start()
    return {"queued": len(p.items[:12]), "engine": tts.engine()}


@r.post("/stt")
async def transcribe(file: UploadFile = File(...), lang: str = "", hint: str = ""):
    try:
        text = stt.transcribe(await file.read(), file.filename or "voice.webm", (lang or "").split("-")[0] or None, hint)
    except Exception as e:
        raise HTTPException(502, f"STT failed: {e}")
    if text is None:
        raise HTTPException(501, "Server speech-to-text is not set up (install faster-whisper or set STT_PROVIDER=transcribe). Use the buttons or type.")
    return {"text": text}


@r.get("/config")
def cfg():
    return {"llm": llm.name(), "stt": config.STT_PROVIDER, "server_stt": stt.engine(), "tts": tts.engine(), "voice": tts.info(), "storage": config.STORAGE,
            "shop": config.SHOP_NAME, "demo": True}


@r.post("/demo/reset")
def reset():
    from seed.seed import run
    run()
    return {"ok": True}



@r.post("/client-log")
def client_log(entry: dict):
    """Playback problems reported by the browser (for debugging the demo); printed and kept in exports/client.log."""
    import json
    from datetime import datetime
    line = json.dumps({"at": datetime.now().isoformat(timespec="seconds"), **{k: str(v)[:300] for k, v in entry.items()}}, ensure_ascii=False)
    print("CLIENT", line)
    from .. import config
    config.EXPORT_DIR.mkdir(parents=True, exist_ok=True)
    with open(config.EXPORT_DIR / "client.log", "a", encoding="utf-8") as f:
        f.write(line + "\n")
    return {"ok": True}
