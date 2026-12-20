"""Database setup.

  python -m grid.setup           migrate only, print next steps
  python -m grid.setup --demo    migrate plus seed the flagged demo
                                 tenant (fleet, customers, demo users,
                                 simulator keys, broker files)

Production onboarding never uses the demo seed. Bootstrap a platform
admin with grid.bootstrap, then onboard operators in the UI or API.
"""
import argparse
import base64
import hashlib
import hmac
import json
import os
import secrets
import shutil
import subprocess
import time

import psycopg
from psycopg.errors import DeadlockDetected, SerializationFailure
from psycopg.rows import dict_row

from .config import DATABASE_URL, ENV, LOCAL, MQTT_PORT, ROOT, config
from .ledger import get_account, post_entry
from .security import encrypt_secret, hash_password, verify_password

DEMO_SEED = os.environ.get("SOLARVEND_DEMO_SEED", "")


def demo_key(label, nbytes=32):
    """Demo key material. Random by default; deterministic when
    SOLARVEND_DEMO_SEED is set, so hosted demos on ephemeral disks
    regenerate the same keys the database already holds."""
    if not DEMO_SEED:
        return secrets.token_hex(nbytes)
    digest = hmac.new(DEMO_SEED.encode(), label.encode(), hashlib.sha256)
    return digest.hexdigest()[: nbytes * 2]


def demo_password(email):
    # SOLARVEND_DEMO_PASSWORD pins one shared password for every demo
    # account (hosted demo convenience). Unset keeps the per-account
    # derived or random passwords below.
    override = os.environ.get("SOLARVEND_DEMO_PASSWORD", "")
    if override:
        return override
    if not DEMO_SEED:
        return secrets.token_urlsafe(12)
    digest = hmac.new(
        DEMO_SEED.encode(), f"password:{email}".encode(), hashlib.sha256
    ).digest()
    return base64.urlsafe_b64encode(digest).decode()[:24]


SITES = (
    "Market Road", "Palm Court", "Water Works", "Station Row",
    "Hill Road", "Garden Lane", "Mill Quarter", "School Road",
    "River Lane", "North Wharf",
)


def migrate():
    from alembic import command
    from alembic.config import Config

    cfg = Config("alembic.ini")
    with psycopg.connect(DATABASE_URL) as db:
        has_meters = db.execute("SELECT to_regclass('meters')").fetchone()[0]
        has_version = db.execute("SELECT to_regclass('alembic_version')").fetchone()[0]
    if has_meters and not has_version:
        command.stamp(cfg, "0001_baseline")
        command.upgrade(cfg, "head")
    else:
        command.upgrade(cfg, "head")


SEED_LOCK_KEY = 727_001


