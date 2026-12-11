"""MOCK courier API (TCS / Leopards / PostEx). Not connected to any real courier. Fake tracking + COD settlement."""
import random
from datetime import datetime
from ..models import Parcel, Order

PREFIX = {"TCS": "TCS", "Leopards": "LP", "PostEx": "PX", "Trax": "TRX", "M&P": "MP"}
STATUSES = ["Booked", "Picked", "In transit", "At hub", "Out for delivery", "Delivered", "Returned"]
STUCK_DAYS = 3


def new_tracking(courier: str) -> str:
    return f"{PREFIX.get(courier, 'CS')}{random.randint(10**8, 10**9 - 1)}"


def book(o: Order) -> Parcel:
    return Parcel(tracking_id=new_tracking(o.courier), order_id=o.id, courier=o.courier, customer_name=o.customer_name,
                  phone=o.phone, city=o.city, cod_amount=o.cod_amount, status="Booked", location=f"{o.courier} origin (Lahore)")


def days_since(p: Parcel) -> int:
    return (datetime.now() - p.last_update).days


def is_stuck(p: Parcel) -> bool:
    return p.status not in ("Delivered", "Returned") and days_since(p) > STUCK_DAYS


def view(p: Parcel) -> dict:
    d = {k: getattr(p, k) for k in Parcel.model_fields}
    d.update(stuck=is_stuck(p), days_since_update=days_since(p), mock=True,
             cod_unpaid=p.status == "Delivered" and not p.cod_settled)
    return d
