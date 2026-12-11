"""DEMO DATA ONLY. Every name, phone number and address below is made up (phones use the fake 0300-0000xxx range).
Run:  python -m seed.seed   (also runs automatically on first start and via POST /api/demo/reset)"""
import json
import random
from datetime import datetime, timedelta
from sqlmodel import SQLModel, Session
from app.db import engine
from app.models import Customer, Order, Parcel
from app.services import courier_mock, risk, pipeline, approval
from app.services.address import clean

CUSTOMERS = [  # name, phone, city, delivered, refused, persona (simulated call behaviour)
    ("Ayesha Khan", "03000000101", "Lahore", 6, 0, "confirm"), ("Bilal Ahmed", "03000000102", "Karachi", 0, 2, "cancel"),
    ("Sana Malik", "03000000103", "Islamabad", 3, 0, "confirm"), ("Usman Tariq", "03000000104", "Rawalpindi", 1, 1, "no_answer"),
    ("Hira Butt", "03000000105", "Faisalabad", 0, 0, "confirm"), ("Kamran Raza", "03000000106", "Multan", 0, 3, "machine"),
    ("Fatima Noor", "03000000107", "Peshawar", 2, 0, "unclear"), ("Ali Hassan", "03000000108", "Lahore", 0, 0, "confirm"),
    ("Zainab Iqbal", "03000000109", "Karachi", 4, 0, "confirm"), ("Hamza Sheikh", "03000000110", "Sialkot", 0, 0, "cancel"),
]

MSGS = [  # what each buyer actually wrote (made up), in the mix of English and Roman Urdu real buyers use
    "Assalam o alaikum, mujhe 2 lawn suits chahiye. House 14, Street 3, Block C, Johar Town Lahore. Cash on delivery please",
    "bhai smart watch bhej do jaldi, korangi mein masjid ke samne wali gali. 8900 cod",
    "Hi! I'd like 3 kurtis in medium. House 221, Street 41, G-11/2 Islamabad. COD please",
    "1 perfume chahiye, Satellite Town Rawalpindi, Commercial Market ke paas. Payment delivery pe karunga",
    "2 shawls bhej dein please, H# 9 gali 7 Peoples Colony Faisalabad",
    "URGENT 10 t-shirts chahiye Multan, chowk ke paas aa jana. 12500 cod, abhi bhejo",
    "Salam, 1 black abaya chahiye. Flat 4, Hayatabad Phase 3, Peshawar",
    "Need 2 jeans, size 32. House 77, Street 12, Model Town Lahore. COD",
    "1 bedsheet king size please. House B-45, Block 13, Gulshan-e-Iqbal Karachi",
    "Shoes size 7 aur 8 dono bhej dein, same address G-11/2",
    "Ek dupatta bhi bhej dein, same address Johar Town wala",
    "earbuds chahiye, Sialkot cantt school ke peeche. 4200 cod theek hai",
]

ORDERS = [  # phone, items, qty, cod, courier, address, status
    ("03000000101", "2 lawn suits", 2, 6400, "TCS", "House 14, Street 3, Block C, Johar Town", "call_pending"),
    ("03000000102", "1 smart watch", 1, 8900, "Leopards", "masjid ke samne wali gali, Korangi", "call_pending"),
    ("03000000103", "3 kurtis", 3, 5100, "PostEx", "House 221, Street 41, G-11/2", "call_pending"),
    ("03000000104", "1 perfume", 1, 2800, "TCS", "Satellite Town, near Commercial Market", "call_pending"),
    ("03000000105", "2 shawls", 2, 4600, "Leopards", "H# 9, gali 7, Peoples Colony", "confirmed"),
    ("03000000106", "10 t-shirts", 10, 12500, "PostEx", "chowk ke paas", "call_pending"),
    ("03000000107", "1 abaya", 1, 3900, "TCS", "Flat 4, Hayatabad Phase 3", "call_pending"),
    ("03000000108", "2 jeans", 2, 5200, "Leopards", "House 77, Street 12, Model Town", "call_pending"),
    ("03000000109", "1 bedsheet", 1, 3200, "TCS", "House B-45, Block 13, Gulshan-e-Iqbal", "booked"),
    ("03000000103", "2 shoes", 2, 7800, "PostEx", "House 221, Street 41, G-11/2", "booked"),
    ("03000000101", "1 dupatta", 1, 1500, "TCS", "House 14, Street 3, Block C, Johar Town", "booked"),
    ("03000000110", "1 earbuds", 1, 4200, "Leopards", "Sialkot cantt, school ke peeche", "call_pending"),
]

