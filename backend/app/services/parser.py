"""Roman Urdu / Urdu / English order parsing. Rules always run; an LLM (if configured) refines them."""
import re
from typing import Optional
from pydantic import BaseModel
from ..providers import llm
from .address import CITIES, find_city

NUM_WORDS = {"ek": 1, "aik": 1, "ik": 1, "one": 1, "do": 2, "two": 2, "teen": 3, "three": 3, "char": 4, "chaar": 4,
             "four": 4, "panch": 5, "paanch": 5, "five": 5, "che": 6, "chay": 6, "chhe": 6, "six": 6, "saat": 7,
             "aath": 8, "nau": 9, "das": 10, "ten": 10, "ایک": 1, "دو": 2, "تین": 3, "چار": 4, "پانچ": 5}
PRODUCTS = ["shirt", "shirts", "kurta", "kurtay", "kurte", "kurti", "kurtis", "kurtiyan", "kurtian", "suit", "suits", "shoes",
            "joota", "joote", "jootay", "dupatta", "dupattay", "watch", "شرٹ", "شرٹس", "سوٹ", "جوتے", "کرتا", "کرتے", "گھڑی", "دوپٹہ", "watches", "ghari", "bag", "bags", "perfume", "perfumes", "cream", "serum",
            "earbuds", "airpods", "cover", "case", "chadar", "bedsheet", "bedsheets", "abaya", "hijab", "trouser",
            "trousers", "jeans", "sweater", "hoodie", "hoodies", "frock", "frocks", "mug", "mugs", "shawl", "shawls",
            "sandal", "sandals", "chappal", "cap", "caps", "wallet", "jacket", "jackets", "kameez", "shalwar",
            "lipstick", "charger", "phone", "tshirt", "t-shirt", "t-shirts", "scarf", "socks", "polo", "unstitched"]
COLORS = {"black", "kala", "kaala", "white", "safaid", "sufaid", "red", "lal", "blue", "neela", "green", "hara", "pink",
          "grey", "gray", "brown", "maroon", "navy", "large", "medium", "small", "xl", "l", "m", "s", "cotton", "silk", "lawn", "khaddar", "linen"}
STOP = {"rs", "cod", "pkr", "ka", "ki", "ke", "ko", "k", "for", "aur", "and", "or", "hai", "hain", "bhej", "bhejo",
        "bhejna", "bhejdo", "order", "address", "pata", "phone", "number", "no", "x", "din", "days", "minute"}
COURIERS = {"tcs": "TCS", "leopard": "Leopards", "leopards": "Leopards", "postex": "PostEx", "post ex": "PostEx",
            "trax": "Trax", "m&p": "M&P", "mnp": "M&P"}
ADDR_HINT = r"\b(peeche|peechay|nazdeek|qareeb|ground|market|park|hospital|house|h#|h\s?no|makan|ghar|gali|galli|street|st\.?|block|sector|phase|mohalla|colony|town|road|near|samne|saamne|paas|masjid|chowk|flat|plaza|bazar|bazaar|opposite|dukaan|dukan|school|stop)\b|گلی|مکان|محلہ|سامنے|مسجد"


class ParsedOrder(BaseModel):
    customer_name: str = ""
    phone: str = ""
    city: str = ""
    items: str = ""
    qty: int = 1
    cod_amount: int = 0
    address: str = ""
    courier: str = ""


def normalize_phone(p: str) -> str:
    d = re.sub(r"\D", "", p or "")
    if d.startswith("92"):
        d = "0" + d[2:]
    elif d.startswith("3") and len(d) == 10:
        d = "0" + d
    return d


def phone_valid(p: str) -> bool:
    return bool(re.fullmatch(r"03\d{9}", p or ""))


def _num(tok: str) -> Optional[int]:
    if tok.isdigit() and len(tok) <= 3:
        return int(tok)
    return NUM_WORDS.get(tok)


def _amount(t: str) -> int:
    pats = [r"(?:cod|rs\.?|rupees?|pkr|price|amount|bill|qeemat|keemat|total)\s*[:=\-]?\s*(\d[\d,]*(?:\.\d+)?\s*k?)\b",
            r"\b(\d[\d,]*(?:\.\d+)?\s*k?)\s*(?:rs|rupay|rupaye|rupees?|pkr|ka\s+cod|cod|روپے)",
            r"(\d[\d,]*)\s*روپے", r"\b(\d+(?:\.\d+)?\s?k)\b"]
    for p in pats:
        for m in re.finditer(p, t, re.I):
            s = m.group(1).replace(",", "").replace(" ", "").lower()
            mult = 1000 if s.endswith("k") else 1
            try:
                v = int(float(s.rstrip("k")) * mult)
            except ValueError:
                continue
            if 50 <= v <= 500000:
                return v
    # fallback: a standalone 3-6 digit number that is not a house/street/size number
    for m in re.finditer(r"(?<![\w#/-])(\d{3,6})(?![\w/-])", t):
        before = t[max(0, m.start() - 12):m.start()].lower()
        if not re.search(r"(?:^|\W)(house|h|#|no\.?|number|street|st|gali|block|plot|flat|size|makan|sector|phase)\s*$", before):
            v = int(m.group(1))
            if 300 <= v <= 500000:
                return v
    return 0


