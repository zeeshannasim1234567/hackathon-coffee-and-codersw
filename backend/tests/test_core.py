import pytest
from fastapi.testclient import TestClient
from app.services.parser import parse_rules
from app.services.address import clean
from app.services.risk import compute, band
from app.services.pipeline import classify, classify_answer
from app.main import app


@pytest.fixture(scope="module")
def c():
    with TestClient(app) as client:
        client.post("/api/demo/reset")
        yield client


@pytest.mark.parametrize("text,exp", [
    ("Ali ko Lahore 2 shirts COD 3500 0300-0000108", dict(customer_name="Ali", city="Lahore", qty=2, cod_amount=3500, phone="03000000108")),
    ("naam: sara khan, karachi, do kurtay 3.5k cod, +92 300 0000111", dict(city="Karachi", qty=2, cod_amount=3500, phone="03000000111")),
    ("bhai 1 watch bhej do pindi, rs. 8,900, 03000000104", dict(city="Rawalpindi", cod_amount=8900, qty=1)),
    ("عائشہ کو لاہور 2 suits 4500 روپے 03000000101", dict(city="Lahore", cod_amount=4500, phone="03000000101")),
])
def test_parser(text, exp):
    p = parse_rules(text).model_dump()
    for k, v in exp.items():
        assert p[k] == v, (k, p)


def test_parser_items_and_address():
    p = parse_rules("Hamza ko 3 black hoodies, faisalabad, house 12 gali 4 madina town, cod 6000")
    assert "hoodies" in p.items and p.qty == 3 and "gali 4" in p.address


def test_address_full_and_missing():
    a = clean("House 77, Street 12, Model Town", "Lahore")
    assert a["house"] == "77" and a["street"] == "12" and a["area"] == "Model Town" and a["province"] == "Punjab"
    assert a["confidence"] >= 0.9 and not a["missing"]
    b = clean("gali 5, masjid ke samne, doodh wali dukaan ke paas", "")
    assert b["street"] == "5" and "masjid" in b["landmark"].lower()
    assert "house number missing" in b["missing"] and "city missing" in b["missing"] and b["confidence"] < 0.5


def test_address_landmark_only():
    a = clean("chowk ke paas", "Multan")
    assert a["landmark_only"] and a["house"] == ""


def test_risk_bands_and_reasons():
    safe, _ = compute({"phone": "03000000101", "cod_amount": 2000, "city": "Lahore", "qty": 1}, {"confidence": .9}, {"delivered": 5}, "confirmed")
    risky, reasons = compute({"phone": "0300123", "cod_amount": 9000, "city": "", "qty": 10, "raw_text": "urgent"},
                             {"confidence": .2, "landmark_only": True}, {"refused": 2, "names_on_phone": 3}, "no_answer")
    assert band(safe) == "safe" and band(risky) == "risky" and len(reasons) >= 5


def test_intents_and_call_answers():
    assert classify("mera parcel kahan hai", "customer") == "tracking"
    assert classify("suit kharab nikla", "customer") == "complaint"
    assert classify("order cancel kar dein", "customer") == "cancel"
    assert classify("2 shirts chahiye lahore cod 3000 03000000150", "customer") == "order"
    assert classify_answer("ji haan bhej dein") == "confirmed"
    assert classify_answer("ji nahi maine order nahi kiya") == "cancel_requested"
    assert classify_answer("yes please send it") == "confirmed" and classify_answer("no I did not order this") == "cancel_requested"
    assert classify("where is my parcel?", "customer") == "tracking"
    assert classify_answer("") == "no_answer"
    assert classify_answer("baad mein call karna") == "unclear"
    assert classify_answer("ہاں جی") == "confirmed"


def test_approval_gate(c):
    before = len(c.get("/api/messages?phone=03000000150").json())
    r = c.post("/api/inbox/message", json={"text": "Zara ko Lahore 2 shirts COD 3000, house 5 street 2 gulberg", "phone": "03000000150"}).json()
    assert r["intent"] == "order" and r["draft_id"]
    # Nothing was sent to the customer yet: the draft is waiting for approval
    assert len(c.get("/api/messages?phone=03000000150").json()) == before + 1  # only the incoming message
    d = c.post(f"/api/drafts/{r['draft_id']}/approve", json={"edits": {"order": {"cod_amount": 3200}}}).json()
    assert d["status"] == "approved"
    msgs = c.get("/api/messages?phone=03000000150").json()
    assert msgs[-1]["direction"] == "out" and not msgs[-1]["auto"]
    assert c.post(f"/api/drafts/{r['draft_id']}/approve", json={}).status_code == 400  # cannot run twice
    log = c.get("/api/approvals").json()
    assert log[0]["draft_id"] == r["draft_id"] and log[0]["decision"] == "approved"


