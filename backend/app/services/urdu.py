"""Tiny Latin -> Urdu-script lexicon so the Urdu neural voice pronounces names, cities and products natively
(e.g. "Sana Malik", "Islamabad", "3 kurtis" inside an Urdu sentence). Unknown words are left as they are."""
import re

URDU_SCRIPT = re.compile(r"[\u0600-\u06ff]")

LEX = {
    # cities
    "lahore": "لاہور", "karachi": "کراچی", "islamabad": "اسلام آباد", "rawalpindi": "راولپنڈی", "faisalabad": "فیصل آباد",
    "multan": "ملتان", "peshawar": "پشاور", "quetta": "کوئٹہ", "sialkot": "سیالکوٹ", "gujranwala": "گوجرانوالہ",
    "hyderabad": "حیدرآباد", "abbottabad": "ایبٹ آباد", "sargodha": "سرگودھا", "bahawalpur": "بہاولپور", "sukkur": "سکھر",
    "mardan": "مردان", "gujrat": "گجرات", "sahiwal": "ساہیوال", "jhelum": "جہلم", "okara": "اوکاڑہ",
    # names
    "ayesha": "عائشہ", "khan": "خان", "bilal": "بلال", "ahmed": "احمد", "sana": "ثنا", "malik": "ملک", "usman": "عثمان",
    "tariq": "طارق", "hira": "حرا", "butt": "بٹ", "kamran": "کامران", "raza": "رضا", "fatima": "فاطمہ", "noor": "نور",
    "ali": "علی", "hassan": "حسن", "zainab": "زینب", "iqbal": "اقبال", "hamza": "حمزہ", "sheikh": "شیخ", "omar": "عمر",
    "umar": "عمر", "rabia": "رابعہ", "asad": "اسد", "maryam": "مریم", "saad": "سعد", "imran": "عمران", "nadia": "نادیہ",
    "rang": "رنگ", "bazaar": "بازار",
    # neighbourhoods that show up in addresses
    "hayatabad": "حیات آباد", "johar": "جوہر", "gulshan": "گلشن", "gulberg": "گلبرگ", "dha": "ڈی ایچ اے", "defence": "ڈیفنس",
    "model": "ماڈل", "clifton": "کلفٹن", "saddar": "صدر", "cantt": "کینٹ", "bahria": "بحریہ", "satellite": "سیٹلائٹ",
    "peoples": "پیپلز", "nazimabad": "ناظم آباد", "korangi": "کورنگی", "garden": "گارڈن", "iqbal": "اقبال", "wapda": "واپڈا",
    "township": "ٹاؤن شپ", "samanabad": "سمن آباد", "shadman": "شادمان", "mall": "مال", "university": "یونیورسٹی",
    # products / words
    "lawn": "لان", "suit": "سوٹ", "suits": "سوٹ", "smart": "سمارٹ", "watch": "گھڑی", "watches": "گھڑیاں", "kurti": "کرتی",
    "kurtis": "کرتیاں", "kurtiyan": "کرتیاں", "kurta": "کرتا", "kurtay": "کرتے", "kurte": "کرتے", "perfume": "پرفیوم",
    "shawl": "شال", "shawls": "شالیں", "t-shirt": "ٹی شرٹ", "t-shirts": "ٹی شرٹس", "shirt": "شرٹ", "shirts": "شرٹس",
    "abaya": "عبایا", "jeans": "جینز", "bedsheet": "بیڈ شیٹ", "shoes": "جوتے", "dupatta": "دوپٹہ", "earbuds": "ایئر بڈز",
    "black": "کالی", "white": "سفید", "hoodie": "ہڈی", "hoodies": "ہڈیز", "bag": "بیگ", "bags": "بیگ", "dress": "ڈریس",
    "and": "اور", "tcs": "ٹی سی ایس", "leopards": "لیپرڈز", "postex": "پوسٹ ایکس", "cod": "کیش آن ڈیلیوری",
}


def to_urdu(text: str) -> str:
    return re.sub(r"[A-Za-z][A-Za-z\-]*", lambda m: LEX.get(m.group(0).lower(), m.group(0)), text or "")


