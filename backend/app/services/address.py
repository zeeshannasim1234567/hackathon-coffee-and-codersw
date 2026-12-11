"""F5: messy Roman Urdu / Urdu / English address -> structured fields + confidence + what's missing."""
import re

CITIES = {
    "lahore": "Lahore", "lhr": "Lahore", "lahor": "Lahore", "karachi": "Karachi", "khi": "Karachi", "krachi": "Karachi",
    "islamabad": "Islamabad", "isb": "Islamabad", "isl": "Islamabad", "rawalpindi": "Rawalpindi", "pindi": "Rawalpindi",
    "rwp": "Rawalpindi", "faisalabad": "Faisalabad", "fsd": "Faisalabad", "multan": "Multan", "peshawar": "Peshawar",
    "pesh": "Peshawar", "quetta": "Quetta", "sialkot": "Sialkot", "gujranwala": "Gujranwala", "hyderabad": "Hyderabad",
    "abbottabad": "Abbottabad", "abbotabad": "Abbottabad", "sargodha": "Sargodha", "bahawalpur": "Bahawalpur",
    "sukkur": "Sukkur", "mardan": "Mardan", "gujrat": "Gujrat", "sahiwal": "Sahiwal", "swabi": "Swabi",
    "mansehra": "Mansehra", "haripur": "Haripur", "jhelum": "Jhelum", "okara": "Okara", "larkana": "Larkana",
    "لاہور": "Lahore", "کراچی": "Karachi", "اسلام آباد": "Islamabad", "راولپنڈی": "Rawalpindi", "پنڈی": "Rawalpindi",
    "پشاور": "Peshawar", "ملتان": "Multan", "فیصل آباد": "Faisalabad", "کوئٹہ": "Quetta", "سیالکوٹ": "Sialkot",
}
PROVINCE = {
    "Lahore": "Punjab", "Rawalpindi": "Punjab", "Faisalabad": "Punjab", "Multan": "Punjab", "Sialkot": "Punjab",
    "Gujranwala": "Punjab", "Sargodha": "Punjab", "Bahawalpur": "Punjab", "Gujrat": "Punjab", "Sahiwal": "Punjab",
    "Jhelum": "Punjab", "Okara": "Punjab", "Karachi": "Sindh", "Hyderabad": "Sindh", "Sukkur": "Sindh",
    "Larkana": "Sindh", "Peshawar": "Khyber Pakhtunkhwa", "Abbottabad": "Khyber Pakhtunkhwa",
    "Mardan": "Khyber Pakhtunkhwa", "Swabi": "Khyber Pakhtunkhwa", "Mansehra": "Khyber Pakhtunkhwa",
    "Haripur": "Khyber Pakhtunkhwa", "Quetta": "Balochistan", "Islamabad": "Islamabad Capital Territory",
}
AREAS = ["dha", "gulberg", "johar town", "model town", "bahria town", "gulshan-e-iqbal", "gulshan e iqbal", "gulshan",
         "gulistan-e-johar", "saddar", "clifton", "north nazimabad", "nazimabad", "satellite town", "cantt", "wapda town",
         "iqbal town", "township", "faisal town", "garden town", "korangi", "malir", "hayatabad", "university town",
         "samanabad", "shadman", "allama iqbal town", "valencia", "askari", "pwd", "e-11", "blue area", "anarkali",
         "ichra", "mughalpura", "liaquatabad", "orangi", "landhi", "gulgasht", "peoples colony", "madina town"]

HOUSE = [r"\b(?:house|h)\s*(?:#|no\.?|number|num)\s*([\w/-]+)", r"\bhouse\s+([a-z]?-?\d[\w/-]*)", r"\bh\s*#?\s*(\d[\w/-]*)",
         r"\bmakan\s*(?:no\.?|number|#|nmbr)?\s*(\d[\w/-]*)", r"\bghar\s*(?:no\.?|number|#)\s*(\d[\w/-]*)",
         r"\bflat\s*(?:#|no\.?|number)?\s*([\w/-]+)", r"\bplot\s*(?:#|no\.?|number)?\s*(\d[\w/-]*)",
         r"مکان\s*(?:نمبر)?\s*(\d+)"]
STREET = [r"\b(?:street|st|gali|galli|gli|lane)\.?\s*(?:#|no\.?|number|nmbr)?\s*(\d+[a-z]?)\b",
          r"\b(\d+)\s*(?:number|no\.?)?\s*(?:gali|galli|street)\b", r"گلی\s*(?:نمبر)?\s*(\d+)"]
LANDMARK = [r"((?:[\w-]+\s){1,4}?(?:ke|kay|k|ki)\s(?:samne|saamne|samnay|paas|pass|peeche|peechay|nazdeek|qareeb|sath|bilkul\ssamne))",
            r"\b((?:near|opposite|opp\.?|behind|nearby|beside)\s+(?:[\w-]+\s?){1,4})", r"((?:\S+\s){1,3}کے\s(?:سامنے|پاس|قریب))"]
AREA_PAT = [r"\b(block\s*[a-z0-9-]+)", r"\b(sector\s*[a-z]-?\d+(?:/\d)?)", r"\b(phase\s*\d+)", r"\b([efgi]-\d{1,2}(?:/\d)?)\b",
            r"\b((?:[a-z]+\s){1,2}(?:colony|town|abad|nagar|society|scheme))\b", r"\b(mohalla\s+[a-z]+(?:\s[a-z]+)?)",
            r"(محلہ\s+\S+)"]


def find_city(text: str) -> str:
    t = text.lower()
    for k, v in CITIES.items():
        if re.search(rf"(?<![\w]){re.escape(k)}(?![\w])", t):
            return v
    return ""


def _first(pats, t):
    for p in pats:
        m = re.search(p, t, re.I)
        if m:
            return m.group(1).strip(" ,.-")
    return ""


def clean(raw: str, city: str = "") -> dict:
    t = " ".join((raw or "").split())
    tl = t.lower()
    house, street, landmark = _first(HOUSE, tl), _first(STREET, tl), _first(LANDMARK, tl)
    area = _first(AREA_PAT, tl)
    if not area:
        area = next((a for a in AREAS if re.search(rf"\b{re.escape(a)}\b", tl)), "")
    elif any(a in tl for a in AREAS):  # prefer "DHA Phase 5" over just "phase 5"
        known = next(a for a in AREAS if a in tl)
        if known not in area:
            area = f"{known} {area}"
    if landmark:  # drop leading area / street words: "7 peoples colony masjid ke samne" -> "masjid ke samne"
        skip = set(area.lower().split()) | {"gali", "galli", "street", "house", "no", "number", "wali", "wala", "k", "ke"}
        words = landmark.split()
        while len(words) > 3 and (words[0].isdigit() or words[0] in skip):
            words.pop(0)
        while words and (words[0].isdigit() or words[0] in skip - {"wali", "wala"}):
            words.pop(0)
        landmark = " ".join(words)
    city = city or find_city(tl)
    out = {"house": house.upper() if house else "", "street": street, "area": area.title(),
           "landmark": landmark.strip().capitalize(), "city": city, "province": PROVINCE.get(city, "")}
    w = {"house": .25, "street": .2, "area": .25, "city": .2, "landmark": .1}
    conf = sum(v for k, v in w.items() if out[k])
    missing = []
    if not house: missing.append("house number missing")
    if not street: missing.append("street/gali number missing")
    if not area: missing.append("area/block missing")
    if not city: missing.append("city missing")
    out.update(confidence=round(conf, 2), missing=missing,
               landmark_only=bool(landmark and not house and not street), raw=t)
    return out
