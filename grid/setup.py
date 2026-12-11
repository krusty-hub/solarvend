import json
import secrets
import shutil
import subprocess
from pathlib import Path

import psycopg

from .config import DATABASE_URL, LOCAL, MQTT_PORT, ROOT, config

SITES = (
    "Market Road", "Palm Court", "Water Works", "Station Row",
    "Hill Road", "Garden Lane", "Mill Quarter", "School Road",
    "River Lane", "North Wharf",
)


def migrate():
    """Apply Alembic migrations.

    A database created by the old schema-file setup already has the
    baseline tables but no alembic_version row. Stamp it at head
    instead of trying to recreate tables. Fresh databases upgrade
    normally. See README, Database migrations.
    """
    from alembic import command
    from alembic.config import Config

    cfg = Config("alembic.ini")
    with psycopg.connect(DATABASE_URL) as db:
        has_meters = db.execute("SELECT to_regclass('meters')").fetchone()[0]
        has_version = db.execute("SELECT to_regclass('alembic_version')").fetchone()[0]
    if has_meters and not has_version:
        command.stamp(cfg, "head")
    else:
        command.upgrade(cfg, "head")


def setup():
    if not shutil.which("mosquitto_passwd"):
        raise SystemExit("Install mosquitto_passwd before running setup.")
    LOCAL.mkdir(mode=0o700, exist_ok=True)
    config_path = LOCAL / "config.json"
    migrate()
    with psycopg.connect(DATABASE_URL) as db:
        data = config() if config_path.exists() else {
            "session_key": secrets.token_hex(32),
            "broker_key": secrets.token_hex(24),
            "users": {role: secrets.token_urlsafe(12) for role in
                      ("operator", "customer", "technician", "admin")},
            "meters": {},
        }
        for group, site in enumerate(SITES, 1):
            feeder = f"F{group:02}"
            meters = [(feeder, site, "feeder")]
            meters.extend((f"M{i:03}", f"{site} · {i % 10 or 10:02}", "customer")
                          for i in range((group - 1) * 10 + 1, group * 10 + 1))
            for meter, label, kind in meters:
                data["meters"].setdefault(meter, secrets.token_hex(32))
                balance = 25000000 if kind == "customer" else 0
                inserted = db.execute(
                    """INSERT INTO meters(id,label,feeder,kind,balance,desired_on)
                       VALUES (%s,%s,%s,%s,%s,true) ON CONFLICT DO NOTHING RETURNING id""",
                    (meter, label, feeder, kind, balance),
                ).fetchone()
                if inserted and balance:
                    db.execute("INSERT INTO ledger(reference,meter_id,kind,amount,balance) "
                               "VALUES (%s,%s,'opening',%s,%s)",
                               (f"opening:{meter}", meter, balance, balance))
        data["meters"].setdefault("W001", secrets.token_hex(32))
        db.execute("""INSERT INTO meters(id,label,feeder,kind,balance,desired_on)
                      VALUES ('W001','Wokwi ESP32','W001','customer',25000000,true)
                      ON CONFLICT DO NOTHING""")
    config_path.write_text(json.dumps(data, indent=2))
    config_path.chmod(0o600)
    passwd = LOCAL / "passwords"
    acl = ["user backend", f"topic read {ROOT}/+/telemetry",
           f"topic write {ROOT}/+/ack", f"topic write {ROOT}/+/cmd"]
    users = {"backend": data["broker_key"], **data["meters"]}
    passwd.write_text("".join(f"{user}:{key}\n" for user, key in users.items()))
    passwd.chmod(0o600)
    subprocess.run(["mosquitto_passwd", "-U", str(passwd)], check=True)
    for meter in data["meters"]:
        topic = f"{ROOT}/{meter}"
        acl.extend([f"user {meter}", f"topic write {topic}/telemetry",
                    f"topic read {topic}/ack", f"topic read {topic}/cmd"])
    (LOCAL / "acl").write_text("\n".join(acl) + "\n")
    (LOCAL / "mosquitto.conf").write_text(
        f"listener {MQTT_PORT} 127.0.0.1\nallow_anonymous false\n"
        f"password_file {passwd}\nacl_file {LOCAL / 'acl'}\n"
    )
    firmware = Path("wokwi/grid_meter")
    if firmware.exists():
        (firmware / "secrets.h").write_text(
            '#pragma once\n#define METER_KEY "' + data["meters"]["W001"] + '"\n'
        )
    print("Local sign-in passwords")
    for role, password in data["users"].items():
        print(f"  {role:<11} {password}")


if __name__ == "__main__":
    setup()