def test_reject_and_tracking_autoreply(c):
    r = c.post("/api/inbox/message", json={"text": "parcel kahan hai?", "phone": "03000000104"}).json()
    assert r["intent"] == "tracking" and "LP5520019" in r["auto_reply"]
    r2 = c.post("/api/inbox/message", json={"text": "refund chahiye kharab cheez aayi", "phone": "03000000109"}).json()
    assert c.post(f"/api/drafts/{r2['draft_id']}/reject", json={"reason": "test"}).json()["status"] == "rejected"


def test_call_flow_and_manifest(c):
    assert c.post("/api/calls/run").json()["queued"] >= 1
    q = c.get("/api/calls/queue?phone=03000000101").json()
    res = c.post(f"/api/calls/{q[0]['order']['id']}/answer", json={"answer": "haan ji confirm"}).json()
    assert res["outcome"] == "confirmed" and res["draft_id"]
    d = c.post(f"/api/drafts/{res['draft_id']}/approve", json={}).json()
    assert d["result"]["tracking_id"]
    m = c.post("/api/manifest/request").json()
    out = c.post(f"/api/drafts/{m['id']}/approve", json={}).json()
    assert out["result"]["count"] >= 1 and out["result"]["url"].startswith("/exports/")


@pytest.mark.parametrize("folder,name,content_type", [
    ("manifests", f"manifest_20261212_120000_{'a' * 32}.csv", "text/csv"),
    ("voice", f"voice_{'b' * 32}.mp3", "audio/mpeg"),
])
def test_s3_files_get_fresh_download_links(c, monkeypatch, folder, name, content_type):
    from unittest.mock import Mock
    from app.providers import storage

    s3 = Mock()
    s3.generate_presigned_url.side_effect = ["https://example.test/first", "https://example.test/second"]
    monkeypatch.setattr(storage.config, "STORAGE", "s3")
    monkeypatch.setattr(storage.config, "S3_BUCKET", "cod-shield-test")
    monkeypatch.setattr(storage, "s3_client", lambda: s3)
    key = f"{folder}/{name}"

    saved = storage.save(name, b"demo", content_type)
    assert saved == {"storage": "s3", "location": f"s3://cod-shield-test/{key}", "url": f"/api/files/{key}"}
    s3.put_object.assert_called_once_with(Bucket="cod-shield-test", Key=key, Body=b"demo", ContentType=content_type)
    s3.generate_presigned_url.assert_not_called()

    first = c.get(saved["url"], follow_redirects=False)
    second = c.get(saved["url"], follow_redirects=False)
    assert first.status_code == second.status_code == 307
    assert first.headers["cache-control"] == "no-store"
    assert first.headers["location"] != second.headers["location"]
    params = {"Bucket": "cod-shield-test", "Key": key}
    if folder == "manifests":
        params["ResponseContentDisposition"] = f'attachment; filename="{name}"'
    s3.generate_presigned_url.assert_called_with("get_object", Params=params, ExpiresIn=3600)
    assert c.get("/api/files/other/unknown.txt").status_code == 404
    assert s3.generate_presigned_url.call_count == 2


def test_echo_detection():
    from app.services.pipeline import echo_score, explain_answer
    script = "Hello Ayesha, this is an automated call from Rang Bazaar. You ordered 2 lawn suits. Do you confirm this order? Please say yes or no."
    assert echo_score("this is an automated call from rang bazaar you ordered", script) >= 0.6
    assert echo_score("yes please send it", script) < 0.6
    assert echo_score("Yes, I confirm this order, please send the lawn suits", script) < 0.6
    assert "ji haan" in explain_answer("ji haan bhej dein")


def test_machine_detection():
    assert classify_answer("The number you have dialed is not available, please try again later") == "machine"
    assert classify_answer("Aap ka matlooba number is waqt band hai") == "machine"
    assert classify_answer("Please leave a message after the beep") == "machine"
    assert classify_answer("thank you") == "unclear"
    assert classify_answer("yes please") == "confirmed"


