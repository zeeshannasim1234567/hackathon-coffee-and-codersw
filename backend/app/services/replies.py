"""Customer-facing replies. The app speaks plain English by default and switches to Roman Urdu
when the customer writes in Roman Urdu / Urdu (their choice). LLM only polishes complaint replies, if available."""
import re
from .. import config
from ..providers import llm
from .courier_mock import is_stuck, days_since
from .urdu import to_urdu

UR_WORDS = {"hai", "hain", "ka", "ki", "ke", "ko", "mera", "meri", "mere", "mujhe", "kahan", "kab", "nahi", "nahin", "nai",
            "chahiye", "bhej", "bhejo", "bhejna", "aap", "kar", "karo", "kardo", "krna", "karna", "ho", "gaya", "gayi", "tha",
            "bhai", "kya", "yeh", "ye", "woh", "abhi", "jaldi", "wala", "wali", "pata", "kaise", "theek", "acha", "haan", "ji",
            "mein", "se", "par", "aur", "bhi", "ab", "dein", "do", "hoon", "hun", "raha", "rha", "krrha", "assalam", "salam"}


def detect_lang(text: str) -> str:
    """'ur' for Urdu script or Roman Urdu / mixed, otherwise 'en'."""
    if re.search(r"[؀-ۿ]", text or ""):
        return "ur"
    words = re.findall(r"[a-z]+", (text or "").lower())
    hits = sum(w in UR_WORDS for w in words)
    return "ur" if words and hits / len(words) >= 0.15 else "en"


def _l(o) -> str:
    return detect_lang(getattr(o, "raw_text", "") or "")


def order_ack(o) -> str:
    if _l(o) == "ur":
        return (f"Assalam o Alaikum {o.customer_name or ''}! Aap ka order ({o.items or 'items'}, Rs. {o.cod_amount:,} COD) "
                f"note ho gaya hai. Dispatch se pehle aap ko ek confirmation call aayegi. Shukriya!")
    return (f"Hi {o.customer_name or 'there'}, thanks for your order ({o.items or 'items'}, Rs. {o.cod_amount:,} cash on delivery). "
            f"We'll give you a quick confirmation call before we ship it.")


SHOP_SPOKEN = config.SHOP_NAME.replace("(Demo)", "").strip()
IVR_MENU = {"ur": f"{to_urdu(SHOP_SPOKEN)} کی آرڈر تصدیق سروس میں خوش آمدید۔ اردو کے لیے ایک دبائیں۔ For English, press 2.",
            "roman": f"{SHOP_SPOKEN} ki order tasdeeq service mein khush aamdeed. Urdu ke liye ek dabaein. For English, press 2."}


def call_scripts(o) -> dict:
    """Same call in three forms: English (male voice), Urdu script (Urdu voice), Roman Urdu (fallback when no Urdu voice)."""
    n, it, cod, city = o.customer_name or "", o.items or "", o.cod_amount, o.city or ""
    return {
        "en": f"Hello {n}, this is an automated call from {SHOP_SPOKEN}. You ordered {it} for {cod} rupees cash on delivery, to {city}. "
              f"Do you confirm this order? Please say yes or no.",
        "ur": f"{to_urdu(n)}، یہ {to_urdu(SHOP_SPOKEN)} کی طرف سے آرڈر کی تصدیق کی کال ہے۔ آپ نے {to_urdu(it)} کا آرڈر دیا تھا، {cod} روپے، کیش آن ڈیلیوری، {to_urdu(city)} کے لیے۔ "
              f"آرڈر کی تصدیق کے لیے ہاں کہیں، یا منسوخ کرنے کے لیے نہیں کہیں۔",
        "roman": f"{n}, yeh {SHOP_SPOKEN} ki taraf se order ki tasdeeq ki call hai. Aap ne {it} ka order diya tha, {cod} rupay cash on delivery, {city} ke liye. "
                 f"Tasdeeq ke liye haan kahein, ya cancel karne ke liye nahi kahein.",
    }


def call_reprompts() -> dict:
    return {"en": "Sorry, we couldn't understand what you said. Please say yes to confirm the order, or no to cancel it.",
            "ur": "معاف کیجیے، ہم آپ کی بات سمجھ نہیں سکے۔ تصدیق کے لیے ہاں کہیں، یا منسوخ کرنے کے لیے نہیں کہیں۔",
            "roman": "Maazrat, hum aap ki baat samajh nahi sake. Tasdeeq ke liye haan kahein, ya cancel ke liye nahi kahein."}


