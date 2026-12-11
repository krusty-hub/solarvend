"""Billing engine. Money is integer subunits, thousandths of a kobo:
Wh times kobo-per-kWh is exact. Usage debits come from cumulative
register deltas across contiguous sequences. Every movement posts a
balanced double-entry entry and a legacy ledger history row.
"""
from datetime import datetime, timezone
from zoneinfo import ZoneInfo

from .ledger import audit, get_account, post_entry

GRID_TZ = ZoneInfo("Africa/Lagos")
SUBUNITS_PER_KOBO = 1000


def rate_at(db, recorded_at):
    """Legacy flat tariff lookup, fallback when no tariff plan exists."""
    local_hour = recorded_at.astimezone(GRID_TZ).hour
    row = db.execute(
        """SELECT rate FROM tariffs WHERE effective_at =
             (SELECT max(effective_at) FROM tariffs WHERE effective_at <= %s)
           AND start_hour <= %s ORDER BY start_hour DESC LIMIT 1""",
        (recorded_at, local_hour),
    ).fetchone()
    return row["rate"] if row else 5500


def tariff_plan(db, operator_id, customer_class, at):
    if operator_id is None:
        return None
    return db.execute(
        """SELECT * FROM tariff_plans WHERE operator_id=%s AND customer_class=%s
             AND effective_from <= %s ORDER BY effective_from DESC, version DESC LIMIT 1""",
        (operator_id, customer_class or "household", at),
    ).fetchone()


def in_window(hour, start, end):
    if start is None or end is None:
        return False
    if start <= end:
        return start <= hour < end
    return hour >= start or hour < end  # wraps midnight


def desired_state(balance, plan, now, current_on=True, override_on=None,
                  override_until=None):
    """Disconnect policy: override, grace credit, friendly hours."""
    if override_on is not None and override_until is not None and override_until > now:
        return bool(override_on)
    grace = (plan["grace_kobo"] * SUBUNITS_PER_KOBO) if plan else 0
    if balance > -grace and balance > 0:
        return True
    if balance > 0:
        return True
    if balance > -grace and grace > 0:
        return True
    if plan and current_on and in_window(
        now.astimezone(GRID_TZ).hour,
        plan.get("friendly_start_hour"), plan.get("friendly_end_hour"),
    ):
        return True  # defer disconnect during friendly hours
    return False


def _wallet(db, meter):
    return get_account(db, meter.get("operator_id"), "customer_wallet",
                       meter.get("customer_id") or 0, meter["id"])


def _operator_account(db, meter, kind):
    return get_account(db, meter.get("operator_id"), kind, 0, kind)


def update_balance(db, meter, balance, now=None):
    now = now or datetime.now(timezone.utc)
    plan = None
    if meter.get("customer_id"):
        customer = db.execute(
            "SELECT customer_class FROM customers WHERE id=%s", (meter["customer_id"],)
        ).fetchone()
        plan = tariff_plan(db, meter.get("operator_id"),
                           customer["customer_class"] if customer else None, now)
    desired = desired_state(
        balance, plan, now, current_on=bool(meter["desired_on"]),
        override_on=meter.get("override_on"), override_until=meter.get("override_until"),
    )
    db.execute(
        """UPDATE meters SET balance=%s, desired_on=%s,
           relay_version=relay_version+%s WHERE id=%s""",
        (balance, desired, int(desired != meter["desired_on"]), meter["id"]),
    )
    return desired