# ---- reading chat messages aloud ----------------------------------------------------------------
# Roman Urdu ("mujhe 2 suits chahiye") read by an Urdu voice comes out garbled, while the same words in Urdu script
# sound native. So a message is classified first, then Roman Urdu is written in Urdu script before Uzma speaks it.
ROMAN = {
    "mujhe": "مجھے", "mujhay": "مجھے", "mjhe": "مجھے", "muje": "مجھے", "hamein": "ہمیں", "humein": "ہمیں",
    "chahiye": "چاہیے", "chahye": "چاہیے", "chaiye": "چاہیے", "chahiay": "چاہیے", "chahie": "چاہیے", "chahiyen": "چاہییں",
    "hai": "ہے", "hy": "ہے", "he": "ہے", "h": "ہے", "hain": "ہیں", "hen": "ہیں", "ho": "ہو", "hoon": "ہوں", "hun": "ہوں",
    "tha": "تھا", "thi": "تھی", "thay": "تھے", "hoga": "ہوگا", "hogi": "ہوگی", "honge": "ہوں گے", "hua": "ہوا", "hui": "ہوئی",
    "ka": "کا", "ki": "کی", "ke": "کے", "k": "کے", "ky": "کے", "ko": "کو", "se": "سے", "sy": "سے", "mein": "میں", "me": "میں",
    "main": "میں", "mai": "میں", "par": "پر", "pe": "پہ", "per": "پر", "aur": "اور", "or": "اور", "ya": "یا", "bhi": "بھی", "b": "بھی",
    "nahi": "نہیں", "nahin": "نہیں", "nai": "نہیں", "ni": "نہیں", "na": "نہ", "mat": "مت", "haan": "ہاں", "han": "ہاں", "ji": "جی", "jee": "جی",
    "kya": "کیا", "kia": "کیا", "kab": "کب", "kahan": "کہاں", "kidhar": "کدھر", "kitne": "کتنے", "kitna": "کتنا", "kitni": "کتنی",
    "kaise": "کیسے", "kesy": "کیسے", "kyun": "کیوں", "kyon": "کیوں", "kaun": "کون", "kon": "کون",
    "aap": "آپ", "ap": "آپ", "apka": "آپ کا", "aapka": "آپ کا", "apki": "آپ کی", "aapki": "آپ کی", "apke": "آپ کے", "aapke": "آپ کے",
    "mera": "میرا", "meri": "میری", "mere": "میرے", "hamara": "ہمارا", "hamari": "ہماری", "tum": "تم", "tumhara": "تمہارا",
    "yeh": "یہ", "ye": "یہ", "woh": "وہ", "wo": "وہ", "is": "اس", "us": "اس", "isko": "اس کو", "usko": "اس کو",
    "bhej": "بھیج", "bhejo": "بھیجو", "bhejein": "بھیجیں", "bhejen": "بھیجیں", "bhejna": "بھیجنا", "bhijwa": "بھجوا", "bhijwayen": "بھجوائیں",
    "de": "دے", "dein": "دیں", "den": "دیں", "do": "دو", "dena": "دینا", "dijiye": "دیجیے", "lo": "لو", "le": "لے", "lena": "لینا",
    "kar": "کر", "kr": "کر", "karo": "کرو", "kro": "کرو", "karein": "کریں", "karen": "کریں", "krein": "کریں", "karna": "کرنا", "krna": "کرنا",
    "kardo": "کر دو", "krdo": "کر دو", "kardein": "کر دیں", "diya": "دیا", "di": "دی", "liya": "لیا",
    "aa": "آ", "aana": "آنا", "aaya": "آیا", "aayi": "آئی", "aaega": "آئے گا", "ayega": "آئے گا", "aayega": "آئے گا", "jana": "جانا",
    "jaye": "جائے", "jayega": "جائے گا", "gaya": "گیا", "gayi": "گئی", "gya": "گیا", "raha": "رہا", "rha": "رہا", "rahi": "رہی",
    "rhi": "رہی", "rahe": "رہے", "sakta": "سکتا", "sakti": "سکتی", "sakte": "سکتے", "chahta": "چاہتا", "chahti": "چاہتی",
    "bata": "بتا", "batao": "بتاؤ", "batayein": "بتائیں", "bataen": "بتائیں", "batain": "بتائیں", "pohncha": "پہنچا", "pahuncha": "پہنچا",
    "pohnchega": "پہنچے گا", "pohanch": "پہنچ", "pohnch": "پہنچ", "mila": "ملا", "mili": "ملی", "milega": "ملے گا", "milay": "ملے",
    "abhi": "ابھی", "jaldi": "جلدی", "jald": "جلد", "aaj": "آج", "kal": "کل", "parson": "پرسوں", "tak": "تک", "din": "دن", "hafte": "ہفتے",
    "liye": "لیے", "lie": "لیے", "wala": "والا", "wali": "والی", "wale": "والے", "paas": "پاس", "pas": "پاس", "samne": "سامنے",
    "peeche": "پیچھے", "andar": "اندر", "bahar": "باہر", "ghar": "گھر", "gali": "گلی", "makan": "مکان", "mohalla": "محلہ",
    "naam": "نام", "rupay": "روپے", "rupaye": "روپے", "rupees": "روپے", "rs": "روپے", "paisay": "پیسے", "paise": "پیسے",
    "ek": "ایک", "aik": "ایک", "teen": "تین", "char": "چار", "paanch": "پانچ", "wapas": "واپس", "sab": "سب", "kuch": "کچھ",
    "shukriya": "شکریہ", "meherbani": "مہربانی", "salam": "سلام", "assalam": "السلام", "alaikum": "علیکم", "o": "و",
    "theek": "ٹھیک", "thik": "ٹھیک", "bilkul": "بالکل", "zaroor": "ضرور", "acha": "اچھا", "achha": "اچھا", "bhai": "بھائی",
    "baji": "باجی", "behen": "بہن", "sahab": "صاحب", "masjid": "مسجد", "chowk": "چوک", "bazar": "بازار", "dukaan": "دکان",
    # English words people mix in, spelled the way they are said
    "order": "آرڈر", "orders": "آرڈرز", "parcel": "پارسل", "delivery": "ڈیلیوری", "deliver": "ڈیلیور", "cash": "کیش", "on": "آن",
    "please": "پلیز", "plz": "پلیز", "pls": "پلیز", "urgent": "ارجنٹ", "size": "سائز", "medium": "میڈیم", "large": "لارج",
    "small": "سمال", "color": "کلر", "colour": "کلر", "address": "ایڈریس", "house": "ہاؤس", "street": "سٹریٹ", "block": "بلاک",
    "phase": "فیز", "sector": "سیکٹر", "town": "ٹاؤن", "colony": "کالونی", "flat": "فلیٹ", "road": "روڈ", "near": "نیئر",
    "number": "نمبر", "no": "نمبر", "call": "کال", "phone": "فون", "payment": "پیمنٹ", "cancel": "کینسل", "confirm": "کنفرم",
    "track": "ٹریک", "tracking": "ٹریکنگ", "courier": "کوریئر", "rider": "رائیڈر", "booking": "بکنگ", "status": "سٹیٹس",
    "sir": "سر", "madam": "میڈم", "thanks": "تھینکس", "thank": "تھینک", "you": "یو", "hello": "ہیلو", "hi": "ہائے", "ok": "اوکے",
    "okay": "اوکے", "piece": "پیس", "pieces": "پیس", "set": "سیٹ", "pair": "پیئر", "gift": "گفٹ", "free": "فری", "price": "پرائس",
    "total": "ٹوٹل", "red": "لال", "blue": "نیلا", "green": "ہرا", "pink": "گلابی", "today": "آج", "tomorrow": "کل",
}
_ROMAN_MARKERS = {"hai", "hain", "ka", "ki", "ke", "ko", "se", "mein", "aap", "ap", "mujhe", "mera", "meri", "kya", "nahi", "nahin",
                  "haan", "kar", "karo", "karein", "chahiye", "bhej", "bhejo", "abhi", "kab", "kahan", "aur", "liye", "tha",
                  "rupay", "dein", "wala", "ji", "hy", "kr", "ky", "bhai", "shukriya", "theek", "bilkul", "par", "tak"}


