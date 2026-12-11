"""Incoming message -> intent -> order draft / auto status reply / reply draft. Plus confirmation-call logic (F1)."""
import json
import re
from functools import lru_cache
from pydantic import BaseModel
from sqlmodel import Session, select
from ..models import Message, Order, Parcel, CallLog, Activity, Customer
from ..providers import llm
from .. import config
from . import approval, replies, risk
from .address import clean
from .parser import parse, normalize_phone, PRODUCTS
from . import facts

INTENTS = {
    "refund": r"refund|paise\s*wapi?s|paisay\s*wapis|exchange|badal|tabdeel|واپس|ریفنڈ|ایکسچینج|بدل|तबदील|रिफंड",
    "complaint": r"kharab|kharaab|damage|damaged|ghalat|galat|wrong|toota|tuta|phat|complain|shikayat|bekar|bakwas|fake|nakli|chhota|chota\s+size|شکایت|خراب|ٹوٹا|ٹوٹی|غلط|نقلی|چھوٹا|बेकार|खराब|टूटा",
    "cancel": r"cancel|mat\s+bhej|nahi\s+chahiye|nahin\s+chahiye|nai\s+chahiye|order\s+khatam|کینسل|کنسل|کینسَل|منسوخ|نہیں\s+چاہیے|نہیں\s+چاہئے|مت\s+بھیج|کینسل|कैंसल|कैंसिल|नहीं\s+चाहिए",
    "tracking": r"where.{0,12}(?:parcel|order|package)|parcel.{0,10}status|when.{0,20}(?:arrive|deliver|come)|kahan|kahaan|kidhar|status|track|pohanch|pahunch|pohnch|kab\s+(?:tak\s+)?(?:aaye|aye|ayega|aayega|milega|pohnchega)|delivery\s+kab|where\s+is|کہاں|پارسل\s+کب"
                r"|delivery\s+(?:ka\s+)?(?:time|din|date)|kab\s+(?:tak|aaye|aayega|ayega|milega|pohnchega|ayegi|aayegi|milegi|deliver)"
                r"|kitne\s+din|when\s+will|how\s+long|(?:aaya|aya|mila)\s+nahi|nahi\s+(?:aaya|aya|mila)|ڈیلیوری\s+کب|کب\s+(?:آئے|ملے)",
}


class Understanding(BaseModel):
    intent: str
    topics: list[str] = []


AI_READ = (
    "You read WhatsApp messages (text, or a voice-note transcript) sent by a customer to a small Pakistani online shop that sells "
    "cash-on-delivery. The message may be English, Roman Urdu, Urdu script or Hindi script, full of spelling mistakes, slang or "
    "vague wording. Work out what the customer MEANS, not the exact words. Return JSON {\"intent\": ..., \"topics\": [...]}.\n"
    "intent is one of: order (placing a NEW order and names items), tracking (where is my parcel, when will it come, has it shipped), "
    "complaint (damaged, wrong item, late, rude rider, unhappy), cancel (does not want the order any more, in any wording, e.g. "
    "'rehne do', 'zaroorat nahi rahi', 'mind change ho gaya', 'mat bhejna'), refund (money back or exchange), "
    "other (greetings, thanks, anything else).\n"
    "topics lists the facts from the shop's records the customer is asking about, if any: price (how much / total / bill), "
    "items (what they ordered), status (is it confirmed / shipped / what happened to my order), tracking_no (tracking number or "
    "which courier), address (which delivery address). Use [] if they ask none of these.")
INTENT_NAMES = ("order", "tracking", "complaint", "cancel", "refund", "other")


