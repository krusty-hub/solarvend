from typing import Literal

from pydantic import AwareDatetime, BaseModel, Field

Role = Literal["operator", "customer", "admin", "technician"]


class Reading(BaseModel):
    seq: int = Field(gt=0, le=9_000_000_000)
    ts: AwareDatetime
    wh: int = Field(ge=0, le=9_000_000_000)
    mv: int = Field(ge=0, le=500_000)
    ma: int = Field(ge=0, le=1_000_000)
    relay_version: int = Field(ge=0, le=9_000_000_000)


class Login(BaseModel):
    role: Role
    password: str = Field(max_length=128)


class Payment(BaseModel):
    kobo: int = Field(ge=10000, le=10_000_000)
    reference: str = Field(pattern=r"^[a-zA-Z0-9-]{10,80}$")
    email: str = Field(default="", max_length=254)


class MeterLabel(BaseModel):
    label: str = Field(min_length=1, max_length=80, pattern=r"\S")


class Tariff(BaseModel):
    base: int = Field(ge=1, le=100000)
    peak: int = Field(ge=1, le=100000)