PARCELS = [  # tracking, courier, phone, name, city, cod, status, location, days since update, settled
    ("TCS771200341", "TCS", "03000000109", "Zainab Iqbal", "Karachi", 3500, "Delivered", "Karachi", 2, False),
    ("TCS771200355", "TCS", "03000000101", "Ayesha Khan", "Lahore", 4200, "Delivered", "Lahore", 3, False),
    ("TCS771200362", "TCS", "03000000103", "Sana Malik", "Islamabad", 4300, "Delivered", "Islamabad", 5, False),
    ("TCS771200390", "TCS", "03000000107", "Fatima Noor", "Peshawar", 2900, "At hub", "TCS Peshawar hub", 5, False),
    ("LP5520019",    "Leopards", "03000000104", "Usman Tariq", "Rawalpindi", 2600, "In transit", "Leopards Islamabad sorting", 6, False),
    ("LP5520044",    "Leopards", "03000000105", "Hira Butt", "Faisalabad", 3100, "Delivered", "Faisalabad", 1, True),
    ("LP5520071",    "Leopards", "03000000108", "Ali Hassan", "Lahore", 5600, "Out for delivery", "Lahore", 0, False),
    ("LP5520080",    "Leopards", "03000000101", "Ayesha Khan", "Lahore", 2200, "Delivered", "Lahore", 4, False),
    ("PX9002113",    "PostEx", "03000000106", "Kamran Raza", "Multan", 3800, "Returned", "Multan", 2, False),
    ("PX9002150",    "PostEx", "03000000102", "Bilal Ahmed", "Karachi", 4500, "At hub", "PostEx Karachi hub", 4, False),
    ("PX9002177",    "PostEx", "03000000109", "Zainab Iqbal", "Karachi", 1900, "Delivered", "Karachi", 1, True),
    ("PX9002190",    "PostEx", "03000000103", "Sana Malik", "Islamabad", 2700, "Delivered", "Islamabad", 2, False),
]

INBOX = [  # (text, phone, sender, channel) -> run through the REAL pipeline so drafts exist on first open
    ("Ali ko Lahore 2 black shirts COD 3500, number 0300-0000108, address house 77 street 12 model town", "", "owner", "voice"),
    ("assalam o alaikum mujhe 3 kurtay chahiye medium size, naam Hira, faisalabad, gali 7 peoples colony masjid ke samne, 4500 ka cod", "03000000105", "customer", "text"),
    ("bhai mera parcel kahan hai? 4 din ho gaye", "03000000104", "customer", "text"),
    ("jo suit bheja tha woh kharab nikla, color bhi ghalat hai. refund chahiye", "03000000101", "customer", "text"),
]


def run():
    random.seed(7)
    SQLModel.metadata.drop_all(engine)
    SQLModel.metadata.create_all(engine)
    now = datetime.now()
    with Session(engine) as s:
        for n, p, c, d, rf, per in CUSTOMERS:
            s.add(Customer(name=n, phone=p, city=c, delivered=d, refused=rf, persona=per))
        s.commit()
        names = {c[1]: (c[0], c[2]) for c in CUSTOMERS}
        for i, (ph, items, qty, cod, cour, addr, st) in enumerate(ORDERS):
            name, city = names[ph]
            a = clean(addr, city)
            o = Order(source="seed", raw_text=MSGS[i], customer_name=name, phone=ph,
                      city=city, address_raw=addr, address_json=json.dumps(a), items=items, qty=qty, cod_amount=cod,
                      courier=cour, status=st, created_at=now - timedelta(hours=30 - i * 2),
                      call_outcome="confirmed" if st in ("confirmed", "booked") else "")
            s.add(o)
            s.commit()
            risk.score_order(s, o, use_llm=False)
            if st == "booked":
                pc = courier_mock.book(o)
                pc.status, pc.last_update = "Picked", now - timedelta(hours=5)
                o.tracking_id = pc.tracking_id
                s.add(pc)
            s.commit()
            if st == "confirmed":
                approval.request_approval(s, "dispatch", {}, f"Dispatch #{o.id} {name} (confirmed, risk {o.risk_score}%)", o.id)
        for t, cour, ph, n, city, cod, st, loc, days, settled in PARCELS:
            s.add(Parcel(tracking_id=t, courier=cour, phone=ph, customer_name=n, city=city, cod_amount=cod, status=st,
                         location=loc, booked_at=now - timedelta(days=days + 3), last_update=now - timedelta(days=days, hours=2),
                         cod_settled=settled))
        s.commit()
        for t, ph, snd, ch in INBOX:
            pipeline.process_incoming(s, t, ph, snd, ch)
    print("Seeded DEMO data.")


if __name__ == "__main__":
    run()
