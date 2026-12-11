from datetime import datetime
from typing import Literal, Optional

from pydantic import AwareDatetime, BaseModel, Field

Role = Literal["platform_admin", "operator_admin", "accountant",
               "technician", "agent", "customer"]


class Reading(BaseModel):
    schema_version: int = 1
    seq: int = Field(gt=0, le=9_000_000_000)
    ts: AwareDatetime
    wh: int = Field(ge=0, le=9_000_000_000)
    mv: int = Field(ge=0, le=500_000)
    ma: int = Field(ge=0, le=1_000_000)
    relay_version: int = Field(ge=0, le=9_000_000_000)
    power_w: Optional[int] = Field(default=None, ge=0, le=1_000_000)
    tamper: bool = False
    relay_on: Optional[bool] = None
    counter_reset: bool = False
    firmware: str = Field(default="", max_length=64)
    signal_dbm: Optional[int] = None


class SiteReading(BaseModel):
    schema_version: int = 1
    seq: int = Field(gt=0)
    ts: AwareDatetime
    pv_w: Optional[int] = None
    pv_wh: Optional[int] = None
    battery_soc: Optional[int] = Field(default=None, ge=0, le=100)
    battery_mv: Optional[int] = None
    inverter_status: str = Field(default="", max_length=64)
    load_w: Optional[int] = None
    diesel_seconds: Optional[int] = None


class Login(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    password: str = Field(min_length=1, max_length=256)


class PasswordReset(BaseModel):
    email: str = Field(min_length=3, max_length=254)


class TokenPassword(BaseModel):
    token: str = Field(min_length=10, max_length=256)
    password: str = Field(min_length=10, max_length=256)
    name: str = Field(default="", max_length=120)


class Invite(BaseModel):
    email: str = Field(min_length=3, max_length=254)
    name: str = Field(default="", max_length=120)
    role: Role
    operator_id: Optional[int] = None
    site_id: Optional[int] = None
    customer_id: Optional[int] = None
    agent_id: Optional[int] = None


class OperatorIn(BaseModel):
    name: str = Field(min_length=1, max_length=160)
    slug: str = Field(pattern=r"^[a-z0-9][a-z0-9-]{1,60}$")
    is_demo: bool = False


class SiteIn(BaseModel):
    operator_id: Optional[int] = None
    name: str = Field(min_length=1, max_length=160)
    timezone: str = Field(default="Africa/Lagos", max_length=64)


class FeederIn(BaseModel):
    site_id: int
    name: str = Field(min_length=1, max_length=160)
    feeder_meter_id: Optional[str] = None


class CustomerIn(BaseModel):
    operator_id: Optional[int] = None
    site_id: Optional[int] = None
    name: str = Field(min_length=1, max_length=160)
    phone: str = Field(default="", max_length=32)
    email: str = Field(default="", max_length=254)
    customer_class: Literal["household", "commercial", "productive"] = "household"
    status: Literal["active", "suspended", "closed"] = "active"


class AgentIn(BaseModel):
    operator_id: Optional[int] = None
    site_id: Optional[int] = None
    name: str = Field(min_length=1, max_length=160)
    phone: str = Field(default="", max_length=32)
    email: str = Field(default="", max_length=254)
    commission_bps: int = Field(default=0, ge=0, le=5000)


class MeterIn(BaseModel):
    id: Optional[str] = Field(default=None, pattern=r"^[A-Za-z0-9-]{2,64}$")
    label: str = Field(min_length=1, max_length=160)
    kind: Literal["feeder", "customer"] = "customer"
    site_id: Optional[int] = None
    feeder_id: Optional[int] = None
    customer_id: Optional[int] = None
    serial: str = Field(default="", max_length=128)
    sts_meter_id: Optional[str] = None
    sts_supply_group: Optional[str] = None


class MeterPatch(BaseModel):
    label: Optional[str] = Field(default=None, min_length=1, max_length=160)
    status: Optional[Literal["active", "suspended", "decommissioned"]] = None
    serial: Optional[str] = Field(default=None, max_length=128)


class AssignIn(BaseModel):
    customer_id: Optional[int] = None
    reason: str = Field(default="", max_length=500)


class OverrideIn(BaseModel):
    desired_on: bool
    reason: str = Field(min_length=3, max_length=500)
    hours: int = Field(default=24, ge=1, le=720)


class TariffPlanIn(BaseModel):
    operator_id: Optional[int] = None
    customer_class: Literal["household", "commercial", "productive"] = "household"
    standard_rate: int = Field(ge=1, le=100000)
    lifeline_rate: Optional[int] = Field(default=None, ge=1, le=100000)
    lifeline_wh_per_day: int = Field(default=0, ge=0, le=1_000_000)
    peak_rate: Optional[int] = Field(default=None, ge=1, le=100000)
    peak_start_hour: Optional[int] = Field(default=None, ge=0, le=23)
    peak_end_hour: Optional[int] = Field(default=None, ge=0, le=23)
    daily_charge_kobo: int = Field(default=0, ge=0)
    grace_kobo: int = Field(default=0, ge=0)
    low_balance_kobo: int = Field(default=50000, ge=0)
    friendly_start_hour: Optional[int] = Field(default=None, ge=0, le=23)
    friendly_end_hour: Optional[int] = Field(default=None, ge=0, le=23)
    effective_from: Optional[datetime] = None


class TopupIn(BaseModel):
    kobo: int = Field(ge=100, le=10_000_000)
    reference: str = Field(pattern=r"^[a-zA-Z0-9-]{10,80}$")
    email: str = Field(default="", max_length=254)


class AgentTopupIn(BaseModel):
    customer_id: Optional[int] = None
    meter_id: Optional[str] = None
    amount_kobo: int = Field(ge=100, le=10_000_000)
    reference: str = Field(pattern=r"^[a-zA-Z0-9-]{10,80}$")


class FloatIn(BaseModel):
    amount_kobo: int = Field(ge=100, le=100_000_000)
    reference: str = Field(pattern=r"^[a-zA-Z0-9-]{10,80}$")


class AdjustmentIn(BaseModel):
    customer_id: int
    amount_kobo: int = Field(ge=-10_000_000, le=10_000_000)
    reason: str = Field(min_length=3, max_length=500)
    reference: str = Field(pattern=r"^[a-zA-Z0-9-]{10,80}$")


class RefundIn(BaseModel):
    reason: str = Field(min_length=3, max_length=500)


class AlertAssignIn(BaseModel):
    user_id: int


class AlertResolveIn(BaseModel):
    note: str = Field(min_length=3, max_length=1000)


# Legacy names kept for imports during transition.
class Payment(TopupIn):
    pass


class MeterLabel(BaseModel):
    label: str = Field(min_length=1, max_length=80, pattern=r"\S")


class Tariff(BaseModel):
    base: int = Field(ge=1, le=100000)
    peak: int = Field(ge=1, le=100000)
