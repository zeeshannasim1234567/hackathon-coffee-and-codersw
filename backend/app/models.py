"""All tables. Every row the seed creates is made-up DEMO data."""
import json
from datetime import datetime
from typing import Optional
from sqlmodel import SQLModel, Field


def now():
    return datetime.now()


class Customer(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    name: str
    phone: str = Field(index=True)
    city: str = ""
    delivered: int = 0          # mock order history
    refused: int = 0
    persona: str = "confirm"    # how the simulated call behaves: confirm|cancel|no_answer|unclear


class Order(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=now)
    source: str = "text"        # text | voice | seed
    raw_text: str = ""
    customer_name: str = ""
    phone: str = ""
    city: str = ""
    address_raw: str = ""
    address_json: str = "{}"
    items: str = ""
    qty: int = 1
    cod_amount: int = 0
    courier: str = "TCS"
    # draft -> call_pending -> calling -> confirmed|cancel_requested|no_answer|unclear -> booked|cancelled|rejected
    status: str = "draft"
    risk_score: int = 0
    risk_reasons: str = "[]"
    call_outcome: str = ""
    tracking_id: str = ""

    def to_dict(self):
        d = {k: getattr(self, k) for k in type(self).model_fields}  # getattr reloads expired rows
        d["address"] = json.loads(self.address_json or "{}")
        d["risk_reasons"] = json.loads(self.risk_reasons or "[]")
        d.pop("address_json")
        return d


class Parcel(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    tracking_id: str = Field(index=True)
    order_id: Optional[int] = None
    courier: str
    customer_name: str
    phone: str
    city: str
    cod_amount: int
    status: str = "Booked"      # Booked|Picked|In transit|At hub|Out for delivery|Delivered|Returned
    location: str = ""
    booked_at: datetime = Field(default_factory=now)
    last_update: datetime = Field(default_factory=now)
    cod_settled: bool = False


class Message(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=now)
    phone: str = ""
    sender: str = "customer"    # customer | owner | shop
    direction: str = "in"       # in | out
    channel: str = "text"       # text | voice
    text: str = ""
    intent: str = ""
    order_id: Optional[int] = None
    draft_id: Optional[int] = None
    auto: bool = False          # sent automatically (read-only facts from the records only)
    audio_url: str = ""         # voice note recording, if any


class Draft(SQLModel, table=True):
    """A risky action waiting for the owner. Nothing risky runs without one being approved."""
    id: Optional[int] = Field(default=None, primary_key=True)
    created_at: datetime = Field(default_factory=now)
    action: str                 # book_order | dispatch | cancel_order | send_reply | export_manifest
    title: str = ""
    payload: str = "{}"
    status: str = "pending"     # pending | approved | rejected | failed
    order_id: Optional[int] = None
    message_id: Optional[int] = None
    result: str = "{}"

    def to_dict(self):
        d = {k: getattr(self, k) for k in type(self).model_fields}  # getattr reloads expired rows
        d["payload"] = json.loads(self.payload or "{}")
        d["result"] = json.loads(self.result or "{}")
        return d


class ApprovalLog(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    at: datetime = Field(default_factory=now)
    draft_id: int
    action: str
    decision: str               # approved | rejected
    actor: str = "owner"
    details: str = ""


class CallLog(SQLModel, table=True):
    id: Optional[int] = Field(default=None, primary_key=True)
    at: datetime = Field(default_factory=now)
    order_id: int
    script: str = ""
    answer: str = ""
    outcome: str = ""


class Activity(SQLModel, table=True):
    """Work the app did instead of the owner: feeds the 'time saved' counter."""
    id: Optional[int] = Field(default=None, primary_key=True)
    at: datetime = Field(default_factory=now)
    kind: str
    minutes_saved: float = 0
    rs_saved: int = 0
    note: str = ""