def _items(t: str):
    toks = re.findall(r"[\w&'-]+", t.lower())
    found, total = [], 0
    for i, tok in enumerate(toks):
        n = _num(tok)
        if n is None or i + 1 >= len(toks):
            continue
        j, words = i + 1, []
        if toks[j] in ("x", "pcs", "pc", "piece", "pieces", "adad"):
            j += 1
        while j < len(toks) and len(words) < 3:
            w = toks[j]
            if w in STOP or w in CITIES or w.isdigit():
                break
            words.append(w)
            j += 1
            if w in PRODUCTS:
                break
        if words and (any(w in PRODUCTS for w in words) or (words[0] in COLORS and len(words) > 1)):
            found.append(f"{n} {' '.join(words)}")
            total += n
    if not found:  # a product word with no count ("ek" implied)
        p = next((w for w in toks if w in PRODUCTS), "")
        if p:
            return f"1 {p}", 1
    return ", ".join(found), max(total, 1)


def _name(t: str) -> str:
    bad = {"is", "us", "mujh", "mujhe", "aap", "inn", "unn", "in", "un", "isko", "usko", "sab", "ghar", "address",
           "phone", "order", "parcel", "bhai", "rider", "courier", "cod", "jis", "kis", "mere", "hum", "tcs", "do", "ek"}
    pats = [r"(?:naam|name|nam)\s*[:\-]?\s*(?:hai\s+)?([a-z]+(?:\s(?!ko\b|hai\b|phone\b|city\b)[a-z]+)?)",
            r"mera\s+naam\s+([a-z]+(?:\s(?!hai\b)[a-z]+)?)", r"\b([a-z]+)\s+ka\s+order\b", r"\bmain\s+([a-z]+)\s+(?:hoon|hun|bol)",
            r"\b([a-z]+(?:\s(?:bhai|sahab|baji|khan|ahmed|ali|butt|malik|sheikh|qureshi|raza|bibi|iqbal|hussain))?)\s+ko\b"]
    for p in pats:
        for m in re.finditer(p, t, re.I):
            n = m.group(1).strip()
            if n.split()[0].lower() not in bad and n.lower() not in CITIES and not n.isdigit():
                return n.title()
    return ""


def _address(t: str, city: str) -> str:
    m = re.search(r"(?:address|adress|addres|pata|add)\s*[:\-]\s*(.+)", t, re.I)
    if m:
        return m.group(1).strip()
    parts = [p.strip() for p in re.split(r"[,\n.؛،]+", t) if p.strip()]
    keep = [p for p in parts if re.search(ADDR_HINT, p, re.I)]
    return ", ".join(keep)


def parse_rules(text: str) -> ParsedOrder:
    t = " ".join(text.split())
    phone_m = re.search(r"(\+?92[\s-]?3\d{2}[\s-]?\d{7}|0?3\d{2}[\s-]?\d{3,8})", t)
    phone = normalize_phone(phone_m.group(1)) if phone_m else ""
    t_np = t.replace(phone_m.group(1), " ") if phone_m else t
    city = find_city(t_np)
    items, qty = _items(t_np)
    courier = next((v for k, v in COURIERS.items() if re.search(rf"\b{re.escape(k)}\b", t_np, re.I)), "")
    return ParsedOrder(customer_name=_name(t_np), phone=phone, city=city, items=items, qty=qty,
                       cod_amount=_amount(t_np), address=_address(t_np, city), courier=courier)


SYSTEM = """You extract COD orders for a Pakistani online shop from messy WhatsApp text in Roman Urdu, Urdu or English.
Fields: customer_name, phone (Pakistani mobile, digits as written), city (canonical English name), items (e.g. "2 black shirts"),
qty (total int), cod_amount (int rupees; "3.5k" = 3500), address (the delivery address text only, no city name needed),
courier (TCS|Leopards|PostEx|Trax|M&P or ""). Use "" or 0 when unknown. Never invent data.
items is whatever product the text names, copied as written even if the word is unfamiliar, misspelled or local
("2000 ka khera" -> items "1 khera"; "do lawn ke jore" -> "2 lawn jore"). Leave items "" only if no product is named at all."""


def parse(text: str) -> tuple[ParsedOrder, str]:
    """Returns (order, engine). Rules first, LLM fills gaps; rules phone wins if valid (LLMs mangle digits)."""
    base = parse_rules(text)
    ai = llm.json_call(SYSTEM, text, ParsedOrder)
    if not ai:
        return base, "rules"
    merged = ai.model_copy()
    for f in ParsedOrder.model_fields:
        if not getattr(merged, f) and getattr(base, f):
            setattr(merged, f, getattr(base, f))
    merged.phone = base.phone if phone_valid(base.phone) else normalize_phone(ai.phone)
    return merged, llm.name()