def test_urdu_voice_routing_and_transliteration():
    from app.providers import tts
    from app.services.urdu import to_urdu
    assert to_urdu("Sana Malik, 3 kurtis, Islamabad") == "ثنا ملک، 3 کرتیاں، اسلام آباد".replace("،", ",")
    assert tts.voice_for("السلام علیکم", "")[0] == "ur-PK-UzmaNeural"
    assert tts.voice_for("Hello", "en-male")[0] == "en-IN-PrabhatNeural"
    assert tts.voice_for("السلام علیکم", "en-male")[0] == "ur-PK-UzmaNeural"  # never an English voice on Urdu script
    assert tts.voice_for("Aap ka order", "")[0] == "en-IN-NeerjaNeural"
    # owner's pick: multilingual voices read Urdu script, Hindi voices only get the Roman Urdu line, unknown names are ignored
    assert tts.voice_for("السلام علیکم", "ur-female", "en-US-EmmaMultilingualNeural")[0] == "en-US-EmmaMultilingualNeural"
    assert tts.voice_for("السلام علیکم", "ur-female", "hi-IN-MadhurNeural")[0] == "ur-PK-UzmaNeural"
    assert tts.voice_for("Aap ka order", "ur-female", "hi-IN-MadhurNeural")[0] == "hi-IN-MadhurNeural"
    assert tts.voice_for("السلام علیکم", "ur-female", "evil-voice")[0] == "ur-PK-UzmaNeural"