def _rules(text: str) -> str:
    t = text.lower()
    words = set(re.findall(r"[\w-]+", t))
    has_order = (bool(re.search(r"\b(cod|order|chahiye|bhej|bhejna|bhejdo|mangwana|book)\b|چاہیے|آرڈر|بھیج", t)) or bool(words & set(PRODUCTS))) \
        and bool(re.search(r"\d|\b(ek|aik|do|teen|char)\b", t))
    for k in ("refund", "complaint", "cancel"):
        if re.search(INTENTS[k], t):
            return k
    if re.search(INTENTS["tracking"], t) or re.search(r"\b(TCS|LP|PX|TRX|MP)\d{6,}\b", text, re.I):
        return "tracking"
    if has_order or re.search(r"03\d{2}[\s-]?\d{7}", t):
        return "order"
    return ""


def understand(text: str, sender: str) -> tuple[str, list[str]]:
    """(intent, record topics). With an AI on (Grok / Claude / Bedrock) the AI reads the meaning first, so vague wording
    still lands on the right action; the keyword rules are the fallback when no AI is set or it fails."""
    if sender == "owner":
        return "order", []
    if llm.available():
        ai = llm.json_call(AI_READ, text, Understanding)
        if ai and ai.intent in INTENT_NAMES:
            topics = [x for x in ai.topics if x in facts.TOPICS]
            if ai.intent == "order":
                # a new order needs something concrete (an amount or quantity); otherwise the owner replies,
                # and an order-like message is never answered from an OLD order's records
                if _rules(text) == "order" or re.search(r"\d", text):
                    return "order", []
                return "other", topics
            return ai.intent, topics
    return _rules(text) or "other", []


def classify(text: str, sender: str) -> str:
    return understand(text, sender)[0]


def find_parcel(s: Session, text: str, phone: str):
    m = re.search(r"\b((?:TCS|LP|PX|TRX|MP|CS)\d{6,})\b", text, re.I)
    if m:
        p = s.exec(select(Parcel).where(Parcel.tracking_id == m.group(1).upper())).first()
        if p:
            return p
    for ph in {phone, normalize_phone(re.search(r"(\+?92|0)?3\d{2}[\s-]?\d{7}", text).group(0)) if re.search(r"(\+?92|0)?3\d{2}[\s-]?\d{7}", text) else ""}:
        if ph:
            p = s.exec(select(Parcel).where(Parcel.phone == ph).order_by(Parcel.booked_at.desc())).first()
            if p:
                return p
    return None


def create_order(s: Session, text: str, phone: str, source: str, sender: str, msg_id: int | None = None) -> dict:
    po, engine = parse(text)
    if not po.phone and sender == "customer":
        po.phone = phone  # customer wrote from their own number
    addr = clean(po.address, po.city)
    if not po.city and addr["city"]:
        po.city = addr["city"]
    o = Order(source=source, raw_text=text, customer_name=po.customer_name, phone=po.phone, city=po.city,
              address_raw=po.address, address_json=json.dumps(addr, ensure_ascii=False), items=po.items, qty=po.qty,
              cod_amount=po.cod_amount, courier=po.courier or "TCS", status="draft")
    if not o.customer_name and o.phone:
        c = s.exec(select(Customer).where(Customer.phone == o.phone)).first()
        o.customer_name = c.name if c else ""
    s.add(o)
    s.commit()
    s.refresh(o)
    risk.score_order(s, o)
    s.add(Activity(kind="parse", minutes_saved=1, note=f"Address cleaned ({engine})"))
    s.commit()
    d = approval.request_approval(
        s, "book_order", {"order": {k: getattr(o, k) for k in ("customer_name", "phone", "city", "items", "qty", "cod_amount", "courier", "address_raw")} | {"address": addr},
                          "reply": replies.order_ack(o), "engine": engine},
        f"New order: {o.customer_name or 'Unknown'} · {o.city or '?'} · Rs. {o.cod_amount:,}", order_id=o.id, message_id=msg_id)
    return {"order": o.to_dict(), "draft_id": d.id, "engine": engine}