_STRONG = {"chahiye", "chahye", "chaiye", "mujhe", "nahi", "nahin", "kahan", "kya", "bhejo", "bhejein", "shukriya", "salam",
           "assalam", "alaikum", "hai", "hain", "karein", "kardo", "abhi", "rupay", "theek", "bilkul", "mera", "meri", "aap"}
_LETTERS = dict(zip("ABCDEFGHIJKLMNOPQRSTUVWXYZ", "اے بی سی ڈی ای ایف جی ایچ آئی جے کے ایل ایم این او پی کیو آر ایس ٹی یو وی ڈبلیو ایکس وائی زیڈ".split()))


def message_lang(text: str) -> str:
    """'ur' for Urdu script, 'roman' for Roman Urdu, 'en' for English."""
    if URDU_SCRIPT.search(text or ""):
        return "ur"
    words = re.findall(r"[a-z]+", (text or "").lower())
    hits = sum(w in _ROMAN_MARKERS for w in words)
    strong = any(w in _STRONG for w in words)   # words that never appear in English
    return "roman" if words and (strong or hits >= 2 or hits / len(words) >= 0.15) else "en"


_SOUNDS = [("kh", "خ"), ("gh", "غ"), ("sh", "ش"), ("ch", "چ"), ("th", "تھ"), ("ph", "پھ"), ("bh", "بھ"), ("dh", "دھ"), ("jh", "جھ"),
           ("zh", "ژ"), ("ck", "ک"), ("aa", "ا"), ("ee", "ی"), ("ea", "ی"), ("oo", "و"), ("ou", "او"), ("au", "او"), ("ai", "ے"),
           ("ay", "ے"), ("ey", "ے"), ("b", "ب"), ("c", "ک"), ("d", "ڈ"), ("f", "ف"), ("g", "گ"), ("h", "ہ"), ("j", "ج"), ("k", "ک"),
           ("l", "ل"), ("m", "م"), ("n", "ن"), ("p", "پ"), ("q", "ق"), ("r", "ر"), ("s", "س"), ("t", "ٹ"), ("v", "و"), ("w", "و"),
           ("x", "کس"), ("y", "ی"), ("z", "ز")]