def call_closings(outcome: str) -> dict:
    return {"confirmed": {"en": "Thank you! Your order will be shipped soon. Goodbye.", "ur": "شکریہ! آپ کا آرڈر جلد روانہ کر دیا جائے گا۔ خدا حافظ۔",
                          "roman": "Shukriya! Aap ka order jald rawana kar diya jayega. Khuda Hafiz."},
            "cancel_requested": {"en": "Okay, we've noted your cancellation request. Goodbye.", "ur": "ٹھیک ہے، آرڈر منسوخ کرنے کی درخواست نوٹ کر لی گئی ہے۔ خدا حافظ۔",
                                 "roman": "Theek hai, cancellation ki darkhwast note kar li gayi hai. Khuda Hafiz."},
            }.get(outcome, {"en": "Sorry, we couldn't understand your answer, so we'll call you again later. Goodbye.",
                            "ur": "معاف کیجیے، ہم آپ کا جواب سمجھ نہیں سکے، ہم آپ کو بعد میں دوبارہ کال کریں گے۔ خدا حافظ۔",
                            "roman": "Maazrat, hum aap ka jawab samajh nahi sake, hum aap ko baad mein dobara call karenge. Khuda Hafiz."})


def call_script(o) -> str:
    if _l(o) == "ur":
        return (f"{o.customer_name or ''}, {config.SHOP_NAME} se automated call hai. Aap ne {o.items or 'ek cheez'} "
                f"ka order kiya tha, {o.cod_amount} rupay cash on delivery, {o.city} ke liye. Kya aap confirm karte hain? Haan ya nahi boliye.")
    return (f"Hello {o.customer_name or ''}, this is an automated call from {config.SHOP_NAME}. You ordered {o.items or 'an item'} "
            f"for {o.cod_amount} rupees cash on delivery, to {o.city}. Do you confirm this order? Please say yes or no.")


def call_reprompt(o) -> str:
    if _l(o) == "ur":
        return "Maazrat, hum aap ki baat samajh nahi sake. Order confirm karne ke liye haan boliye, ya cancel ke liye nahi."
    return "Sorry, we couldn't understand what you said. Please say yes to confirm the order, or no to cancel it."


def call_closing(o, outcome: str) -> str:
    ur = _l(o) == "ur"
    return {"confirmed": "Shukriya! Aap ka order jald dispatch hoga." if ur else "Thank you! Your order will be shipped soon.",
            "cancel_requested": "Theek hai, cancellation note kar li gayi hai." if ur else "Okay, we've noted your cancellation request.",
            }.get(outcome, "Maazrat, hum aap ka jawab samajh nahi sake, hum dobara call karenge." if ur else "Sorry, we couldn't understand your answer, so we'll call you again later.")


def tracking(p, lang: str = "en") -> str:
    if lang == "ur":
        if is_stuck(p):
            return f"Aap ka parcel ({p.courier} {p.tracking_id}) {days_since(p)} din se {p.location} par ruka hua hai. Hum courier se baat kar rahe hain, jald update denge."
        msg = {"Booked": "book ho gaya hai, jald pick hoga.", "Picked": "courier ne utha liya hai.",
               "In transit": f"raste mein hai, {p.city} aa raha hai.", "At hub": f"{p.location} pohanch gaya hai, 1-2 din mein mil jayega.",
               "Out for delivery": "aaj delivery ke liye nikal chuka hai. Rider jald call karega.",
               "Delivered": "deliver ho chuka hai. Shukriya!", "Returned": "wapis aa gaya hai."}.get(p.status, p.status)
        return f"Aap ka parcel ({p.courier} {p.tracking_id}) {msg}"
    if is_stuck(p):
        return f"Your parcel ({p.courier} {p.tracking_id}) has been at {p.location} for {days_since(p)} days. We're following up with the courier and will update you soon."
    msg = {"Booked": "has been booked and will be picked up soon.", "Picked": "has been picked up by the courier.",
           "In transit": f"is on its way to {p.city}.", "At hub": f"has reached {p.location}. Expect delivery in 1-2 days.",
           "Out for delivery": "is out for delivery today. The rider will call you.",
           "Delivered": "has been delivered. Thank you for shopping with us!", "Returned": "was returned to us."}.get(p.status, f"status: {p.status}.")
    return f"Your parcel ({p.courier} {p.tracking_id}) {msg}"