def process_incoming(s: Session, text: str, phone: str = "", sender: str = "customer", channel: str = "text") -> dict:
    phone = normalize_phone(phone) if phone else ""
    intent, topics = understand(text, sender)
    m = Message(phone=phone, sender=sender, direction="in", channel=channel, text=text, intent=intent)
    s.add(m)
    s.commit()
    s.refresh(m)
    out: dict = {"message_id": m.id, "intent": intent}
    if intent == "order":
        out |= create_order(s, text, phone, channel, sender, m.id)
        m.order_id, m.draft_id = out["order"]["id"], out["draft_id"]
    elif intent == "tracking" and re.search(r"\b(?:TCS|LP|PX|TRX|MP|CS)\d{6,}\b", text, re.I) and (p := find_parcel(s, text, phone)):
        # an explicit tracking number: answer about exactly that parcel
        reply = replies.tracking(p, replies.detect_lang(text))
        approval.send_auto_status(s, phone, reply, p.order_id)  # a fact from our records: sent at once
        s.add(Activity(kind="tracking", minutes_saved=2, note="Answered 'parcel kahan hai?'"))
        out |= {"auto_reply": reply, "parcel": p.tracking_id}
    elif (known := facts.answer(s, text, phone, intent, topics)):
        # price, items, order status, tracking number, address...: answered straight from the records, no approval needed
        reply, oid = known
        approval.send_auto_status(s, phone, reply, oid)
        s.add(Activity(kind="tracking", minutes_saved=2, note="Answered from your records"))
        out |= {"auto_reply": reply}
    else:
        o = s.exec(select(Order).where(Order.phone == phone, Order.status.not_in(["cancelled", "rejected"])).order_by(Order.id.desc())).first() if phone else None
        reply = replies.complaint(text, intent, facts.context(s, phone))
        if intent == "cancel" and o and o.status == "booked":
            lang = "ur" if replies.detect_lang(text) == "ur" or re.search(r"[\u0600-\u06ff]", text) else "en"
            d = approval.request_approval(s, "return_parcel", {
                "choice": "return" if o.risk_score >= 50 else "keep", "recommend": "return" if o.risk_score >= 50 else "keep",
                "reply": replies.send_back(o, lang), "keep_reply": replies.keep_sale(o, lang),
                "return_cost": config.RETURN_SHIPPING_COST, "cod_amount": o.cod_amount},
                f"Shipped: {o.customer_name} wants to cancel order #{o.id}", o.id, m.id)
        elif intent == "cancel" and o:
            d = approval.request_approval(s, "cancel_order", {"reply": reply}, f"Cancel request: order #{o.id} ({o.customer_name})", o.id, m.id)
        else:
            d = approval.request_approval(s, "send_reply", {"phone": phone, "text": reply, "intent": intent},
                                          f"{intent.title()} from {phone or 'unknown'}", o.id if o else None, m.id)
        m.draft_id = d.id
        out |= {"draft_id": d.id, "draft_reply": reply}
    s.add(m)
    s.commit()
    return out


# ---------- F1: confirmation calls ----------
# Words and phrases for call answers. Speech engines return Latin (English / Roman Urdu), Urdu script, English words
# spelled in Urdu script (یس، کنفرم) or Devanagari (Chrome / Whisper often hear Urdu as Hindi), so all are covered.
CONFIRM = {"haan", "han", "haa", "haanji", "hanji", "ha", "ji", "jee", "g", "yes", "yeah", "yah", "ya", "yep", "yup", "confirm", "confirmed",
           "theek", "thik", "teek", "bilkul", "zaroor", "zarur", "ok", "okay", "okey", "sahi", "sure", "correct", "right", "kardo",
           "bhejdo", "bhejo", "bhejain", "absolutely", "definitely", "fine", "done",
           "ہاں", "ہان", "جی", "ٹھیک", "بالکل", "بلکل", "ضرور", "درست", "یس", "کنفرم", "اوکے", "صحیح",
           "हाँ", "हां", "जी", "ठीक", "बिल्कुल", "ज़रूर", "जरूर", "यस", "कन्फर्म", "ओके"}
