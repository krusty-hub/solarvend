"""Registry CRUD, provisioning, CSV import, agent cash top-up."""
import csv
import io
import secrets
from typing import Annotated, Optional

from fastapi import APIRouter, Depends, File, HTTPException, Request, UploadFile

from .auth import STAFF_ROLES, allow, check_operator_access, scope_operator
from .ledger import audit
from .models import (
    AgentIn, AgentTopupIn, AssignIn, CustomerIn, FeederIn, MeterIn,
    MeterPatch, OperatorIn, SiteIn,
)
from .money import agent_cash_topup
from .routes import db_session, get_meter_scoped, page_params, paged
from .security import encrypt_secret, hash_password

router = APIRouter()
DB = Annotated[object, Depends(db_session)]
ADMIN = allow("platform_admin", "operator_admin")
STAFF = allow(*STAFF_ROLES)


@router.get("/api/v1/operators")
def operators(db: DB, paging=Depends(page_params), user=ADMIN):
    operator_id = scope_operator(user)
    return paged(db, """SELECT * FROM operators WHERE (%s::bigint IS NULL OR id=%s)
                        ORDER BY id""", (operator_id, operator_id), *paging)


@router.post("/api/v1/operators")
def create_operator(body: OperatorIn, db: DB, user=allow("platform_admin")):
    row = db.execute(
        """INSERT INTO operators(name,slug,is_demo) VALUES (%s,%s,%s)
           ON CONFLICT (slug) DO NOTHING RETURNING *""",
        (body.name, body.slug, body.is_demo),
    ).fetchone()
    if row is None:
        raise HTTPException(409, "Operator slug already used")
    audit(db, "operator.created", operator_id=row["id"], user_id=user["id"],
          entity="operator", entity_id=row["id"])
    db.commit()
    return row


@router.get("/api/v1/sites")
def sites(db: DB, paging=Depends(page_params), user=STAFF):
    operator_id = scope_operator(user)
    return paged(db, """SELECT * FROM sites WHERE (%s::bigint IS NULL OR operator_id=%s)
                        ORDER BY id""", (operator_id, operator_id), *paging)


@router.post("/api/v1/sites")
def create_site(body: SiteIn, db: DB, user=ADMIN):
    operator_id = scope_operator(user, body.operator_id)
    if operator_id is None:
        raise HTTPException(422, "operator_id is required")
    row = db.execute(
        """INSERT INTO sites(operator_id,name,timezone) VALUES (%s,%s,%s)
           ON CONFLICT (operator_id,name) DO NOTHING RETURNING *""",
        (operator_id, body.name, body.timezone),
    ).fetchone()
    if row is None:
        raise HTTPException(409, "Site name already used for this operator")
    audit(db, "site.created", operator_id=operator_id, user_id=user["id"],
          entity="site", entity_id=row["id"])
    db.commit()
    return row


@router.get("/api/v1/feeders")
def feeders(db: DB, paging=Depends(page_params), site_id: Optional[int] = None,
            user=STAFF):
    operator_id = scope_operator(user)
    return paged(db, """SELECT * FROM feeders WHERE (%s::bigint IS NULL OR operator_id=%s)
                          AND (%s::bigint IS NULL OR site_id=%s) ORDER BY id""",
                 (operator_id, operator_id, site_id, site_id), *paging)


@router.post("/api/v1/feeders")
def create_feeder(body: FeederIn, db: DB, user=ADMIN):
    site = db.execute("SELECT * FROM sites WHERE id=%s", (body.site_id,)).fetchone()
    if site is None:
        raise HTTPException(404, "Site not found")
    check_operator_access(user, site["operator_id"])
    row = db.execute(
        """INSERT INTO feeders(operator_id,site_id,name,feeder_meter_id)
           VALUES (%s,%s,%s,%s) ON CONFLICT (site_id,name) DO NOTHING RETURNING *""",
        (site["operator_id"], body.site_id, body.name, body.feeder_meter_id),
    ).fetchone()
    if row is None:
        raise HTTPException(409, "Feeder name already used on this site")
    db.commit()
    return row


@router.get("/api/v1/customers")
def customers(db: DB, paging=Depends(page_params), q: str = "", user=STAFF):
    operator_id = scope_operator(user)
    return paged(db, """SELECT * FROM customers WHERE (%s::bigint IS NULL OR operator_id=%s)
                          AND (%s='' OR name ILIKE '%%'||%s||'%%'
                               OR phone ILIKE '%%'||%s||'%%') ORDER BY id""",
                 (operator_id, operator_id, q, q, q), *paging)