def not_found(lang: str = "en") -> str:
    if lang == "ur":
        return "Maazrat, is number par koi parcel nahi mila. Apna tracking number ya order wala phone number bhej dein."
    return "Sorry, we couldn't find a parcel for this number. Please send your tracking number or the phone number used for the order."


def _script_hint(text: str) -> str:
    """Tell the AI which script to answer in, so a Roman Urdu message never gets an Urdu-script reply."""
    from .urdu import URDU_SCRIPT
    if URDU_SCRIPT.search(text or ""):
        return "Urdu script"
    return ("English letters only, never Urdu script. If the message is Urdu or Hindi written in English letters, reply in "
            "Roman Urdu (like 'Ji, hum check kar ke batate hain'); if it is English, reply in English")


REPLY_RULES = (
    "You draft WhatsApp replies for {shop}, a small Pakistani online shop. The owner reviews every draft before it is sent.\n"
    "- Reply in the customer's own language, script and style (English, Roman Urdu or Urdu script). 1 to 3 short sentences. Write as the shop ('we').\n"
    "- Use ONLY facts from the customer's records below. Never invent tracking numbers, dates, prices or stock.\n"
    "- If the records answer the question, answer it plainly.\n"
    "- Complaint: apologise and say we will check and get back to them. Cancel or refund or exchange: say the request is noted and we will confirm; never say it is done and never promise money.\n"
    "- If the message is vague or mixes several things, address what you can and ask ONE short question to clear up the rest.\n"
    "- Output only the reply text."
)


def complaint(text: str, intent: str, context: str = "") -> str:
    lang = detect_lang(text)
    ai = llm.complete(REPLY_RULES.format(shop=config.SHOP_NAME),
                      f"Customer's records:\n{context or 'No order found for this phone number.'}\n\n"
                      f"Message type (best guess): {intent}\nWrite the reply in: {_script_hint(text)}\nCustomer's message:\n{text}", 250)
    if ai:
        return ai.strip()
    if lang == "ur":
        return {"cancel": "Ji, aap ki cancellation request mil gayi hai. Hum check kar ke jald confirm kar denge.",
                "refund": "Maazrat ke pareshani hui. Aap ki exchange/refund request note kar li hai, hum jald rabta karenge.",
                "other": "Ji, aap ka message mil gaya hai. Hum jald jawab denge.",
                }.get(intent, "Maazrat ke pareshani hui. Aap ki shikayat note kar li hai, hum jald jawab denge.")
    return {"cancel": "We've received your cancellation request. We'll confirm it shortly.",
            "refund": "Sorry for the trouble. We've noted your exchange/refund request and will contact you soon.",
            "other": "Thanks for your message. We'll get back to you shortly.",
            }.get(intent, "Sorry for the trouble. We've noted your complaint and will get back to you soon.")


def dispatch(o, tracking_id: str) -> str:
    if _l(o) == "ur":
        return f"Aap ka order {o.courier} se dispatch ho gaya hai. Tracking: {tracking_id}. Status ke liye 'parcel kahan hai' likhein."
    return f"Good news! Your order has shipped with {o.courier}. Tracking: {tracking_id}. Message 'where is my parcel' anytime for an update."


def send_back(o, lang: str = "") -> str:
    if (lang or _l(o)) == "ur":
        return f"Theek hai. Aap ka parcel ({o.items}) raste mein tha, hum ne courier ko usay wapas bhejne ka keh diya hai. Aap ka order cancel ho jayega. Shukriya!"
    return f"Okay. Your parcel ({o.items}) was already on its way, so we've asked the courier to bring it back. Your order will be cancelled."


def keep_sale(o, lang: str = "") -> str:
    tr = f" (tracking {o.tracking_id})" if o.tracking_id else ""
    if (lang or _l(o)) == "ur":
        return (f"Aap ka parcel ({o.items}) {o.courier} ke paas raste mein hai{tr} aur jald pohnch jayega. "
                "Agar aap le lein to hum bohat shukarguzar honge. Koi masla ho to humein batayein, hum hal kar denge.")
    return (f"Your parcel ({o.items}) is already on its way with {o.courier}{tr} and will reach you soon. "
            "We'd be grateful if you could accept it. If something is wrong, tell us and we'll sort it out.")


def cancelled(o) -> str:
    if _l(o) == "ur":
        return f"Aap ki request par order ({o.items}) cancel kar diya gaya hai. Shukriya!"
    return f"Your order ({o.items}) has been cancelled as requested."