def _seed_tenant(db, config_path):
    """Seed the demo tenant inside the caller's transaction."""
    demo_passwords = {}
    if True:
        data = config() if config_path.exists() and config().get("meters") else {
            "broker_key": demo_key("broker", 24), "meters": {}, "site_keys": {},
        }
        operator = db.execute(
            """INSERT INTO operators(name,slug,is_demo) VALUES ('Demo Operator','demo',true)
               ON CONFLICT (slug) DO UPDATE SET is_demo=true RETURNING *"""
        ).fetchone()
        site = db.execute(
            """INSERT INTO sites(operator_id,name) VALUES (%s,'Demo Site')
               ON CONFLICT (operator_id,name) DO UPDATE SET name=EXCLUDED.name
               RETURNING *""", (operator["id"],),
        ).fetchone()
        data["operator_id"], data["site_id"] = operator["id"], site["id"]
        data.setdefault("site_keys", {})[str(site["id"])] = demo_key(f"site:{site['id']}")
        # Tariff plan for demo household customers.
        db.execute(
            """INSERT INTO tariff_plans(operator_id,customer_class,version,standard_rate,
                 lifeline_rate,lifeline_wh_per_day,peak_rate,peak_start_hour,peak_end_hour,
                 daily_charge_kobo,grace_kobo,low_balance_kobo,friendly_start_hour,
                 friendly_end_hour)
               VALUES (%s,'household',1,5500,3000,200,8500,17,22,2000,20000,50000,22,6)
               ON CONFLICT DO NOTHING""", (operator["id"],),
        )
        first_customer = None
        for group, site_name in enumerate(SITES, 1):
            feeder_id = f"F{group:02}"
            feeder = db.execute(
                """INSERT INTO feeders(operator_id,site_id,name,feeder_meter_id)
                   VALUES (%s,%s,%s,%s) ON CONFLICT (site_id,name)
                   DO UPDATE SET feeder_meter_id=EXCLUDED.feeder_meter_id RETURNING *""",
                (operator["id"], site["id"], site_name, feeder_id),
            ).fetchone()
            meters = [(feeder_id, site_name, "feeder", None)]
            for i in range((group - 1) * 10 + 1, group * 10 + 1):
                customer = db.execute(
                    """INSERT INTO customers(operator_id,site_id,name,phone,email)
                       VALUES (%s,%s,%s,%s,%s) RETURNING *""",
                    (operator["id"], site["id"], f"Demo Customer {i:03}",
                     f"0803000{i:04}", f"customer{i:03}@demo.solarvend.local"),
                ).fetchone() if not db.execute(
                    "SELECT 1 FROM meters WHERE id=%s", (f"M{i:03}",)
                ).fetchone() else None
                if customer and first_customer is None:
                    first_customer = customer
                meters.append((f"M{i:03}", f"{site_name} {i % 10 or 10:02}",
                               "customer", customer["id"] if customer else None))
            for meter_id, label, kind, customer_id in meters:
                data["meters"].setdefault(meter_id, demo_key(f"meter:{meter_id}"))
                # On redeploys every meter already exists. Skipping the
                # inserts (and the per-meter password hashing below)
                # keeps the seed transaction short and write-free, so
                # it cannot deadlock against the previous instance's
                # live telemetry ingest.
                if db.execute(
                    "SELECT 1 FROM meters WHERE id=%s", (meter_id,)
                ).fetchone():
                    continue
                balance = 25_000_000 if kind == "customer" else 0
                inserted = db.execute(
                    """INSERT INTO meters(id,label,feeder,kind,balance,desired_on,
                         operator_id,site_id,feeder_id,customer_id)
                       VALUES (%s,%s,%s,%s,%s,true,%s,%s,%s,%s)
                       ON CONFLICT DO NOTHING RETURNING id""",
                    (meter_id, label, feeder_id, kind, balance, operator["id"],
                     site["id"], feeder["id"], customer_id),
                ).fetchone()
                if inserted and balance and customer_id:
                    wallet = get_account(db, operator["id"], "customer_wallet", customer_id)
                    clearing = get_account(db, operator["id"], "payment_clearing", 0)
                    post_entry(db, f"opening:{meter_id}", "opening",
                               [(wallet["id"], balance), (clearing["id"], -balance)],
                               operator_id=operator["id"])
                    db.execute(
                        "INSERT INTO ledger(reference,meter_id,kind,amount,balance) "
                        "VALUES (%s,%s,'opening',%s,%s)",
                        (f"opening:{meter_id}", meter_id, balance, balance),
                    )
                db.execute(
                    """INSERT INTO device_credentials(meter_id,hmac_key_encrypted,
                         mqtt_username,mqtt_password_hash)
                       VALUES (%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
                    (meter_id, encrypt_secret(data["meters"][meter_id]),
                     f"meter-{meter_id}", hash_password(data["meters"][meter_id])),
                )
        agent = db.execute(
            """INSERT INTO agents(operator_id,site_id,name,phone,email,commission_bps)
               VALUES (%s,%s,'Demo Agent','08030000001','agent@demo.solarvend.local',200)
               RETURNING *""", (operator["id"], site["id"]),
        ).fetchone() if not db.execute(
            "SELECT 1 FROM agents WHERE email='agent@demo.solarvend.local'"
        ).fetchone() else db.execute(
            "SELECT * FROM agents WHERE email='agent@demo.solarvend.local'"
        ).fetchone()
        if first_customer is None:
            first_customer = db.execute(
                "SELECT * FROM customers WHERE operator_id=%s ORDER BY id LIMIT 1",
                (operator["id"],),
            ).fetchone()
        for email, name, role, customer_id, agent_id in (
            ("admin@demo.solarvend.local", "Demo Operator Admin", "operator_admin", None, None),
            ("customer@demo.solarvend.local", "Demo Customer", "customer",
             first_customer["id"] if first_customer else None, None),
            ("agent@demo.solarvend.local", "Demo Agent", "agent", None, agent["id"]),
        ):
            existing = db.execute(
                "SELECT password_hash FROM users WHERE email=%s", (email,)
            ).fetchone()
            if existing:
                # Keep demo logins in sync with the configured demo
                # password so a password change takes effect on the
                # next seed run instead of only on a fresh database.
                password = demo_password(email)
                demo_passwords[email] = password
                if not verify_password(existing["password_hash"], password):
                    db.execute(
                        "UPDATE users SET password_hash=%s WHERE email=%s",
                        (hash_password(password), email),
                    )
                continue
            password = demo_password(email)
            demo_passwords[email] = password
            db.execute(
                """INSERT INTO users(email,name,password_hash,role,operator_id,site_id,
                     customer_id,agent_id) VALUES (%s,%s,%s,%s,%s,%s,%s,%s)""",
                (email, name, hash_password(password), role, operator["id"],
                 site["id"], customer_id, agent_id),
            )
    return data, demo_passwords


def seed_demo():
    if ENV == "production":
        raise SystemExit("Refusing to seed demo data in production")
    if not shutil.which("mosquitto_passwd"):
        raise SystemExit("Install mosquitto_passwd before running demo setup.")
    LOCAL.mkdir(mode=0o700, exist_ok=True)
    config_path = LOCAL / "config.json"
    # Serialize setup across overlapping deploys with a session
    # advisory lock, and retry the seed transaction if it deadlocks
    # against live telemetry ingest from the previous instance.
    with psycopg.connect(DATABASE_URL) as lock_db:
        lock_db.execute("SELECT pg_advisory_lock(%s)", (SEED_LOCK_KEY,))
        try:
            migrate()
            for attempt in range(1, 7):
                try:
                    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as db:
                        data, demo_passwords = _seed_tenant(db, config_path)
                    break
                except (DeadlockDetected, SerializationFailure):
                    if attempt == 6:
                        raise
                    print(f"Seed hit a database conflict, retrying ({attempt}/5).")
                    time.sleep(min(attempt * 2, 10) + secrets.randbelow(3))
        finally:
            lock_db.execute("SELECT pg_advisory_unlock(%s)", (SEED_LOCK_KEY,))
    config_path.write_text(json.dumps(data, indent=2))
    config_path.chmod(0o600)
    passwd = LOCAL / "passwords"
    acl = ["user backend",
           "topic read grid/+/+/meter/+/telemetry",
           "topic read grid/+/+/site/telemetry",
           "topic write grid/+/+/meter/+/ack",
           "topic write grid/+/+/meter/+/cmd",
           f"topic read {ROOT}/+/telemetry",
           f"topic write {ROOT}/+/ack", f"topic write {ROOT}/+/cmd"]
    users = {"backend": data["broker_key"], **data["meters"]}
    passwd.write_text("".join(f"{user}:{key}\n" for user, key in users.items()))
    passwd.chmod(0o600)
    subprocess.run(["mosquitto_passwd", "-U", str(passwd)], check=True)
    with psycopg.connect(DATABASE_URL) as db:
        feeder_ids = {
            row[0]
            for row in db.execute(
                "SELECT feeder_meter_id FROM feeders WHERE operator_id=%s",
                (data["operator_id"],),
            ).fetchall()
        }
    for meter_id in data["meters"]:
        acl.extend([
            f"user {meter_id}",
            f"topic write grid/+/+/meter/{meter_id}/telemetry",
            f"topic write {ROOT}/{meter_id}/telemetry",
            f"topic read grid/+/+/meter/{meter_id}/ack",
            f"topic read grid/+/+/meter/{meter_id}/cmd",
            f"topic read {ROOT}/{meter_id}/ack",
            f"topic read {ROOT}/{meter_id}/cmd",
        ])
        if meter_id in feeder_ids:
            # Site gateways publish PV, battery, and inverter health
            # signed with a feeder credential. Ingest verifies the
            # HMAC against feeder credentials for that site, the ACL
            # only needs to let feeder meters reach the topic.
            acl.append("topic write grid/+/+/site/telemetry")
    (LOCAL / "acl").write_text("\n".join(acl) + "\n")
    (LOCAL / "mosquitto.conf").write_text(
        f"listener {MQTT_PORT} 127.0.0.1\nallow_anonymous false\n"
        f"password_file {passwd}\nacl_file {LOCAL / 'acl'}\n"
    )
    print("Demo tenant seeded (flagged is_demo, local only).")
    for email, password in demo_passwords.items():
        print(f"  {email}  {password}")
    if not demo_passwords:
        print("  Demo users already existed, passwords unchanged.")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--demo", action="store_true",
                        help="seed flagged demo tenant and simulator fleet")
    args = parser.parse_args()
    if args.demo:
        seed_demo()
    else:
        migrate()
        print("Migrations applied. Next: python -m grid.bootstrap --email you@example.com")
        print("Demo data: python -m grid.setup --demo (never in production)")


if __name__ == "__main__":
    main()