CONFIRM_PHRASES = ("ji haan", "haan ji", "jee haan", "yes please", "go ahead", "send it", "send the order", "bhej do", "bhej dein", "bhej den",
                   "theek hai", "thik hai", "of course", "no problem", "koi masla nahi", "masla nahi", "cancel mat", "cancel nahi", "don't cancel",
                   "do not cancel", "mat cancel", "i confirm", "please send", "جی ہاں", "ہاں جی", "ٹھیک ہے", "بھیج دیں", "کوئی مسئلہ نہیں",
                   "کینسل نہ", "منسوخ نہ", "हाँ जी", "जी हाँ", "ठीक है", "भेज दो", "भेज दीजिए")
CANCEL = {"nahi", "nahin", "nai", "nahee", "na", "no", "nope", "nah", "cancel", "cancelled", "mat", "galti", "ghalti", "mana", "wrong",
          "نہیں", "نا", "نہ", "کینسل", "کنسل", "منسوخ", "مت", "غلط", "नहीं", "ना", "कैंसल", "मत", "गलत"}
STRONG_CANCEL = ("نہیں چاہیے", "منسوخ کر", "کینسل کر", "آرڈر نہیں", "don't want", "dont want", "do not want", "did not order", "didn't order",
                 "never ordered", "not my order", "ji nahi", "jee nahi", "nahi chahiye", "cancel kar", "cancel it", "cancel the order", "cancel my",
                 "mat bhej", "order nahi", "maine nahi", "main ne nahi", "galti se", "wrong number", "नहीं चाहिए", "कैंसल कर")
LATER = ("baad", "later", "kal ", "busy", "tomorrow", "call me", "not now", "abhi nahi", "thori der", "thodi der", "kal ko", "phir", "sochunga", "soch ke", "call back", "not now", "بعد میں", "مصروف", "بزی", "बाद में", "बिज़ी")
# The bot's own question, if the mic catches its tail ("...please say yes or no"), must not count as an answer.
PROMPT_ECHO = ("please say yes or no", "say yes or no", "yes or no", "say yes to confirm", "yes to confirm the order", "or no to cancel it",
               "or no to cancel", "no to cancel", "do you confirm this order", "tasdeeq ke liye haan kahein", "cancel karne ke liye nahi kahein",
               "haan kahein", "nahi kahein", "آرڈر کی تصدیق کے لیے ہاں کہیں", "منسوخ کرنے کے لیے نہیں کہیں", "تصدیق کے لیے ہاں کہیں",
               "ہاں کہیں", "نہیں کہیں", "یا منسوخ کرنے کے لیے")


def _words(t: str) -> list[str]:
    return re.findall(r"[\w\u0600-\u06FF\u0900-\u097F']+", (t or "").lower())


def strip_prompt(ans: str, script: str = "") -> str:
    """Remove the bot's own prompt from a transcript: known prompt phrases anywhere, plus a leading run of
    words copied from the script's last sentence (the mic opened while the bot was still finishing)."""
    t = " " + (ans or "").lower() + " "
    for ph in sorted(PROMPT_ECHO, key=len, reverse=True):
        t = t.replace(ph, " ")
    hw = _words(t)
    if script:
        last = _words(re.split(r"[.?!۔]", script.strip().rstrip(".?!۔"))[-1])
        joined = " " + " ".join(last) + " "
        k = 0  # longest leading run of heard words that appears word-for-word, in order, in the script's last sentence
        for n in range(len(hw), 1, -1):
            if " " + " ".join(hw[:n]) + " " in joined:
                k = n
                break
        if k >= 3:
            hw = hw[k:]
    return " ".join(hw)


