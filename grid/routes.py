import asyncio
import csv
import hashlib
import hmac
import io
import json
from datetime import datetime, timedelta, timezone
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, HTTPException, Query, Request, Response
from fastapi.responses import PlainTextResponse

from .auth import (
    COOKIE, STAFF_ROLES, allow, authenticate, check_operator_access,
    create_session, current_user, public_user, revoke_session, scope_operator,
)
from .billing import credit
from .features import coming_soon, feature_status, is_available
from .config import APP_BASE_URL, PAYSTACK_SECRET, SESSION_COOKIE_SECURE
from .ledger import audit
from .models import (
    AdjustmentIn, AlertAssignIn, AlertResolveIn, FloatIn, Invite, Login,
    OverrideIn, PasswordReset, RefundIn, TariffPlanIn, TokenPassword, TopupIn,
)
from .money import agent_accounts, decide_adjustment, fund_float
from .notifications import email_configured, send_email
from .payments import (
    PaystackClient, apply_charge, ensure_virtual_account, provider_name,
    reconcile, refund_payment, start_checkout,
)
from .security import hash_password, new_token, token_hash

router = APIRouter()


def db_session(request: Request):
    with request.app.state.pool.connection() as db:
        yield db


DB = Annotated[object, Depends(db_session)]


def page_params(page: int = Query(1, ge=1), page_size: int = Query(50, ge=1, le=200)):
    return page, page_size


def paged(db, query, params, page, page_size, count_query=None, count_params=None):
    total = db.execute(count_query or f"SELECT count(*) AS n FROM ({query}) t",
                       count_params if count_params is not None else params).fetchone()["n"]
    items = db.execute(
        query + " LIMIT %s OFFSET %s", (*params, page_size, (page - 1) * page_size)
    ).fetchall()
    return {"items": items, "total": total, "page": page, "page_size": page_size}


@router.get("/health")
def health():
    return {"ok": True, "service": "solarvend-api"}


@router.get("/api/v1/features")
def features():
    """Public integration status. Status and reason only, no secrets."""
    return {"features": feature_status()}


@router.get("/ready")
def ready(request: Request):
    try:
        with request.app.state.pool.connection() as db:
            db.execute("SELECT 1")
        return {"ok": True}
    except Exception as error:
        raise HTTPException(503, "Database unavailable") from error


# --- Auth -------------------------------------------------------------
@router.post("/api/v1/auth/login")
def login(body: Login, request: Request, response: Response, db: DB):
    user = authenticate(db, body.email, body.password)
    if user is None:
        raise HTTPException(401, "Incorrect email or password")
    token = create_session(db, user["id"])
    db.commit()
    response.set_cookie(COOKIE, token, max_age=7 * 86400, httponly=True,
                        samesite="strict", secure=SESSION_COOKIE_SECURE)
    return {"user": public_user(user)}


@router.get("/api/v1/auth/me")
def me(user=Depends(current_user)):
    return {"user": public_user(user)}


@router.post("/api/v1/auth/logout")
def logout(request: Request, response: Response, db: DB, user=Depends(current_user)):
    revoke_session(db, request.cookies.get(COOKIE))
    db.commit()
    response.delete_cookie(COOKIE)
    return {"ok": True}


@router.post("/api/v1/auth/password-reset")
def password_reset(body: PasswordReset, db: DB):
    if not email_configured():
        raise coming_soon("email_smtp")
    user = db.execute(
        "SELECT * FROM users WHERE lower(email)=lower(%s) AND is_active", (body.email,)
    ).fetchone()
    if user:
        token = new_token()
        db.execute(
            "INSERT INTO password_resets(user_id,token_hash,expires_at) VALUES (%s,%s,%s)",
            (user["id"], token_hash(token), datetime.now(timezone.utc) + timedelta(hours=1)),
        )
        db.commit()
        send_email(user["email"], "SolarVend password reset",
                   f"Reset your password: {APP_BASE_URL}/?reset_token={token}")
    return {"status": "sent_if_account_exists"}