def credit(db, reference, meter_id, amount_kobo, kind="purchase",
           source_kind="payment_clearing", source_owner=0, created_by=None):
    """Credit a meter wallet exactly once per reference."""
    meter = db.execute("SELECT * FROM meters WHERE id=%s FOR UPDATE", (meter_id,)).fetchone()
    if meter is None:
        return False
    amount = amount_kobo * SUBUNITS_PER_KOBO
    wallet = _wallet(db, meter)
    source = get_account(db, meter.get("operator_id"), source_kind, source_owner)
    posted = post_entry(
        db, f"purchase:{reference}", kind,
        [(wallet["id"], amount), (source["id"], -amount)],
        operator_id=meter.get("operator_id"), created_by=created_by,
    )
    if not posted:
        return False
    balance = meter["balance"] + amount
    db.execute(
        """INSERT INTO ledger(reference,meter_id,kind,amount,balance)
           VALUES (%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
        (f"purchase:{reference}", meter_id,
         kind if kind in ("purchase", "agent_topup") else "purchase", amount, balance),
    )
    update_balance(db, meter, balance)
    return True


def price_delta(db, meter, delta_wh, recorded_at):
    """Price a Wh delta with lifeline block and peak window from plan data."""
    customer_class = "household"
    if meter.get("customer_id"):
        row = db.execute(
            "SELECT customer_class FROM customers WHERE id=%s", (meter["customer_id"],)
        ).fetchone()
        if row:
            customer_class = row["customer_class"]
    plan = tariff_plan(db, meter.get("operator_id"), customer_class, recorded_at)
    if plan is None:
        return delta_wh * rate_at(db, recorded_at)
    remaining = delta_wh
    total = 0
    lifeline_wh = plan.get("lifeline_wh_per_day") or 0
    if lifeline_wh and meter.get("customer_id"):
        day = recorded_at.astimezone(GRID_TZ).date()
        usage = db.execute(
            """INSERT INTO daily_usage(customer_id,day) VALUES (%s,%s)
               ON CONFLICT (customer_id,day) DO UPDATE SET day=EXCLUDED.day
               RETURNING lifeline_wh""",
            (meter["customer_id"], day),
        ).fetchone()
        available = max(0, lifeline_wh - usage["lifeline_wh"])
        lifeline_part = min(remaining, available)
        if lifeline_part:
            rate = plan.get("lifeline_rate") or plan["standard_rate"]
            total += lifeline_part * rate
            remaining -= lifeline_part
            db.execute(
                "UPDATE daily_usage SET lifeline_wh=lifeline_wh+%s "
                "WHERE customer_id=%s AND day=%s",
                (lifeline_part, meter["customer_id"], day),
            )
    if remaining:
        hour = recorded_at.astimezone(GRID_TZ).hour
        if plan.get("peak_rate") and in_window(
            hour, plan.get("peak_start_hour"), plan.get("peak_end_hour")
        ):
            total += remaining * plan["peak_rate"]
        else:
            total += remaining * plan["standard_rate"]
    return total


def process_pending(db, meter_id):
    meter = db.execute("SELECT * FROM meters WHERE id=%s FOR UPDATE", (meter_id,)).fetchone()
    if meter is None:
        return
    seq, wh, balance = meter["last_seq"], meter["last_wh"], meter["balance"]
    rows = db.execute(
        """SELECT seq,wh,recorded_at FROM readings
           WHERE meter_id=%s AND seq>%s ORDER BY seq LIMIT 10000""",
        (meter_id, seq),
    ).fetchall()
    for item in rows:
        if item["seq"] != seq + 1:
            break  # gap: held until filled or skipped by policy
        if item["wh"] < wh:
            # Counter reset or meter replacement: explicit event, new
            # baseline, no charge for the unknown interval.
            db.execute(
                """INSERT INTO device_events(meter_id,kind,detail)
                   VALUES (%s,'counter_reset',%s::jsonb)""",
                (meter_id, f'{{"from_wh": {wh}, "to_wh": {item["wh"]}, "seq": {item["seq"]}}}'),
            )
            seq, wh = item["seq"], item["wh"]
            continue
        if meter["kind"] == "customer" and item["wh"] > wh:
            amount = price_delta(db, meter, item["wh"] - wh, item["recorded_at"])
            balance -= amount
            wallet = _wallet(db, meter)
            revenue = _operator_account(db, meter, "operator_revenue")
            post_entry(
                db, f"usage:{meter_id}:{item['seq']}", "usage",
                [(wallet["id"], -amount), (revenue["id"], amount)],
                operator_id=meter.get("operator_id"),
            )
            db.execute(
                """INSERT INTO ledger(reference,meter_id,kind,amount,balance,recorded_at)
                   VALUES (%s,%s,'usage',%s,%s,%s) ON CONFLICT DO NOTHING""",
                (f"usage:{meter_id}:{item['seq']}", meter_id, -amount, balance,
                 item["recorded_at"]),
            )
        seq, wh = item["seq"], item["wh"]
    if meter["kind"] == "customer" and balance != meter["balance"]:
        update_balance(db, meter, balance)
    db.execute("UPDATE meters SET last_seq=%s,last_wh=%s WHERE id=%s", (seq, wh, meter_id))


def ingest(db, meter_id, reading):
    meter = db.execute("SELECT * FROM meters WHERE id=%s FOR UPDATE", (meter_id,)).fetchone()
    if meter is None:
        return
    db.execute(
        """INSERT INTO readings(meter_id,seq,recorded_at,wh,voltage_mv,current_ma,
             received_at,power_w,tamper,relay_on,schema_version)
           VALUES (%s,%s,%s,%s,%s,%s,coalesce(%s,now()),%s,%s,%s,%s)
           ON CONFLICT DO NOTHING""",
        (meter_id, reading.seq, reading.ts, reading.wh, reading.mv, reading.ma,
         getattr(reading, "received_at", None), getattr(reading, "power_w", None),
         bool(getattr(reading, "tamper", False)), getattr(reading, "relay_on", None),
         getattr(reading, "schema_version", 1) or 1),
    )
    db.execute(
        """UPDATE meters SET last_seen=greatest(last_seen,least(now(),%s)),
           confirmed_version=greatest(confirmed_version,%s) WHERE id=%s""",
        (reading.ts, min(reading.relay_version, meter["relay_version"]), meter_id),
    )
    process_pending(db, meter_id)


def skip_stale_gaps(db, older_than_seconds=3600, now=None):
    """Skip sequence gaps older than the bound, with audit, then bill
    the register difference. Fixes the permanent gap stall."""
    now = now or datetime.now(timezone.utc)
    rows = db.execute(
        """SELECT m.id, m.last_seq, min(r.seq) AS next_seq, min(r.received_at) AS oldest
           FROM meters m JOIN readings r ON r.meter_id=m.id AND r.seq>m.last_seq
           GROUP BY m.id, m.last_seq
           HAVING min(r.seq) > m.last_seq + 1
              AND min(r.received_at) < %s - make_interval(secs => %s)""",
        (now, older_than_seconds),
    ).fetchall()
    skipped = []
    for row in rows:
        db.execute(
            "UPDATE meters SET last_seq=%s WHERE id=%s", (row["next_seq"] - 1, row["id"])
        )
        db.execute(
            """INSERT INTO device_events(meter_id,kind,detail)
               VALUES (%s,'gap_skip',%s::jsonb)""",
            (row["id"], f'{{"from_seq": {row["last_seq"]}, "to_seq": {row["next_seq"]}}}'),
        )
        meter = db.execute("SELECT operator_id FROM meters WHERE id=%s", (row["id"],)).fetchone()
        audit(db, "telemetry.gap_skip", operator_id=meter["operator_id"],
              entity="meter", entity_id=row["id"],
              detail={"from_seq": row["last_seq"], "to_seq": row["next_seq"]})
        process_pending(db, row["id"])
        skipped.append(row["id"])
    return skipped


def apply_daily_charges(db, day=None):
    """Fixed daily service charge per customer with an active meter.
    Idempotent per customer per day."""
    day = day or datetime.now(GRID_TZ).date()
    rows = db.execute(
        """SELECT c.id AS customer_id, c.operator_id, c.customer_class, m.id AS meter_id
           FROM customers c JOIN meters m ON m.customer_id=c.id
           WHERE c.status='active' AND m.kind='customer' AND m.status='active'"""
    ).fetchall()
    applied = 0
    for row in rows:
        at = datetime(day.year, day.month, day.day, 12, tzinfo=GRID_TZ)
        plan = tariff_plan(db, row["operator_id"], row["customer_class"], at)
        if not plan or not plan["daily_charge_kobo"]:
            continue
        usage = db.execute(
            """INSERT INTO daily_usage(customer_id,day) VALUES (%s,%s)
               ON CONFLICT (customer_id,day) DO UPDATE SET day=EXCLUDED.day
               RETURNING daily_charge_applied""",
            (row["customer_id"], day),
        ).fetchone()
        if usage["daily_charge_applied"]:
            continue
        amount = plan["daily_charge_kobo"] * SUBUNITS_PER_KOBO
        meter = db.execute(
            "SELECT * FROM meters WHERE id=%s FOR UPDATE", (row["meter_id"],)
        ).fetchone()
        wallet = _wallet(db, meter)
        revenue = _operator_account(db, meter, "operator_revenue")
        posted = post_entry(
            db, f"daily:{row['customer_id']}:{day.isoformat()}", "daily_charge",
            [(wallet["id"], -amount), (revenue["id"], amount)],
            operator_id=row["operator_id"],
        )
        db.execute(
            "UPDATE daily_usage SET daily_charge_applied=true WHERE customer_id=%s AND day=%s",
            (row["customer_id"], day),
        )
        if posted:
            balance = meter["balance"] - amount
            db.execute(
                """INSERT INTO ledger(reference,meter_id,kind,amount,balance)
                   VALUES (%s,%s,'daily_charge',%s,%s) ON CONFLICT DO NOTHING""",
                (f"daily:{row['customer_id']}:{day.isoformat()}", row["meter_id"],
                 -amount, balance),
            )
            update_balance(db, meter, balance)
            applied += 1
    return applied