def _score(t: str) -> tuple[int, int, list[str]]:
    t = " " + t + " "
    hits: list[str] = []
    c = x = 0
    for ph in CONFIRM_PHRASES:
        if ph in t:
            c += 2; hits.append(ph); t = t.replace(ph, " ")  # "cancel mat" / "no problem" must not count as cancel words
    for ph in STRONG_CANCEL:
        if ph in t:
            x += 2; hits.append(ph)
    w = set(_words(t))
    c += len(w & CONFIRM); x += len(w & CANCEL)
    hits += sorted(w & (CONFIRM | CANCEL))
    return c, x, hits


def classify_answer(ans: str, script: str = "") -> str:
    raw = (ans or "").strip()
    if not raw or raw.lower() in ("no_answer", "[no answer]", "hung_up"):
        return "no_answer"
    if machine_signals(raw):
        return "machine"
    t = strip_prompt(raw, script)
    if not t or t.strip(" .!?") in GIBBERISH:
        return "unclear"
    c, x, _ = _score(t)
    if any(k in " " + t + " " for k in LATER) and not any(k in t for k in STRONG_CANCEL):
        return "unclear"
    unsure = any(k in t for k in UNSURE)
    if unsure or len(_words(t)) > 4:
        # a sentence, or a customer who sounds unsure: the AI reads the whole meaning ("سمجھ نہیں آ رہی" is not a "no")
        ai = _ai_call_answer(raw, script)
        if ai:
            return ai
        if unsure:
            return "unclear"
    if c > 2 * x:      # clearly yes ("ji haan bhej dein"), even with a stray word from the other side
        return "confirmed"
    if x > 2 * c:      # clearly no ("ji nahi, maine order nahi kiya")
        return "cancel_requested"
    ai = _ai_call_answer(raw, script)   # mixed or unusual wording: let the AI decide what the customer meant
    if ai:
        return ai
    return "unclear"   # both yes and no words, or nothing clear: ask again instead of guessing


class CallAnswer(BaseModel):
    outcome: str
    sure: bool = False


@lru_cache(maxsize=256)
def _ai_call_answer(answer: str, script: str) -> str:
    """What did the customer mean on the confirmation call? '' when no AI is set or it can't tell."""
    if not llm.available():
        return ""
    ai = llm.json_call(
        "A shop's bot phoned a customer to confirm a cash-on-delivery order and asked them to say yes to confirm or no to cancel. "
        "Below is the speech-to-text of the customer's reply: it may be English, Urdu (Urdu script), Roman Urdu or Hindi script, "
        "and may contain recognition mistakes or bits of the bot's own question. Decide what the CUSTOMER meant. outcome is one of: "
        "confirmed (wants the order: yes, haan, ji, theek hai, bhej dein, ok), cancel_requested (does not want it: no, nahi, cancel, "
        "mat bhejo, I didn't order), unclear (asks to call later or says 'not now' / 'abhi nahi' / 'baad mein', asks a question, says both yes and no, is off-topic, or you can't tell). "
        "sure is true ONLY if the meaning is clear beyond doubt; if you are guessing at all, say unclear or sure=false. "
        "A wrong yes ships a parcel the customer may refuse, so never guess.",
        f"Bot's question: {script[:300]}\nCustomer's reply: {answer}", CallAnswer)
    if not ai or ai.outcome not in ("confirmed", "cancel_requested", "unclear"):
        return ""
    return ai.outcome if ai.sure or ai.outcome == "unclear" else "unclear"   # not sure = ask again, never guess


def classify_best(answers: list[str], script: str = "") -> tuple[str, str]:
    """Speech engines give several guesses. Use the first one with a clear meaning (machine > yes/no), else the top guess."""
    answers = [a for a in answers if a and a.strip()] or [""]
    for a in answers:
        o = classify_answer(a, script)
        if o in ("machine", "confirmed", "cancel_requested"):
            return o, a
    return classify_answer(answers[0], script), answers[0]