@router.post("/api/v1/auth/password-reset/accept")
def password_reset_accept(body: TokenPassword, db: DB):
    row = db.execute(
        """SELECT * FROM password_resets WHERE token_hash=%s AND used_at IS NULL
             AND expires_at > now()""", (token_hash(body.token),),
    ).fetchone()
    if not row:
        raise HTTPException(400, "Reset link is invalid or expired")
    db.execute("UPDATE users SET password_hash=%s WHERE id=%s",
               (hash_password(body.password), row["user_id"]))
    db.execute("UPDATE password_resets SET used_at=now() WHERE id=%s", (row["id"],))
    db.execute("UPDATE sessions SET revoked_at=now() WHERE user_id=%s", (row["user_id"],))
    db.commit()
    return {"ok": True}


@router.post("/api/v1/auth/invites/accept")
def invite_accept(body: TokenPassword, db: DB):
    invite = db.execute(
        """SELECT * FROM invites WHERE token_hash=%s AND accepted_at IS NULL
             AND expires_at > now()""", (token_hash(body.token),),
    ).fetchone()
    if not invite:
        raise HTTPException(400, "Invite is invalid or expired")
    existing = db.execute(
        "SELECT id FROM users WHERE lower(email)=lower(%s)", (invite["email"],)
    ).fetchone()
    if existing:
        raise HTTPException(409, "Account already exists for this email")
    user = db.execute(
        """INSERT INTO users(email,name,password_hash,role,operator_id,site_id,
             customer_id,agent_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
        (invite["email"], body.name or invite["name"], hash_password(body.password),
         invite["role"], invite["operator_id"], invite["site_id"],
         invite["customer_id"], invite["agent_id"]),
    ).fetchone()
    db.execute("UPDATE invites SET accepted_at=now() WHERE id=%s", (invite["id"],))
    db.commit()
    return {"user": public_user(user)}


@router.post("/api/v1/users/invite")
def create_invite(body: Invite, db: DB,
                  user=allow("platform_admin", "operator_admin")):
    operator_id = scope_operator(user, body.operator_id)
    if body.role == "platform_admin" and user["role"] != "platform_admin":
        raise HTTPException(403, "Only platform admin can invite platform admin")
    token = new_token()
    expires = datetime.now(timezone.utc) + timedelta(days=7)
    db.execute(
        """INSERT INTO invites(email,name,role,operator_id,site_id,customer_id,agent_id,
             token_hash,expires_at,created_by) VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s)""",
        (body.email, body.name, body.role, operator_id, body.site_id,
         body.customer_id, body.agent_id, token_hash(token), expires, user["id"]),
    )
    audit(db, "user.invited", operator_id=operator_id, user_id=user["id"],
          entity="user", entity_id=body.email, detail={"role": body.role})
    db.commit()
    email_status = send_email(
        body.email, "Your SolarVend invite",
        f"Accept your invite: {APP_BASE_URL}/?invite_token={token}")["status"]
    return {"invite_token": token, "expires_at": expires, "email_status": email_status}


@router.get("/api/v1/users")
def list_users(db: DB, paging=Depends(page_params),
               user=allow("platform_admin", "operator_admin")):
    operator_id = scope_operator(user)
    return paged(
        db, """SELECT id,email,name,role,operator_id,site_id,customer_id,agent_id,
                      is_active,created_at FROM users
               WHERE (%s::bigint IS NULL OR operator_id=%s) ORDER BY id""",
        (operator_id, operator_id), *paging)


# --- Dashboard, meters, alerts ---------------------------------------
@router.get("/api/v1/dashboard")
def dashboard(db: DB, user=allow(*STAFF_ROLES)):
    operator_id = scope_operator(user)
    stats = db.execute(
        """SELECT count(*) AS meters_total,
             count(*) FILTER (WHERE last_seen >= now()-interval '5 minutes') AS meters_online
           FROM meters WHERE kind='customer' AND (%s::bigint IS NULL OR operator_id=%s)""",
        (operator_id, operator_id),
    ).fetchone()
    customers = db.execute(
        "SELECT count(*) AS n FROM customers WHERE (%s::bigint IS NULL OR operator_id=%s)",
        (operator_id, operator_id),
    ).fetchone()["n"]
    sales = db.execute(
        """SELECT coalesce(sum(amount_kobo),0) AS n FROM payments
           WHERE status='success' AND created_at::date=current_date
             AND (%s::bigint IS NULL OR operator_id=%s)""",
        (operator_id, operator_id),
    ).fetchone()["n"]
    alerts_open = db.execute(
        """SELECT count(*) AS n FROM alerts WHERE cleared_at IS NULL
             AND resolved_at IS NULL AND (%s::bigint IS NULL OR operator_id=%s)""",
        (operator_id, operator_id),
    ).fetchone()["n"]
    site = db.execute(
        """SELECT sr.pv_w, sr.battery_soc, sr.load_w, sr.inverter_status, sr.recorded_at
           FROM site_readings sr JOIN sites s ON s.id=sr.site_id
           WHERE (%s::bigint IS NULL OR s.operator_id=%s)
           ORDER BY sr.recorded_at DESC LIMIT 1""",
        (operator_id, operator_id),
    ).fetchone()
    recent = db.execute(
        """SELECT a.*, m.label FROM alerts a LEFT JOIN meters m ON m.id=a.meter_id
           WHERE (%s::bigint IS NULL OR a.operator_id=%s)
           ORDER BY a.opened_at DESC LIMIT 10""",
        (operator_id, operator_id),
    ).fetchall()
    return {**stats, "customers_total": customers, "sales_today_kobo": sales,
            "alerts_open": alerts_open, "site_health": site, "recent_alerts": recent}


METER_SELECT = """
  SELECT m.id,m.label,m.kind,m.status,m.operator_id,m.site_id,m.feeder_id,
         m.customer_id,c.name AS customer_name,m.balance,m.desired_on,m.last_seen,
         m.serial,m.confirmed_version=m.relay_version AS relay_confirmed,
         coalesce(m.last_seen >= now()-interval '5 minutes',false) AS online,
         r.voltage_mv,r.current_ma,r.wh
    FROM meters m LEFT JOIN customers c ON c.id=m.customer_id
    LEFT JOIN LATERAL (SELECT voltage_mv,current_ma,wh FROM readings
      WHERE meter_id=m.id ORDER BY recorded_at DESC LIMIT 1) r ON true