def _sound_out(w: str) -> str:
    """Rough phonetic spelling for a word in neither list (better for the voice than Latin letters)."""
    if len(w) > 5 and w.endswith("abad"):          # Something-abad: a place name
        return _sound_out(w[:-4]) + " آباد"
    out, i = "", 0
    while i < len(w):
        if w[i] in "aeiou":
            v = w[i]
            if i == 0:
                out += "آ" if w.startswith("aa") else "او" if v == "o" else "ای" if v in "ei" else "ا"
                i += 2 if w.startswith("aa") else 1
                continue
            if i == len(w) - 1:
                out += {"a": "ا", "i": "ی", "o": "و", "u": "و", "e": ""}[v]
                i += 1
                continue
        for lat, ur in _SOUNDS:
            if w.startswith(lat, i):
                out += ur
                i += len(lat)
                break
        else:
            out += {"i": "ی", "o": "و"}.get(w[i], "")
            i += 1
    return out


def roman_to_urdu(text: str) -> str:
    t = re.sub(r"\b[Rr]s\.?\s*([\d,]+)", lambda m: m.group(1).replace(",", "") + " روپے", text or "")
    t = re.sub(r"(\d),(\d{3})", r"\1\2", t)

    def word(m):
        if len(m.group(0)) == 1 and m.group(0).isupper() and m.group(0) not in "IO":
            return _LETTERS[m.group(0)]          # "Block C" -> بلاک سی
        w = m.group(0).lower()
        return LEX.get(w) or ROMAN.get(w) or " ".join(LEX.get(p) or ROMAN.get(p) or _sound_out(p) for p in w.split("-") if p)
    t = re.sub(r"[A-Za-z][A-Za-z'\-]*", word, t)
    return t.replace(",", "،").replace("?", "؟").replace(".", "۔")


def spoken_message(text: str) -> tuple[str, str]:
    """(text to speak, voice kind) for reading a chat message aloud: Urdu -> Uzma, English -> the English voice."""
    clean = re.sub(r"https?://\S+", "", text or "")
    clean = re.sub(r"[\U0001F000-\U0001FFFF☀-➿]", "", clean).strip()
    lang = message_lang(clean)
    if lang == "ur":
        return roman_to_urdu(to_urdu(clean)), "ur-female"
    if lang == "roman":
        return roman_to_urdu(clean), "ur-female"
    clean = re.sub(r"\b[Rr]s\.?\s*([\d,]+)", r"\1 rupees", clean)
    return re.sub(r"\bCOD\b", "cash on delivery", clean, flags=re.I), "en-male"