def test_sentence_gaps_are_shortened():
    """Neural voices leave ~1 s after each sentence; the clip is re-cut so the bot doesn't sound laggy."""
    import io
    import av
    import numpy as np
    from app.providers.tts import _tighten
    sr = 24000
    tone = (np.sin(np.arange(sr // 2) * 2 * np.pi * 300 / sr) * 8000).astype(np.int16)
    pcm = np.concatenate([tone, np.zeros(sr, np.int16), tone])       # 0.5 s speech, 1 s silence, 0.5 s speech
    buf = io.BytesIO()
    oc = av.open(buf, "w", format="mp3")
    st = oc.add_stream("libmp3lame", rate=sr)
    st.layout = "mono"
    fr = av.AudioFrame.from_ndarray(pcm.reshape(1, -1), format="s16", layout="mono")
    fr.sample_rate = sr
    for pkt in [*st.encode(fr), *st.encode(None)]:
        oc.mux(pkt)
    oc.close()
    dur = lambda b: sum(f.samples for f in av.open(io.BytesIO(b)).decode(audio=0)) / sr  # noqa: E731
    assert dur(buf.getvalue()) > 1.9
    assert dur(_tighten(buf.getvalue(), 200)) < 1.4


def test_call_outcome_risk_policy():
    from app.services.risk import compute
    trusted = ({"cod_amount": 2000, "phone": "03000000101", "city": "Lahore", "qty": 1, "raw_text": ""},
               {"confidence": 0.9, "landmark_only": False}, {"delivered": 6, "refused": 0, "names_on_phone": 1})
    assert compute(*trusted, "machine")[0] == 100           # a bot answered: nobody confirmed the order
    assert compute(*trusted, "cancel_requested")[0] == 100
    assert compute(*trusted, "no_answer")[0] >= 61          # unverified = Risky band
    assert 31 <= compute(*trusted, "unclear")[0] <= 60      # Check band
    assert compute(*trusted, "confirmed")[0] <= 30


def test_answer_with_bot_echo_tail():
    from app.services.pipeline import classify_answer, classify_best
    script = "Do you confirm this order? Please say yes or no."
    assert classify_answer("yes or no yes", script) == "confirmed"         # mic caught the bot's last words first
    assert classify_answer("please say yes or no", script) == "unclear"    # only the echo, no answer
    assert classify_answer("G Han bilkul") == "confirmed"                  # en-IN hearing "ji haan"
    assert classify_answer("یس کنفرم") == "confirmed"                      # English words in Urdu script
    assert classify_answer("नहीं कैंसल कर दो") == "cancel_requested"       # Urdu heard as Hindi
    assert classify_answer("don't cancel it") == "confirmed"
    assert classify_best(["yes or no", "yes or no yes"], script)[0] == "confirmed"


def test_chat_messages_are_read_in_their_own_language():
    from app.services.urdu import spoken_message
    t, k = spoken_message("URGENT 10 t-shirts chahiye Multan, chowk ke paas aa jana. Rs. 12,500 cod")
    assert k == "ur-female" and "چاہیے" in t and "ملتان" in t and "12500 روپے" in t and not any(c.isascii() and c.isalpha() for c in t)
    assert spoken_message("مجھے 2 شرٹس چاہیے")[1] == "ur-female"
    t, k = spoken_message("Is my order shipped? I paid Rs 2,500 COD")
    assert k == "en-male" and "rupees" in t and "cash on delivery" in t


def test_owner_reply_goes_out_from_the_shop_and_is_logged():
    from fastapi.testclient import TestClient
    from sqlmodel import Session, select
    from app.main import app
    from app.db import engine
    from app.models import ApprovalLog, Draft, Message
    c = TestClient(app)
    c.post("/api/inbox/message", json={"text": "shoes ka size chhota aaya hai, exchange karwa dein", "phone": "03000000177", "sender": "customer"})
    r = c.post("/api/chats/03000000177/reply", json={"text": "Ji bilkul, kal rider exchange le aayega."})
    assert r.status_code == 200
    with Session(engine) as s:
        out = s.exec(select(Message).where(Message.phone == "03000000177", Message.direction == "out")).all()
        assert [m.text for m in out] == ["Ji bilkul, kal rider exchange le aayega."]
        d = s.get(Draft, r.json()["draft_id"])
        assert d.status == "approved" and s.exec(select(ApprovalLog).where(ApprovalLog.draft_id == d.id)).first()
        # the assistant's suggestion for this chat was closed, not left hanging
        assert not [x for x in s.exec(select(Draft).where(Draft.status == "pending", Draft.action == "send_reply")).all() if "03000000177" in x.payload]


def test_delivery_time_questions_are_tracking_not_complaints():
    from app.services.pipeline import classify
    for t in ["meri delivery ka time kia ha", "parcel kab tak aayega?", "When will my order come?", "order abhi tak nahi aaya", "kitne din lagenge"]:
        assert classify(t, "customer") == "tracking", t
    assert classify("shoes ka size chhota aaya hai", "customer") == "complaint"
    assert classify("bhai mera order cancel kar dein, ab nahi chahiye", "customer") == "cancel"


def test_questions_the_records_answer_get_an_instant_reply():
    """Owner's policy: facts already in the database go out at once; anything needing judgment waits for Approve."""
    from fastapi.testclient import TestClient
    from sqlmodel import Session, select
    from app.main import app
    from app.db import engine
    from app.models import Draft, Message, Order
    c = TestClient(app)
    ph = "03000000188"
    with Session(engine) as s:
        s.add(Order(phone=ph, customer_name="Test Buyer", city="Lahore", items="2 lawn suits", qty=2, cod_amount=5000,
                    status="confirmed", raw_text="2 lawn suits chahiye", address_raw="House 4, Street 9, Johar Town, Lahore"))
        s.commit()
    for q, must in [("mera order kitne ka tha?", "5,000"), ("Is my order confirmed?", "confirmed"),
                    ("mera address kya likha hai", "Johar Town"), ("meri delivery ka time kia ha", "confirm")]:
        r = c.post("/api/inbox/message", json={"text": q, "phone": ph, "sender": "customer"}).json()
        assert must in (r.get("auto_reply") or ""), (q, r)
        assert "draft_id" not in r, q
    r = c.post("/api/inbox/message", json={"text": "suit ka rang kharab nikla, exchange karwa dein", "phone": ph}).json()
    assert r.get("draft_id") and not r.get("auto_reply")   # judgment call: owner approves
    with Session(engine) as s:
        assert len(s.exec(select(Message).where(Message.phone == ph, Message.auto == True)).all()) == 4  # noqa: E712


def test_newest_unshipped_order_wins_over_an_old_parcel():
    from sqlmodel import Session
    from app.db import engine
    from app.models import Order, Parcel
    from app.services import facts
    ph = "03000000189"
    with Session(engine) as s:
        old = Order(phone=ph, customer_name="X", items="1 shawl", cod_amount=1500, status="booked", tracking_id="TCS111222333")
        s.add(old); s.commit(); s.refresh(old)
        s.add(Parcel(order_id=old.id, tracking_id="TCS111222333", courier="TCS", phone=ph, customer_name="X", city="Lahore", cod_amount=1500, status="Delivered"))
        s.add(Order(phone=ph, customer_name="X", items="2 kurtis", cod_amount=3000, status="confirmed")); s.commit()
        reply, _ = facts.answer(s, "where is my parcel?", ph, "tracking")
        assert "confirmed" in reply and "TCS111222333" not in reply


def test_urdu_script_voice_notes_are_understood():
    from app.services.pipeline import classify
    assert classify("ہلو میرا اوڈر کنسل کر دیا جائے", "customer") == "cancel"
    assert classify("مجھے یہ آرڈر نہیں چاہیے", "customer") == "cancel"
    assert classify("سوٹ خراب نکلا ہے", "customer") == "complaint"
    assert classify("میرا پارسل کہاں ہے", "customer") == "tracking"


def test_vague_message_goes_to_the_ai_with_the_customers_records(monkeypatch):
    """With an AI switched on (Grok / Claude), a vague message is understood by the AI, the draft reply is grounded in
    the customer's own records, and it still waits for the owner's approval."""
    from fastapi.testclient import TestClient
    from sqlmodel import Session
    from app.main import app
    from app.db import engine
    from app.models import Order
    from app.providers import llm
    seen = {}

    def fake_complete(system, user, max_tokens=600, **kw):
        if "You read WhatsApp" in system:
            return '{"intent": "other"}'
        seen["user"] = user
        return "Ji, aap ka 1 shawl wala order confirm hai aur jald ship hoga. Kya koi aur cheez chahiye?"
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "complete", fake_complete)
    ph = "03000000191"
    with Session(engine) as s:
        s.add(Order(phone=ph, customer_name="V", items="1 shawl", cod_amount=1800, status="confirmed", city="Lahore")); s.commit()
    r = TestClient(app).post("/api/inbox/message", json={"text": "bhai woh jo maine liya tha, sab theek chal raha hai na?", "phone": ph}).json()
    assert "1 shawl" in seen["user"] and "Rs. 1800" in seen["user"]          # the AI was given the real records
    assert r.get("draft_id") and "shawl" in r["draft_reply"]                  # and its reply waits for approval


def test_ai_understands_vague_cancels_and_vague_record_questions(monkeypatch):
    """With an AI on, a vague cancel no keyword rule knows becomes a cancel request that waits for Approve,
    and a vague question about a recorded fact gets the answer from the records at once."""
    from fastapi.testclient import TestClient
    from sqlmodel import Session
    from app.main import app
    from app.db import engine
    from app.models import Draft, Order
    from app.providers import llm
    meaning = {"rehne do yaar, zaroorat nahi rahi": '{"intent": "cancel", "topics": []}',
               "woh cheez kitne mein padi thi": '{"intent": "order", "topics": ["price"]}'}   # an AI slip: no items, so not an order

    def fake_complete(system, user, max_tokens=600, **kw):
        if "You read WhatsApp" in system:
            return meaning[user]
        return "Ji, aap ka order cancel karne ki request mil gayi hai. Hum confirm kar ke batate hain."
    monkeypatch.setattr(llm, "available", lambda: True)
    monkeypatch.setattr(llm, "complete", fake_complete)
    ph = "03000000192"
    with Session(engine) as s:
        o = Order(phone=ph, customer_name="W", items="2 bedsheets", cod_amount=3200, status="confirmed", city="Multan")
        s.add(o); s.commit(); oid = o.id
    c = TestClient(app)
    r = c.post("/api/inbox/message", json={"text": "rehne do yaar, zaroorat nahi rahi", "phone": ph}).json()
    assert r["intent"] == "cancel" and r.get("draft_id") and "auto_reply" not in r
    with Session(engine) as s:
        d = s.get(Draft, r["draft_id"])
        assert d.action == "cancel_order" and d.status == "pending" and d.order_id == oid   # waits for the owner
        assert s.get(Order, oid).status == "confirmed"                                    # nothing changed yet
    r = c.post("/api/inbox/message", json={"text": "woh cheez kitne mein padi thi", "phone": ph}).json()
    assert "3,200" in r.get("auto_reply", "") and "draft_id" not in r                     # straight from the records


def test_a_cancel_request_never_gets_stuck():
    """Rejecting a cancel request keeps the order (back to Ready to ship); an orphaned request can be decided from the card."""
    from fastapi.testclient import TestClient
    from sqlmodel import Session
    from app.main import app
    from app.db import engine
    from app.models import Order
    from app.services import approval
    c = TestClient(app)
    with Session(engine) as s:
        a = Order(phone="03000000193", customer_name="X", items="1 cap", cod_amount=900, status="cancel_requested")
        b = Order(phone="03000000194", customer_name="Y", items="1 cap", cod_amount=900, status="cancel_requested")
        s.add(a); s.add(b); s.commit()
        d = approval.request_approval(s, "cancel_order", {}, "Cancel", a.id)
        approval.reject(s, d.id)
        assert s.get(Order, a.id).status == "confirmed"
        bid = b.id
    assert c.post(f"/api/orders/{bid}/cancel-request", json={"cancel": True}).status_code == 200
    with Session(engine) as s:
        assert s.get(Order, bid).status == "cancelled"
    assert c.post(f"/api/orders/{bid}/cancel-request", json={"cancel": True}).status_code == 400


def test_cancel_after_shipping_offers_send_back_or_keep():
    """A shipped order can't just be cancelled: the owner picks 'send it back' (risky buyer) or 'keep the sale'."""
    import json
    from fastapi.testclient import TestClient
    from sqlmodel import Session, select
    from app.main import app
    from app.db import engine
    from app.models import Draft, Message, Order, Parcel
    c = TestClient(app)
    ids = []
    with Session(engine) as s:
        for ph, score in (("03000000195", 80), ("03000000196", 10)):
            o = Order(phone=ph, customer_name="Z", items="1 watch", cod_amount=5000, status="booked", courier="TCS",
                      tracking_id="TCS99887766", risk_score=score)
            s.add(o); s.commit()
            s.add(Parcel(tracking_id=o.tracking_id, order_id=o.id, courier="TCS", customer_name="Z", phone=ph, city="Lahore", cod_amount=5000, status="In transit"))
            s.commit(); ids.append((ph, o.id))
    drafts = []
    for ph, oid in ids:
        r = c.post("/api/inbox/message", json={"text": "order cancel kar do, nahi chahiye", "phone": ph}).json()
        with Session(engine) as s:
            d = s.get(Draft, r["draft_id"]); drafts.append(d.id)
            assert d.action == "return_parcel" and s.get(Order, oid).status == "booked"     # nothing happens before Approve
    with Session(engine) as s:
        assert json.loads(s.get(Draft, drafts[0]).payload)["recommend"] == "return"          # risky buyer: call it back
        assert json.loads(s.get(Draft, drafts[1]).payload)["recommend"] == "keep"            # trusted buyer: try to keep the sale
    assert c.post(f"/api/drafts/{drafts[0]}/approve", json={"edits": {"choice": "return"}}).status_code == 200
    assert c.post(f"/api/drafts/{drafts[1]}/approve", json={"edits": {"choice": "keep"}}).status_code == 200
    with Session(engine) as s:
        assert s.get(Order, ids[0][1]).status == "returning"
        assert s.exec(select(Parcel).where(Parcel.order_id == ids[0][1])).first().status == "Returning"
        assert s.get(Order, ids[1][1]).status == "booked"
        last = s.exec(select(Message).where(Message.phone == ids[1][0]).order_by(Message.id.desc())).first()
        assert last.sender == "shop" and "on its way" in last.text or "raste" in last.text


def test_no_confirmation_call_without_a_phone_number():
    """An order with no number can't be approved for calling; once the owner adds one, Start calls rings it."""
    from fastapi.testclient import TestClient
    from sqlmodel import Session
    from app.main import app
    from app.db import engine
    from app.models import Order
    c = TestClient(app)
    r = c.post("/api/inbox/message", json={"text": "Ali ko 2 shirts bhejni hain 3000 COD Lahore", "sender": "owner"}).json()
    oid = r["order"]["id"]
    bad = c.post(f"/api/drafts/{r['draft_id']}/approve", json={})
    assert bad.status_code == 400 and "phone" in bad.json()["detail"]
    assert c.post(f"/api/orders/{oid}/phone", json={"phone": "12"}).status_code == 400
    assert c.post(f"/api/orders/{oid}/phone", json={"phone": "0300 1112233"}).status_code == 200
    assert c.post(f"/api/drafts/{r['draft_id']}/approve", json={}).status_code == 200
    assert any(w["order_id"] == oid and w["has_phone"] for w in c.get("/api/calls/waiting").json())
    run = c.post("/api/calls/run").json()
    assert any(x["order_id"] == oid for x in run["calls"])
    with Session(engine) as s:
        assert s.get(Order, oid).status == "calling"
