"""Alert rules on realistic intervals: meter offline, feeder fault,
feeder loss, low balance, low battery, tamper passthrough."""
from collections import defaultdict

OFFLINE_MINUTES = 10
WINDOW_MINUTES = 30


def classify(feeder, children):
    if not children:
        return []
    quiet = [meter for meter in children if meter["offline"]]
    if len(quiet) == len(children) or sum(
        meter["low_voltage"] for meter in children
    ) >= len(children) * .8:
        return [(feeder["id"], "feeder_fault",
                 "Feeder-wide loss of telemetry or low voltage")]
    events = [(meter["id"], "meter_offline",
               "Telemetry missing while other meters on the feeder are active")
              for meter in quiet]
    if not quiet and not feeder["offline"] and all(
        meter["covered"] for meter in [feeder, *children]
    ):
        delivered = feeder["energy"]
        missing = delivered - sum(meter["energy"] for meter in children)
        if delivered >= 30 and missing > max(12, delivered * .15):
            events.append((feeder["id"], "suspected_theft",
                           f"{missing / delivered:.0%} of feeder energy is unaccounted for"))
    return events


def _open_alert(db, meter_id, kind, detail, operator_id=None, site_id=None,
                customer_id=None, severity="warning"):
    # Branch in Python instead of "%s IS NOT NULL" in SQL: PostgreSQL
    # cannot infer the type of a parameter used only in an IS NOT NULL
    # check, which made every worker scan fail with IndeterminateDatatype
    # as soon as any alert condition triggered.
    if meter_id is not None:
        existing = db.execute(
            """SELECT id FROM alerts WHERE kind=%s AND cleared_at IS NULL
                 AND resolved_at IS NULL AND meter_id=%s""",
            (kind, meter_id),
        ).fetchone()
    else:
        existing = db.execute(
            """SELECT id FROM alerts WHERE kind=%s AND cleared_at IS NULL
                 AND resolved_at IS NULL AND meter_id IS NULL AND site_id=%s""",
            (kind, site_id),
        ).fetchone()
    if existing:
        return False
    db.execute(
        """INSERT INTO alerts(meter_id,kind,detail,operator_id,site_id,customer_id,severity)
           VALUES (%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
        (meter_id, kind, detail, operator_id, site_id, customer_id, severity),
    )
    return True


def scan(db):
    active = set()
    rows = db.execute(
        """WITH windows AS (
             SELECT meter_id, max(wh)-min(wh) AS energy,
               max(recorded_at)-min(recorded_at) >= interval '25 minutes' AS covered,
               count(*) FILTER (WHERE voltage_mv < 190000) >= 3 AS low_voltage,
               bool_or(tamper) AS tamper
             FROM readings
             WHERE recorded_at BETWEEN now()-interval '30 minutes' AND now()
             GROUP BY meter_id)
           SELECT m.id, m.feeder, m.feeder_id, m.kind, m.operator_id, m.site_id,
                  m.customer_id, m.balance,
                  coalesce(m.last_seen < now()-interval '10 minutes', false) AS offline,
                  w.energy, coalesce(w.covered,false) AS covered,
                  coalesce(w.low_voltage,false) AS low_voltage,
                  coalesce(w.tamper,false) AS tamper
             FROM meters m LEFT JOIN windows w ON m.id=w.meter_id
            WHERE m.last_seen IS NOT NULL AND m.status='active'"""
    ).fetchall()
    by_id = {row["id"]: row for row in rows}
    grouped = defaultdict(list)
    for row in rows:
        if row["kind"] == "customer" and row["feeder"]:
            grouped[row["feeder"]].append(row)
    for feeder_id, children in grouped.items():
        feeder = by_id.get(feeder_id)
        if feeder is None:
            continue
        for meter_id, kind, detail in classify(feeder, children):
            target = by_id[meter_id]
            active.add((meter_id, kind))
            _open_alert(db, meter_id, kind, detail, target["operator_id"],
                        target["site_id"], target["customer_id"],
                        "critical" if kind == "feeder_fault" else "warning")
    for row in rows:
        if row["tamper"]:
            active.add((row["id"], "tamper"))
            _open_alert(db, row["id"], "tamper", "Meter reported a tamper flag",
                        row["operator_id"], row["site_id"], row["customer_id"],
                        "critical")
        if row["kind"] == "customer":
            plan = db.execute(
                """SELECT low_balance_kobo FROM tariff_plans
                   WHERE operator_id=%s AND effective_from<=now()
                   ORDER BY effective_from DESC LIMIT 1""", (row["operator_id"],),
            ).fetchone()
            threshold = (plan["low_balance_kobo"] * 1000) if plan else 50_000_000
            if row["balance"] < threshold:
                active.add((row["id"], "low_balance"))
                _open_alert(db, row["id"], "low_balance",
                            "Customer balance is below the low balance threshold",
                            row["operator_id"], row["site_id"], row["customer_id"])
    sites = db.execute(
        """SELECT DISTINCT ON (sr.site_id) sr.site_id, sr.battery_soc, s.operator_id
           FROM site_readings sr JOIN sites s ON s.id=sr.site_id
           ORDER BY sr.site_id, sr.recorded_at DESC"""
    ).fetchall()
    for site in sites:
        if site["battery_soc"] is not None and site["battery_soc"] < 20:
            active.add((None, "low_battery", site["site_id"]))
            _open_alert(db, None, "low_battery",
                        f"Battery state of charge is {site['battery_soc']} percent",
                        site["operator_id"], site["site_id"], severity="critical")
    for alert in db.execute(
        "SELECT id,meter_id,kind,site_id FROM alerts WHERE cleared_at IS NULL"
    ).fetchall():
        key = (alert["meter_id"], alert["kind"]) if alert["meter_id"] else (
            None, alert["kind"], alert["site_id"])
        if key not in active and alert["kind"] in (
            "meter_offline", "feeder_fault", "suspected_theft", "tamper",
            "low_balance", "low_battery",
        ):
            db.execute("UPDATE alerts SET cleared_at=now() WHERE id=%s", (alert["id"],))
    return active