@router.post("/api/v1/customers")
def create_customer(body: CustomerIn, db: DB, user=ADMIN):
    operator_id = scope_operator(user, body.operator_id)
    if operator_id is None:
        raise HTTPException(422, "operator_id is required")
    row = db.execute(
        """INSERT INTO customers(operator_id,site_id,name,phone,email,customer_class,status)
           VALUES (%s,%s,%s,%s,%s,%s,%s) RETURNING *""",
        (operator_id, body.site_id, body.name, body.phone, body.email,
         body.customer_class, body.status),
    ).fetchone()
    audit(db, "customer.created", operator_id=operator_id, user_id=user["id"],
          entity="customer", entity_id=row["id"])
    db.commit()
    return row


@router.patch("/api/v1/customers/{customer_id}")
def patch_customer(customer_id: int, body: CustomerIn, db: DB, user=ADMIN):
    row = db.execute("SELECT * FROM customers WHERE id=%s", (customer_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Customer not found")
    check_operator_access(user, row["operator_id"])
    updated = db.execute(
        """UPDATE customers SET site_id=%s,name=%s,phone=%s,email=%s,
             customer_class=%s,status=%s WHERE id=%s RETURNING *""",
        (body.site_id, body.name, body.phone, body.email, body.customer_class,
         body.status, customer_id),
    ).fetchone()
    db.commit()
    return updated


@router.get("/api/v1/agents")
def agents(db: DB, paging=Depends(page_params), user=STAFF):
    operator_id = scope_operator(user)
    return paged(db, """SELECT * FROM agents WHERE (%s::bigint IS NULL OR operator_id=%s)
                        ORDER BY id""", (operator_id, operator_id), *paging)


@router.post("/api/v1/agents")
def create_agent(body: AgentIn, db: DB, user=ADMIN):
    operator_id = scope_operator(user, body.operator_id)
    if operator_id is None:
        raise HTTPException(422, "operator_id is required")
    row = db.execute(
        """INSERT INTO agents(operator_id,site_id,name,phone,email,commission_bps)
           VALUES (%s,%s,%s,%s,%s,%s) RETURNING *""",
        (operator_id, body.site_id, body.name, body.phone, body.email,
         body.commission_bps),
    ).fetchone()
    audit(db, "agent.created", operator_id=operator_id, user_id=user["id"],
          entity="agent", entity_id=row["id"])
    db.commit()
    return row


@router.patch("/api/v1/agents/{agent_id}")
def patch_agent(agent_id: int, body: AgentIn, db: DB, user=ADMIN):
    row = db.execute("SELECT * FROM agents WHERE id=%s", (agent_id,)).fetchone()
    if row is None:
        raise HTTPException(404, "Agent not found")
    check_operator_access(user, row["operator_id"])
    updated = db.execute(
        """UPDATE agents SET site_id=%s,name=%s,phone=%s,email=%s,commission_bps=%s
           WHERE id=%s RETURNING *""",
        (body.site_id, body.name, body.phone, body.email, body.commission_bps, agent_id),
    ).fetchone()
    db.commit()
    return updated


@router.post("/api/v1/meters")
def create_meter(body: MeterIn, db: DB, user=ADMIN):
    site = feeder = customer = None
    operator_id = scope_operator(user)
    if body.site_id:
        site = db.execute("SELECT * FROM sites WHERE id=%s", (body.site_id,)).fetchone()
        if site is None:
            raise HTTPException(404, "Site not found")
        check_operator_access(user, site["operator_id"])
        operator_id = site["operator_id"]
    if body.feeder_id:
        feeder = db.execute(
            "SELECT * FROM feeders WHERE id=%s", (body.feeder_id,)
        ).fetchone()
        if feeder is None:
            raise HTTPException(404, "Feeder not found")
        check_operator_access(user, feeder["operator_id"])
        operator_id = feeder["operator_id"]
        body.site_id = body.site_id or feeder["site_id"]
    if body.customer_id:
        customer = db.execute(
            "SELECT * FROM customers WHERE id=%s", (body.customer_id,)
        ).fetchone()
        if customer is None:
            raise HTTPException(404, "Customer not found")
        check_operator_access(user, customer["operator_id"])
        operator_id = customer["operator_id"]
    if operator_id is None:
        raise HTTPException(422, "site_id, feeder_id, or customer_id is required")
    meter_id = body.id or f"M{secrets.token_hex(4).upper()}"
    row = db.execute(
        """INSERT INTO meters(id,label,feeder,kind,operator_id,site_id,feeder_id,
             customer_id,serial,sts_meter_id,sts_supply_group,desired_on)
           VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,false)
           ON CONFLICT (id) DO NOTHING RETURNING *""",
        (meter_id, body.label, feeder["feeder_meter_id"] if feeder else None,
         body.kind, operator_id, body.site_id, body.feeder_id, body.customer_id,
         body.serial, body.sts_meter_id, body.sts_supply_group),
    ).fetchone()
    if row is None:
        raise HTTPException(409, "Meter id already used")
    if body.customer_id:
        db.execute(
            """INSERT INTO meter_assignments(meter_id,customer_id,reason,created_by)
               VALUES (%s,%s,'initial assignment',%s)""",
            (meter_id, body.customer_id, user["id"]),
        )
    audit(db, "meter.created", operator_id=operator_id, user_id=user["id"],
          entity="meter", entity_id=meter_id)
    db.commit()
    return row


@router.patch("/api/v1/meters/{meter_id}")
def patch_meter(meter_id: str, body: MeterPatch, db: DB, user=ADMIN):
    meter = get_meter_scoped(db, user, meter_id)
    updated = db.execute(
        """UPDATE meters SET label=coalesce(%s,label), status=coalesce(%s,status),
             serial=coalesce(%s,serial) WHERE id=%s RETURNING *""",
        (body.label, body.status, body.serial, meter_id),
    ).fetchone()
    audit(db, "meter.updated", operator_id=meter["operator_id"], user_id=user["id"],
          entity="meter", entity_id=meter_id, detail=body.model_dump(exclude_none=True))
    db.commit()
    return updated


@router.post("/api/v1/meters/{meter_id}/assign")
def assign_meter(meter_id: str, body: AssignIn, db: DB, user=ADMIN):
    meter = get_meter_scoped(db, user, meter_id)
    if body.customer_id:
        customer = db.execute(
            "SELECT operator_id FROM customers WHERE id=%s", (body.customer_id,)
        ).fetchone()
        if customer is None:
            raise HTTPException(404, "Customer not found")
        if customer["operator_id"] != meter["operator_id"]:
            raise HTTPException(403, "Cross-tenant access denied")
    db.execute(
        """INSERT INTO meter_assignments(meter_id,customer_id,previous_customer_id,
             reason,created_by) VALUES (%s,%s,%s,%s,%s)""",
        (meter_id, body.customer_id, meter["customer_id"], body.reason, user["id"]),
    )
    db.execute("UPDATE meters SET customer_id=%s WHERE id=%s",
               (body.customer_id, meter_id))
    audit(db, "meter.assigned", operator_id=meter["operator_id"], user_id=user["id"],
          entity="meter", entity_id=meter_id,
          detail={"customer_id": body.customer_id, "reason": body.reason})
    db.commit()
    return {"ok": True, "customer_id": body.customer_id}


def _provision(db, meter, user):
    hmac_key = secrets.token_hex(32)
    mqtt_password = secrets.token_urlsafe(24)
    db.execute(
        "UPDATE device_credentials SET status='revoked', revoked_at=now() "
        "WHERE meter_id=%s AND status='active'", (meter["id"],),
    )
    db.execute(
        """INSERT INTO device_credentials(meter_id,hmac_key_encrypted,mqtt_username,
             mqtt_password_hash,rotated_at) VALUES (%s,%s,%s,%s,now())""",
        (meter["id"], encrypt_secret(hmac_key), f"meter-{meter['id']}",
         hash_password(mqtt_password)),
    )
    audit(db, "meter.credentials_issued", operator_id=meter["operator_id"],
          user_id=user["id"], entity="meter", entity_id=meter["id"])
    db.commit()
    # Shown once. Only the encrypted HMAC key and hashed MQTT password persist.
    return {"meter_id": meter["id"], "hmac_key": hmac_key,
            "mqtt_username": f"meter-{meter['id']}", "mqtt_password": mqtt_password,
            "shown_once": True}


@router.post("/api/v1/meters/{meter_id}/provision")
def provision_meter(meter_id: str, db: DB, user=ADMIN):
    return _provision(db, get_meter_scoped(db, user, meter_id), user)


@router.post("/api/v1/meters/{meter_id}/credentials/rotate")
def rotate_credentials(meter_id: str, db: DB, user=ADMIN):
    return _provision(db, get_meter_scoped(db, user, meter_id), user)


@router.post("/api/v1/meters/{meter_id}/credentials/revoke")
def revoke_credentials(meter_id: str, db: DB, user=ADMIN):
    meter = get_meter_scoped(db, user, meter_id)
    db.execute(
        "UPDATE device_credentials SET status='revoked', revoked_at=now() "
        "WHERE meter_id=%s AND status='active'", (meter_id,),
    )
    audit(db, "meter.credentials_revoked", operator_id=meter["operator_id"],
          user_id=user["id"], entity="meter", entity_id=meter_id)
    db.commit()
    return {"ok": True}


@router.post("/api/v1/agent/topup")
def agent_topup(body: AgentTopupIn, request: Request, db: DB,
                user=allow("agent")):
    agent = db.execute("SELECT * FROM agents WHERE id=%s", (user["agent_id"],)).fetchone()
    if agent is None or agent["status"] != "active":
        raise HTTPException(403, "Agent profile is not active")
    if body.meter_id:
        meter = db.execute(
            "SELECT * FROM meters WHERE id=%s", (body.meter_id,)
        ).fetchone()
    elif body.customer_id:
        meter = db.execute(
            """SELECT * FROM meters WHERE customer_id=%s AND kind='customer'
                 AND status='active' ORDER BY id LIMIT 1""", (body.customer_id,),
        ).fetchone()
    else:
        raise HTTPException(422, "customer_id or meter_id is required")
    if meter is None:
        raise HTTPException(404, "Meter not found")
    if meter["operator_id"] != agent["operator_id"]:
        raise HTTPException(403, "Cross-tenant access denied")
    credited = agent_cash_topup(db, agent, meter, body.amount_kobo,
                                body.reference, user["id"])
    balance = db.execute(
        "SELECT balance FROM meters WHERE id=%s", (meter["id"],)
    ).fetchone()["balance"]
    db.commit()
    if credited:
        request.app.state.relay.publish_after_commit(request.app.state.pool, meter["id"])
    return {"credited": credited, "balance": balance, "meter_id": meter["id"]}


async def _read_csv(file):
    raw = await file.read()
    try:
        text = raw.decode("utf-8-sig")
    except UnicodeDecodeError as error:
        raise HTTPException(422, "CSV must be UTF-8") from error
    return list(csv.DictReader(io.StringIO(text)))


@router.post("/api/v1/import/customers")
async def import_customers(db: DB, file: UploadFile = File(...), user=ADMIN):
    operator_id = scope_operator(user)
    if operator_id is None:
        raise HTTPException(422, "Platform admin must import as an operator user")
    imported, errors = 0, []
    for index, row in enumerate(await _read_csv(file), start=2):
        name = (row.get("name") or "").strip()
        customer_class = (row.get("customer_class") or "household").strip()
        if not name:
            errors.append({"row": index, "error": "name is required"})
            continue
        if customer_class not in ("household", "commercial", "productive"):
            errors.append({"row": index, "error": "invalid customer_class"})
            continue
        try:
            with db.transaction():
                db.execute(
                    """INSERT INTO customers(operator_id,site_id,name,phone,email,
                         customer_class) VALUES (%s,%s,%s,%s,%s,%s)""",
                    (operator_id, int(row["site_id"]) if row.get("site_id") else None,
                     name, (row.get("phone") or "").strip(),
                     (row.get("email") or "").strip(), customer_class),
                )
            imported += 1
        except Exception as error:
            errors.append({"row": index, "error": type(error).__name__})
    audit(db, "customers.imported", operator_id=operator_id, user_id=user["id"],
          detail={"imported": imported, "errors": len(errors)})
    db.commit()
    return {"imported": imported, "errors": errors}


@router.post("/api/v1/import/meters")
async def import_meters(db: DB, file: UploadFile = File(...), user=ADMIN):
    operator_id = scope_operator(user)
    if operator_id is None:
        raise HTTPException(422, "Platform admin must import as an operator user")
    imported, errors = 0, []
    for index, row in enumerate(await _read_csv(file), start=2):
        meter_id = (row.get("id") or "").strip()
        label = (row.get("label") or "").strip()
        if not meter_id or not label:
            errors.append({"row": index, "error": "id and label are required"})
            continue
        try:
            with db.transaction():
                inserted = db.execute(
                    """INSERT INTO meters(id,label,kind,operator_id,site_id,feeder_id,
                         customer_id,serial) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)
                       ON CONFLICT DO NOTHING RETURNING id""",
                    (meter_id, label, (row.get("kind") or "customer").strip(),
                     operator_id,
                     int(row["site_id"]) if row.get("site_id") else None,
                     int(row["feeder_id"]) if row.get("feeder_id") else None,
                     int(row["customer_id"]) if row.get("customer_id") else None,
                     (row.get("serial") or "").strip()),
                ).fetchone()
            if inserted:
                imported += 1
            else:
                errors.append({"row": index, "error": "meter id already used"})
        except Exception as error:
            errors.append({"row": index, "error": type(error).__name__})
    audit(db, "meters.imported", operator_id=operator_id, user_id=user["id"],
          detail={"imported": imported, "errors": len(errors)})
    db.commit()
    return {"imported": imported, "errors": errors}
