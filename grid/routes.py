import asyncio
import hashlib
import hmac
import json
import time
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response

from .auth import COOKIE, CUSTOMER_METER, allow, session
from .billing import GRID_TZ, credit
from .config import PAYSTACK_SECRET, signature
from .models import Login, MeterLabel, Payment, Tariff
from .payments import apply_webhook, provider_name, start_checkout

router = APIRouter()


def db_session(request: Request):
    with request.app.state.pool.connection() as db:
        yield db


DB = Annotated[object, Depends(db_session)]


@router.get("/health")
def health():
    return {"ok": True, "service": "solarvend-api"}


@router.post("/api/session")
def login(body: Login, request: Request, response: Response):
    data = request.app.state.config
    if not hmac.compare_digest(data["users"][body.role].encode(), body.password.encode()):
        raise HTTPException(401, "Incorrect workspace password")
    expires = str(int(time.time()) + 28800)
    mac = signature(data["session_key"], {"role": body.role, "expires": expires})
    response.set_cookie(
        COOKIE, f"{body.role}.{expires}.{mac}", max_age=28800,
        httponly=True, samesite="strict",
    )
    return {"role": body.role}


@router.get("/api/session")
def whoami(role=Depends(session)):
    return {"role": role}


@router.delete("/api/session")
def logout(response: Response):
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.get("/api/meters")
def meters(db: DB, role=Depends(session)):
    return db.execute("""
        SELECT m.id,m.label,m.feeder,m.kind,m.balance,m.desired_on,m.last_seen,
               m.confirmed_version=m.relay_version AS relay_confirmed,
               coalesce(m.last_seen >= now()-interval '20 seconds',false) AS online,
               r.voltage_mv, r.current_ma, r.wh
          FROM meters m LEFT JOIN LATERAL (
            SELECT voltage_mv,current_ma,wh FROM readings
            WHERE meter_id=m.id ORDER BY recorded_at DESC LIMIT 1
          ) r ON true
         WHERE (%s <> 'customer' OR m.id=%s)
         ORDER BY m.id
    """, (role, CUSTOMER_METER)).fetchall()


@router.patch("/api/meters/{meter_id}")
def rename_meter(meter_id: str, body: MeterLabel, db: DB, role=allow("admin")):
    meter = db.execute(
        "UPDATE meters SET label=%s WHERE id=%s RETURNING id,label",
        (body.label.strip(), meter_id),
    ).fetchone()
    if not meter:
        raise HTTPException(404, "Meter not found")
    return meter


@router.get("/api/meters/{meter_id}/history")
def history(meter_id: str, db: DB, role=Depends(session)):
    if role == "customer" and meter_id != CUSTOMER_METER:
        raise HTTPException(403)
    return db.execute("""
        SELECT recorded_at,voltage_mv,current_ma,wh FROM (
          SELECT recorded_at,voltage_mv,current_ma,wh FROM readings
          WHERE meter_id=%s ORDER BY recorded_at DESC LIMIT 120
        ) recent ORDER BY recorded_at""", (meter_id,)).fetchall()


@router.get("/api/alerts")
def alerts(db: DB, role=allow("operator", "technician", "admin")):
    return db.execute("""SELECT a.*,m.label FROM alerts a JOIN meters m ON a.meter_id=m.id
                         ORDER BY a.resolved_at IS NOT NULL, a.opened_at DESC LIMIT 100""").fetchall()


@router.post("/api/alerts/{alert_id}/resolve")
def resolve(alert_id: int, db: DB, role=allow("technician", "admin")):
    result = db.execute("""UPDATE alerts SET resolved_at=coalesce(resolved_at,now())
                           WHERE id=%s RETURNING id""", (alert_id,)).fetchone()
    if not result:
        raise HTTPException(404, "Ticket not found")
    return result


@router.get("/api/ledger")
def ledger(db: DB, role=allow("customer")):
    return db.execute("""SELECT * FROM ledger WHERE meter_id=%s
                         ORDER BY recorded_at DESC LIMIT 50""", (CUSTOMER_METER,)).fetchall()


@router.get("/api/tariffs")
def tariffs(db: DB, role=Depends(session)):
    return db.execute("""SELECT * FROM tariffs WHERE effective_at =
                         (SELECT max(effective_at) FROM tariffs) ORDER BY start_hour""").fetchall()


@router.post("/api/tariffs")
def update_tariff(body: Tariff, db: DB, role=allow("admin")):
    db.execute("""INSERT INTO tariffs VALUES(now(),0,%s),(now(),17,%s),(now(),22,%s)""",
               (body.base, body.peak, body.base))
    return {"timezone": GRID_TZ.key}


@router.get("/api/payment-mode")
def payment_mode(role=allow("customer")):
    return {"provider": provider_name()}


@router.post("/api/payments")
def payment(body: Payment, request: Request, db: DB, role=allow("customer")):
    provider = provider_name()
    db.execute("""INSERT INTO payments VALUES(%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
               (body.reference, CUSTOMER_METER, body.kobo, provider))
    row = db.execute("SELECT * FROM payments WHERE reference=%s", (body.reference,)).fetchone()
    if (row["meter_id"], row["amount_kobo"], row["provider"]) != (CUSTOMER_METER, body.kobo, provider):
        raise HTTPException(409, "Payment reference already used")
    if provider == "local":
        credited = credit(db, body.reference, CUSTOMER_METER, body.kobo)
        db.commit()
        if credited:
            # Reconnect now, do not wait for the next telemetry reading.
            request.app.state.relay.publish_after_commit(
                request.app.state.pool, CUSTOMER_METER
            )
        return {"credited": credited}
    if "@" not in body.email:
        raise HTTPException(422, "Enter the email address for the test checkout")
    db.commit()
    return {"checkout": start_checkout(body.reference, body.email, body.kobo)}


@router.post("/api/webhooks/paystack")
async def paystack_webhook(request: Request):
    raw = await request.body()
    expected = hmac.new(PAYSTACK_SECRET.encode(), raw, hashlib.sha512).hexdigest()
    if not PAYSTACK_SECRET or not hmac.compare_digest(
        request.headers.get("x-paystack-signature", "").encode(), expected.encode()
    ):
        raise HTTPException(401, "Invalid webhook signature")
    try:
        event = json.loads(raw)
        data = event["data"]
        if not isinstance(data, dict):
            raise ValueError("Invalid event data")
    except (ValueError, KeyError, TypeError) as error:
        raise HTTPException(400, "Malformed webhook") from error
    if event.get("event") == "charge.success":
        await asyncio.to_thread(
            apply_webhook, request.app.state.pool, data, request.app.state.relay
        )
    return {"ok": True}