"""


@router.get("/api/v1/meters")
def meters(db: DB, paging=Depends(page_params), q: str = "",
           site_id: Optional[int] = None, user=Depends(current_user)):
    if user["role"] == "customer":
        return paged(db, METER_SELECT + " WHERE m.customer_id=%s ORDER BY m.id",
                     (user["customer_id"],), *paging)
    operator_id = scope_operator(user)
    return paged(
        db, METER_SELECT + """ WHERE (%s::bigint IS NULL OR m.operator_id=%s)
             AND (%s::bigint IS NULL OR m.site_id=%s)
             AND (%s='' OR m.id ILIKE '%%'||%s||'%%' OR m.label ILIKE '%%'||%s||'%%'
                  OR c.name ILIKE '%%'||%s||'%%') ORDER BY m.id""",
        (operator_id, operator_id, site_id, site_id, q, q, q, q), *paging)


def get_meter_scoped(db, user, meter_id):
    meter = db.execute("SELECT * FROM meters WHERE id=%s", (meter_id,)).fetchone()
    if meter is None:
        raise HTTPException(404, "Meter not found")
    if user["role"] == "customer" and meter["customer_id"] != user["customer_id"]:
        raise HTTPException(403, "Cross-tenant access denied")
    if user["role"] == "agent":
        check_operator_access(user, meter["operator_id"])
    elif user["role"] != "customer":
        check_operator_access(user, meter["operator_id"])
    return meter


@router.get("/api/v1/meters/{meter_id}/history")
def meter_history(meter_id: str, db: DB, paging=Depends(page_params),
                  from_: Optional[datetime] = Query(None, alias="from"),
                  to: Optional[datetime] = None, user=Depends(current_user)):
    get_meter_scoped(db, user, meter_id)
    return paged(
        db, """SELECT recorded_at,voltage_mv,current_ma,wh,power_w,tamper
               FROM readings WHERE meter_id=%s
                 AND (%s::timestamptz IS NULL OR recorded_at>=%s) AND (%s::timestamptz IS NULL OR recorded_at<=%s)
               ORDER BY recorded_at DESC""",
        (meter_id, from_, from_, to, to), *paging)


@router.post("/api/v1/meters/{meter_id}/override")
def meter_override(meter_id: str, body: OverrideIn, request: Request, db: DB,
                   user=allow("platform_admin", "operator_admin", "technician")):
    meter = get_meter_scoped(db, user, meter_id)
    until = datetime.now(timezone.utc) + timedelta(hours=body.hours)
    db.execute(
        """UPDATE meters SET override_on=%s, override_until=%s, desired_on=%s,
             relay_version=relay_version+%s WHERE id=%s""",
        (body.desired_on, until, body.desired_on,
         int(body.desired_on != meter["desired_on"]), meter_id),
    )
    audit(db, "meter.override", operator_id=meter["operator_id"], user_id=user["id"],
          entity="meter", entity_id=meter_id,
          detail={"desired_on": body.desired_on, "reason": body.reason,
                  "until": until.isoformat()})
    db.commit()
    request.app.state.relay.publish_after_commit(request.app.state.pool, meter_id)
    return {"ok": True, "desired_on": body.desired_on, "override_until": until}


@router.get("/api/v1/alerts")
def alerts(db: DB, paging=Depends(page_params), user=allow(*STAFF_ROLES)):
    operator_id = scope_operator(user)
    return paged(
        db, """SELECT a.*,m.label FROM alerts a LEFT JOIN meters m ON m.id=a.meter_id
               WHERE (%s::bigint IS NULL OR a.operator_id=%s)
               ORDER BY a.resolved_at IS NOT NULL, a.opened_at DESC""",
        (operator_id, operator_id), *paging)


def _alert_scoped(db, user, alert_id):
    alert = db.execute("SELECT * FROM alerts WHERE id=%s", (alert_id,)).fetchone()
    if alert is None:
        raise HTTPException(404, "Alert not found")
    check_operator_access(user, alert["operator_id"])
    return alert


@router.post("/api/v1/alerts/{alert_id}/assign")
def alert_assign(alert_id: int, body: AlertAssignIn, db: DB, user=allow(*STAFF_ROLES)):
    _alert_scoped(db, user, alert_id)
    db.execute("UPDATE alerts SET assigned_to=%s WHERE id=%s", (body.user_id, alert_id))
    db.commit()
    return {"ok": True}


@router.post("/api/v1/alerts/{alert_id}/resolve")
def alert_resolve(alert_id: int, body: AlertResolveIn, db: DB, user=allow(*STAFF_ROLES)):
    alert = _alert_scoped(db, user, alert_id)
    db.execute(
        "UPDATE alerts SET resolved_at=now(), resolution_note=%s WHERE id=%s",
        (body.note, alert_id),
    )
    audit(db, "alert.resolved", operator_id=alert["operator_id"], user_id=user["id"],
          entity="alert", entity_id=alert_id, detail={"note": body.note})
    db.commit()
    return {"ok": True}


# --- Tariffs, adjustments, reports ------------------------------------
@router.get("/api/v1/tariffs")
def tariffs(db: DB, user=Depends(current_user)):
    operator_id = scope_operator(user) if user["role"] != "customer" else user["operator_id"]
    return db.execute(
        """SELECT * FROM tariff_plans WHERE (%s::bigint IS NULL OR operator_id=%s)
           ORDER BY customer_class, effective_from DESC, version DESC""",
        (operator_id, operator_id),
    ).fetchall()


@router.post("/api/v1/tariffs")
def create_tariff(body: TariffPlanIn, db: DB,
                  user=allow("platform_admin", "operator_admin")):
    operator_id = scope_operator(user, body.operator_id)
    if operator_id is None:
        raise HTTPException(422, "operator_id is required")
    version = db.execute(
        """SELECT coalesce(max(version),0)+1 AS v FROM tariff_plans
           WHERE operator_id=%s AND customer_class=%s""",
        (operator_id, body.customer_class),
    ).fetchone()["v"]
    plan = db.execute(
        """INSERT INTO tariff_plans(operator_id,customer_class,version,standard_rate,
             lifeline_rate,lifeline_wh_per_day,peak_rate,peak_start_hour,peak_end_hour,
             daily_charge_kobo,grace_kobo,low_balance_kobo,friendly_start_hour,
             friendly_end_hour,effective_from,created_by)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,coalesce(%s,now()),%s)
           RETURNING *""",
        (operator_id, body.customer_class, version, body.standard_rate,
         body.lifeline_rate, body.lifeline_wh_per_day, body.peak_rate,
         body.peak_start_hour, body.peak_end_hour, body.daily_charge_kobo,
         body.grace_kobo, body.low_balance_kobo, body.friendly_start_hour,
         body.friendly_end_hour, body.effective_from, user["id"]),
    ).fetchone()
    audit(db, "tariff.created", operator_id=operator_id, user_id=user["id"],
          entity="tariff_plan", entity_id=plan["id"], detail={"version": version})
    db.commit()
    return plan


@router.get("/api/v1/adjustments")
def adjustments(db: DB, paging=Depends(page_params),
                user=allow("platform_admin", "operator_admin", "accountant")):
    operator_id = scope_operator(user)
    return paged(
        db, """SELECT a.*,c.name AS customer_name FROM adjustments a
               JOIN customers c ON c.id=a.customer_id
               WHERE (%s::bigint IS NULL OR a.operator_id=%s) ORDER BY a.created_at DESC""",
        (operator_id, operator_id), *paging)


@router.post("/api/v1/adjustments")
def create_adjustment(body: AdjustmentIn, db: DB,
                      user=allow("platform_admin", "operator_admin", "accountant")):
    customer = db.execute(
        "SELECT * FROM customers WHERE id=%s", (body.customer_id,)
    ).fetchone()
    if customer is None:
        raise HTTPException(404, "Customer not found")
    check_operator_access(user, customer["operator_id"])
    if body.amount_kobo == 0:
        raise HTTPException(422, "Amount must not be zero")
    row = db.execute(
        """INSERT INTO adjustments(operator_id,customer_id,amount_kobo,reason,reference,
             requested_by) VALUES (%s,%s,%s,%s,%s,%s)
           ON CONFLICT (reference) DO NOTHING RETURNING *""",
        (customer["operator_id"], body.customer_id, body.amount_kobo, body.reason,
         body.reference, user["id"]),
    ).fetchone()
    if row is None:
        raise HTTPException(409, "Adjustment reference already used")
    db.commit()
    return row


def _decide_adjustment(adjustment_id, approve, request, db, user):
    adjustment = db.execute(
        "SELECT * FROM adjustments WHERE id=%s", (adjustment_id,)
    ).fetchone()
    if adjustment is None:
        raise HTTPException(404, "Adjustment not found")
    check_operator_access(user, adjustment["operator_id"])
    meter_id = decide_adjustment(db, adjustment, approve, user["id"])
    db.commit()
    if meter_id:
        request.app.state.relay.publish_after_commit(request.app.state.pool, meter_id)
    return {"ok": True, "status": "approved" if approve else "rejected"}


@router.post("/api/v1/adjustments/{adjustment_id}/approve")
def approve_adjustment(adjustment_id: int, request: Request, db: DB,
                       user=allow("platform_admin", "operator_admin", "accountant")):
    return _decide_adjustment(adjustment_id, True, request, db, user)


@router.post("/api/v1/adjustments/{adjustment_id}/reject")
def reject_adjustment(adjustment_id: int, request: Request, db: DB,
                      user=allow("platform_admin", "operator_admin", "accountant")):
    return _decide_adjustment(adjustment_id, False, request, db, user)


@router.post("/api/v1/payments/{reference}/refund")
def refund(reference: str, body: RefundIn, request: Request, db: DB,
           user=allow("platform_admin", "operator_admin", "accountant")):
    payment = db.execute(
        "SELECT operator_id FROM payments WHERE reference=%s", (reference,)
    ).fetchone()
    if payment is None:
        raise HTTPException(404, "Payment not found")
    check_operator_access(user, payment["operator_id"])
    meter_id = refund_payment(db, reference, body.reason, user["id"])
    db.commit()
    request.app.state.relay.publish_after_commit(request.app.state.pool, meter_id)
    return {"ok": True, "status": "reversed"}


@router.post("/api/v1/reconciliation/run")
def run_reconciliation(db: DB, user=allow("platform_admin", "operator_admin", "accountant")):
    result = reconcile(db, scope_operator(user))
    db.commit()
    return result


@router.get("/api/v1/reports/summary")
def report_summary(db: DB, from_: Optional[datetime] = Query(None, alias="from"),
                   to: Optional[datetime] = None,
                   user=allow("platform_admin", "operator_admin", "accountant")):
    operator_id = scope_operator(user)
    sales = db.execute(
        """SELECT provider, channel, count(*) AS count, sum(amount_kobo) AS total_kobo
           FROM payments WHERE status='success'
             AND (%s::bigint IS NULL OR operator_id=%s)
             AND (%s::timestamptz IS NULL OR created_at>=%s) AND (%s::timestamptz IS NULL OR created_at<=%s)
           GROUP BY provider, channel ORDER BY provider, channel""",
        (operator_id, operator_id, from_, from_, to, to),
    ).fetchall()
    usage = db.execute(
        """SELECT coalesce(-sum(l.amount),0) AS usage_subunits, count(*) AS debits
           FROM ledger l JOIN meters m ON m.id=l.meter_id
           WHERE l.kind='usage' AND (%s::bigint IS NULL OR m.operator_id=%s)
             AND (%s::timestamptz IS NULL OR l.recorded_at>=%s) AND (%s::timestamptz IS NULL OR l.recorded_at<=%s)""",
        (operator_id, operator_id, from_, from_, to, to),
    ).fetchone()
    return {"sales": sales, "usage": usage}


@router.get("/api/v1/reports/export.csv")
def report_export(db: DB, user=allow("platform_admin", "operator_admin", "accountant")):
    operator_id = scope_operator(user)
    rows = db.execute(
        """SELECT p.reference,p.created_at,p.provider,p.channel,p.status,p.amount_kobo,
                  c.name AS customer_name,p.meter_id
           FROM payments p LEFT JOIN customers c ON c.id=p.customer_id
           WHERE (%s::bigint IS NULL OR p.operator_id=%s) ORDER BY p.created_at DESC LIMIT 10000""",
        (operator_id, operator_id),
    ).fetchall()
    output = io.StringIO()
    writer = csv.writer(output)
    writer.writerow(["reference", "created_at", "provider", "channel", "status",
                     "amount_kobo", "customer_name", "meter_id"])
    for row in rows:
        writer.writerow([row[key] for key in
                         ("reference", "created_at", "provider", "channel", "status",
                          "amount_kobo", "customer_name", "meter_id")])
    return PlainTextResponse(output.getvalue(), media_type="text/csv")


# --- Customer workspace ------------------------------------------------
def _customer_meter(db, user):
    meter = db.execute(
        """SELECT * FROM meters WHERE customer_id=%s AND kind='customer'
             AND status='active' ORDER BY id LIMIT 1""", (user["customer_id"],),
    ).fetchone()
    if meter is None:
        raise HTTPException(404, "No active meter for this customer")
    return meter


@router.get("/api/v1/me/workspace")
def customer_workspace(db: DB, user=allow("customer")):
    customer = db.execute(
        "SELECT * FROM customers WHERE id=%s", (user["customer_id"],)
    ).fetchone()
    meter_rows = db.execute(
        METER_SELECT + " WHERE m.customer_id=%s ORDER BY m.id", (user["customer_id"],)
    ).fetchall()
    virtual = db.execute(
        "SELECT account_number,bank_name,status,detail FROM virtual_accounts "
        "WHERE customer_id=%s", (user["customer_id"],),
    ).fetchone()
    balance = sum(row["balance"] for row in meter_rows)
    operator = db.execute(
        "SELECT is_demo FROM operators WHERE id=%s", (customer["operator_id"],)
    ).fetchone()
    return {"customer": customer, "meters": meter_rows, "balance": balance,
            "virtual_account": virtual, "payment_mode": provider_name(),
            "is_demo": bool(operator and operator["is_demo"]),
            "features": feature_status()}


@router.get("/api/v1/me/statement")
def customer_statement(db: DB, paging=Depends(page_params), user=allow("customer")):
    return paged(
        db, """SELECT l.reference,l.kind,l.amount,l.balance,l.recorded_at,l.meter_id
               FROM ledger l JOIN meters m ON m.id=l.meter_id
               WHERE m.customer_id=%s ORDER BY l.recorded_at DESC""",
        (user["customer_id"],), *paging)


@router.post("/api/v1/me/virtual-account")
def request_virtual_account(db: DB, user=allow("customer")):
    customer = db.execute(
        "SELECT * FROM customers WHERE id=%s", (user["customer_id"],)
    ).fetchone()
    existing = db.execute(
        "SELECT * FROM virtual_accounts WHERE customer_id=%s "
        "AND status='active' AND account_number IS NOT NULL",
        (user["customer_id"],),
    ).fetchone()
    if existing is None and not is_available("paystack_virtual_accounts"):
        raise coming_soon("paystack_virtual_accounts")
    virtual = ensure_virtual_account(db, customer)
    db.commit()
    return {"virtual_account": {key: virtual.get(key) for key in
                                ("account_number", "bank_name", "status", "detail")},
            "status": virtual["status"]}


@router.post("/api/v1/me/topup")
def customer_topup(body: TopupIn, request: Request, db: DB, user=allow("customer")):
    meter = _customer_meter(db, user)
    operator = db.execute(
        "SELECT is_demo FROM operators WHERE id=%s", (meter["operator_id"],)
    ).fetchone()
    is_demo = bool(operator and operator["is_demo"])
    if not PAYSTACK_SECRET:
        if not is_demo:
            raise coming_soon("paystack_checkout")
        db.execute(
            """INSERT INTO payments(reference,meter_id,amount_kobo,provider,operator_id,
                 customer_id,status,channel)
               VALUES (%s,%s,%s,'local',%s,%s,'success','demo')
               ON CONFLICT DO NOTHING""",
            (body.reference, meter["id"], body.kobo, meter["operator_id"],
             user["customer_id"]),
        )
        credited = credit(db, body.reference, meter["id"], body.kobo)
        db.commit()
        if credited:
            request.app.state.relay.publish_after_commit(
                request.app.state.pool, meter["id"])
        return {"credited": credited, "provider": "local"}
    email = body.email or user["email"]
    db.execute(
        """INSERT INTO payments(reference,meter_id,amount_kobo,provider,operator_id,
             customer_id,status,channel)
           VALUES (%s,%s,%s,'paystack',%s,%s,'pending','checkout')
           ON CONFLICT DO NOTHING""",
        (body.reference, meter["id"], body.kobo, meter["operator_id"],
         user["customer_id"]),
    )
    row = db.execute(
        "SELECT * FROM payments WHERE reference=%s", (body.reference,)
    ).fetchone()
    if (row["meter_id"], row["amount_kobo"]) != (meter["id"], body.kobo):
        raise HTTPException(409, "Payment reference already used")
    db.commit()
    checkout = start_checkout(body.reference, email, body.kobo,
                              metadata={"customer_id": user["customer_id"]})
    return {"checkout": checkout, "provider": "paystack"}


@router.post("/api/v1/me/topup/verify")
def verify_topup(body: TopupIn, request: Request, db: DB, user=allow("customer")):
    """Verify fallback when a webhook is delayed."""
    data = PaystackClient().verify(body.reference)
    if data.get("status") != "success":
        return {"credited": False, "status": data.get("status")}
    meter_id = apply_charge(db, data)
    db.commit()
    if meter_id:
        request.app.state.relay.publish_after_commit(request.app.state.pool, meter_id)
    return {"credited": meter_id is not None, "status": "success"}


# --- Agent workspace ----------------------------------------------------
@router.get("/api/v1/agent/workspace")
def agent_workspace(db: DB, user=allow("agent")):
    agent = db.execute("SELECT * FROM agents WHERE id=%s", (user["agent_id"],)).fetchone()
    if agent is None:
        raise HTTPException(404, "Agent profile not found")
    float_account, commission = agent_accounts(db, agent)
    db.commit()
    today = db.execute(
        """SELECT coalesce(sum(p.amount_kobo),0) AS sales_kobo, count(*) AS count
           FROM payments p JOIN ledger_entries e
             ON e.reference='purchase:'||p.reference AND e.kind='agent_topup'
           JOIN postings po ON po.entry_id=e.id AND po.account_id=%s
           WHERE p.provider='agent_cash' AND p.status='success'
             AND p.created_at::date=current_date""",
        (float_account["id"],),
    ).fetchone()
    commission_today = db.execute(
        """SELECT coalesce(sum(po.amount),0) AS total FROM postings po
           JOIN ledger_entries e ON e.id=po.entry_id
           WHERE po.account_id=%s AND e.kind='agent_commission'
             AND e.created_at::date=current_date""",
        (commission["id"],),
    ).fetchone()["total"]
    return {"agent": agent, "float_balance": float_account["balance"],
            "commission_balance": commission["balance"],
            "today": {**today, "commission_kobo": commission_today // 1000}}


@router.get("/api/v1/agent/customers")
def agent_customers(db: DB, paging=Depends(page_params), q: str = "",
                    user=allow("agent")):
    return paged(
        db, """SELECT c.id,c.name,c.phone,c.customer_class,m.id AS meter_id,m.balance
               FROM customers c LEFT JOIN meters m
                 ON m.customer_id=c.id AND m.kind='customer' AND m.status='active'
               WHERE c.operator_id=%s AND c.status='active'
                 AND (%s='' OR c.name ILIKE '%%'||%s||'%%' OR c.phone ILIKE '%%'||%s||'%%')
               ORDER BY c.name""",
        (user["operator_id"], q, q, q), *paging)


@router.post("/api/v1/agents/{agent_id}/float")
def fund_agent_float(agent_id: int, body: FloatIn, db: DB,
                     user=allow("platform_admin", "operator_admin", "accountant")):
    agent = db.execute("SELECT * FROM agents WHERE id=%s", (agent_id,)).fetchone()
    if agent is None:
        raise HTTPException(404, "Agent not found")
    check_operator_access(user, agent["operator_id"])
    posted = fund_float(db, agent, body.amount_kobo, body.reference, user["id"])
    db.commit()
    return {"funded": posted}


# --- Webhook -------------------------------------------------------------
@router.post("/api/webhooks/paystack")
async def paystack_webhook(request: Request):
    raw = await request.body()
    expected = hmac.new(PAYSTACK_SECRET.encode(), raw, hashlib.sha512).hexdigest()
    signature_valid = bool(PAYSTACK_SECRET) and hmac.compare_digest(
        request.headers.get("x-paystack-signature", "").encode(), expected.encode()
    )
    event_type, reference, data = "", "", {}
    try:
        event = json.loads(raw)
        event_type = event.get("event", "")
        data = event.get("data") or {}
        reference = data.get("reference", "") if isinstance(data, dict) else ""
    except ValueError:
        event = None

    def store_and_process():
        with request.app.state.pool.connection() as db:
            row = db.execute(
                """INSERT INTO webhook_events(provider,event_type,reference,raw_body,
                     signature_valid) VALUES ('paystack',%s,%s,%s,%s) RETURNING id""",
                (event_type, reference, raw.decode(errors="replace"), signature_valid),
            ).fetchone()
            db.commit()
            if not signature_valid:
                return None, "invalid_signature"
            if event is None or not isinstance(data, dict):
                db.execute(
                    "UPDATE webhook_events SET processed_at=now(), result='malformed' "
                    "WHERE id=%s", (row["id"],))
                db.commit()
                return None, "malformed"
            meter_id = None
            result = "ignored"
            if event_type == "charge.success":
                meter_id = apply_charge(db, data)
                result = "credited" if meter_id else "no_credit"
            db.execute(
                "UPDATE webhook_events SET processed_at=now(), result=%s WHERE id=%s",
                (result, row["id"]),
            )
            db.commit()
            return meter_id, result

    meter_id, result = await asyncio.to_thread(store_and_process)
    if result == "invalid_signature":
        raise HTTPException(401, "Invalid webhook signature")
    if result == "malformed":
        raise HTTPException(400, "Malformed webhook")
    if meter_id:
        request.app.state.relay.publish_after_commit(request.app.state.pool, meter_id)
    return {"ok": True}