# Answering-machine detection: voicemail, network announcements, IVR menus (English, Roman Urdu, Urdu)
MACHINE = [r"number you (?:have )?(?:dialed|called|are trying)", r"not (?:available|reachable|responding)", r"switched off|powered off|turned off",
           r"out of (?:coverage|service)", r"leave (?:a|your) message", r"after the (?:beep|tone)", r"voice ?mail|mailbox",
           r"please try (?:again )?later", r"press (?:one|two|1|2|\d)", r"this call (?:may be|is being) recorded", r"automated (?:message|system)",
           r"mutlooba number|matlooba number|aap ka (?:mila|milaya) hua number|is waqt (?:band|jawab nahi)|rabta mumkin nahi|bara(?:-| )e meherbani (?:kuch )?der baad",
           r"مطلوبہ نمبر|بند ہے|رابطہ ممکن نہیں|کچھ دیر بعد"]
# The customer is undecided or didn't understand: never read these as yes or no
UNSURE = ("samajh nahi", "samajh nai", "samajh nahin", "samjh nahi", "pata nahi", "pata nai", "patah nahi", "kya karun", "kya karoon",
          "karun na karun", "karoon na karoon", "confused", "not sure", "don't know", "dont know", "no idea", "decide nahi",
          "سمجھ نہیں", "سمجھ نہ", "پتا نہیں", "پتہ نہیں", "کیا کروں", "کروں نہ کروں", "کروں یا نہ", "معلوم نہیں",
          "समझ नहीं", "पता नहीं", "क्या करूं", "करूं न करूं")
GIBBERISH = {"you", "thank you", "thanks for watching", "bye", ".", "uh", "um", "hmm"}


def machine_signals(ans: str) -> list[str]:
    t = (ans or "").lower()
    return [m.group(0) for p in MACHINE for m in [re.search(p, t)] if m]


def explain_answer(ans: str, script: str = "") -> list[str]:
    """Which words/phrases drove the decision (shown live in the demo)."""
    t = strip_prompt(ans, script)
    return _score(t)[2] + [k.strip() for k in LATER if k in " " + t + " "]


def echo_score(heard: str, script: str) -> float:
    """Share of heard words that also appear in the bot's own script. High = the mic picked up the bot (echo)."""
    common = CONFIRM | CANCEL | {"i", "it", "the", "a", "an", "is", "this", "that", "order", "please", "do", "you", "say", "or",
                                 "my", "me", "kar", "ka", "ki", "ke", "ko", "hai", "aap", "ne", "main", "maine", "send", "bhej", "dein"}
    hw = [x for x in re.findall(r"[\w\u0600-\u06FF]+", (heard or "").lower()) if x not in common]
    sw = set(re.findall(r"[\w\u0600-\u06FF]+", (script or "").lower()))
    if len(hw) < 3:
        return 0.0
    return round(sum(x in sw for x in hw) / len(hw), 2)


def record_call(s: Session, o: Order, answer: str, script: str = "") -> dict:
    outcome = classify_answer(answer, script)
    o.call_outcome = outcome
    o.status = "no_answer" if outcome == "machine" else outcome  # a machine answering = retry later
    risk.score_order(s, o)
    s.add(CallLog(order_id=o.id, script=replies.call_script(o), answer=answer, outcome=outcome))
    s.add(Activity(kind="call", minutes_saved=4, note=f"Confirmation call: {outcome}"))
    s.commit()
    d = None
    if outcome == "confirmed":
        d = approval.request_approval(s, "dispatch", {}, f"Dispatch #{o.id} {o.customer_name} (confirmed, risk {o.risk_score}%)", o.id)
    elif outcome == "cancel_requested":
        d = approval.request_approval(s, "cancel_order", {"reply": replies.cancelled(o)}, f"Cancel #{o.id} {o.customer_name} (asked on call)", o.id)
    return {"order_id": o.id, "outcome": outcome, "risk_score": o.risk_score, "draft_id": d.id if d else None,
            "closing": replies.call_closing(o, outcome), "closings": replies.call_closings(outcome), "heard": answer, "matched": machine_signals(answer) or explain_answer(answer, script)}
