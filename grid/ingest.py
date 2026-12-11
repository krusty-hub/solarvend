import json
import logging
import os
import signal
import threading
from datetime import datetime, timedelta, timezone

import paho.mqtt.client as mqtt
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from pydantic import ValidationError

from .billing import ingest
from .config import (
    DATABASE_URL, MAX_CLOCK_SKEW_SECONDS, MQTT_HOST, MQTT_PASSWORD,
    MQTT_PORT, MQTT_TLS, MQTT_USERNAME, config, valid,
)
from .models import Reading, SiteReading
from .relay import RelayPublisher
from .security import decrypt_secret

log = logging.getLogger(__name__)


def clamp_timestamp(device_ts, received_at, max_skew_seconds=MAX_CLOCK_SKEW_SECONDS):
    if abs(device_ts - received_at) <= timedelta(seconds=max_skew_seconds):
        return device_ts
    return received_at


def meter_key(pool, data, meter_id):
    try:
        with pool.connection() as db:
            row = db.execute(
                """SELECT hmac_key_encrypted FROM device_credentials
                   WHERE meter_id=%s AND status='active'""", (meter_id,),
            ).fetchone()
        if row:
            return decrypt_secret(row["hmac_key_encrypted"])
    except Exception:
        log.exception("Credential lookup failed for %s", meter_id)
    return (data.get("meters") or {}).get(meter_id)


def handle_telemetry(pool, data, publisher, meter_id, payload, received_at=None,
                     topic_prefix=None):
    key = meter_key(pool, data, meter_id)
    try:
        if not key or not isinstance(payload, dict) or not valid(key, payload):
            return False
        reading = Reading.model_validate(payload)
    except (ValueError, ValidationError):
        return False
    received_at = received_at or datetime.now(timezone.utc)
    reading = reading.model_copy(update={
        "ts": clamp_timestamp(reading.ts, received_at),
        "received_at": received_at,
    }) if "received_at" in Reading.model_fields else reading.model_copy(
        update={"ts": clamp_timestamp(reading.ts, received_at)})
    # Billing ingest reads received_at via getattr for gap policy.
    object.__setattr__(reading, "received_at", received_at)
    with pool.connection() as db:
        ingest(db, meter_id, reading)
        relay = db.execute(
            "SELECT desired_on, relay_version FROM meters WHERE id=%s", (meter_id,)
        ).fetchone()
    if relay:
        publisher.publish(meter_id, relay["desired_on"], relay["relay_version"])
    ack_topic = f"{topic_prefix}/ack" if topic_prefix else None
    if ack_topic and publisher.client is not None:
        publisher.client.publish(
            ack_topic, json.dumps({"seq": reading.seq}), qos=1)
    return True


def handle_site_telemetry(pool, data, site_id, payload, received_at=None):
    """Site gateway reading, signed with a feeder meter credential at
    the site or the demo site key."""
    keys = []
    if (data.get("site_keys") or {}).get(str(site_id)):
        keys.append(data["site_keys"][str(site_id)])
    try:
        with pool.connection() as db:
            rows = db.execute(
                """SELECT d.hmac_key_encrypted FROM meters m
                   JOIN device_credentials d ON d.meter_id=m.id AND d.status='active'
                   WHERE m.site_id=%s AND m.kind='feeder'""", (site_id,),
            ).fetchall()
        keys.extend(decrypt_secret(row["hmac_key_encrypted"]) for row in rows)
    except Exception:
        log.exception("Site credential lookup failed")
    if not isinstance(payload, dict) or not any(
        key and valid(key, payload) for key in keys
    ):
        return False
    try:
        reading = SiteReading.model_validate(payload)
    except ValidationError:
        return False
    received_at = received_at or datetime.now(timezone.utc)
    ts = clamp_timestamp(reading.ts, received_at)
    with pool.connection() as db:
        db.execute(
            """INSERT INTO site_readings(site_id,seq,recorded_at,received_at,pv_w,pv_wh,
                 battery_soc,battery_mv,inverter_status,load_w,diesel_seconds)
               VALUES (%s,%s,%s,%s,%s,%s,%s,%s,%s,%s,%s) ON CONFLICT DO NOTHING""",
            (site_id, reading.seq, ts, received_at, reading.pv_w, reading.pv_wh,
             reading.battery_soc, reading.battery_mv, reading.inverter_status,
             reading.load_w, reading.diesel_seconds),
        )
    return True


def parse_topic(topic):
    """Returns (kind, meter_id_or_site_id, prefix). Supports contract
    topics and the legacy demo topic."""
    parts = topic.split("/")
    # grid/{operator}/{site}/meter/{id}/telemetry
    if len(parts) == 6 and parts[3] == "meter" and parts[5] == "telemetry":
        return "meter", parts[4], "/".join(parts[:5])
    # grid/{operator}/{site}/site/telemetry
    if len(parts) == 5 and parts[3] == "site" and parts[4] == "telemetry":
        try:
            return "site", int(parts[2]), "/".join(parts[:4])
        except ValueError:
            return None, None, None
    # legacy grid/{grid}/meter/{id}/telemetry
    if len(parts) == 5 and parts[2] == "meter" and parts[4] == "telemetry":
        return "meter", parts[3], "/".join(parts[:4])
    return None, None, None


def start_mqtt(pool, data, subscribe=True):
    client_id = os.environ.get("MQTT_CLIENT_ID", "grid-backend")
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id)
    client.username_pw_set(MQTT_USERNAME, MQTT_PASSWORD or data.get("broker_key", ""))
    if MQTT_TLS:
        client.tls_set()
    publisher = RelayPublisher(client, data.get("meters") or {}, pool=pool)

    def connected(client, userdata, flags, reason_code, properties):
        if subscribe and not reason_code.is_failure:
            client.subscribe([("grid/+/+/meter/+/telemetry", 1),
                              ("grid/+/+/site/telemetry", 1),
                              ("grid/+/meter/+/telemetry", 1)])

    def received(client, userdata, message):
        kind, identifier, prefix = parse_topic(message.topic)
        try:
            payload = json.loads(message.payload)
        except ValueError:
            return
        try:
            if kind == "meter":
                handle_telemetry(pool, data, publisher, identifier, payload,
                                 topic_prefix=prefix)
            elif kind == "site":
                handle_site_telemetry(pool, data, identifier, payload)
        except Exception:
            log.exception("Telemetry transaction failed for %s", message.topic)

    client.on_connect = connected
    client.on_message = received
    client.connect_async(MQTT_HOST, MQTT_PORT)
    client.loop_start()
    return client, publisher


def main():
    logging.basicConfig(level=logging.INFO)
    data = config()
    pool = ConnectionPool(DATABASE_URL, kwargs={"row_factory": dict_row})
    pool.open(wait=True)
    client, _publisher = start_mqtt(pool, data, subscribe=True)
    stopped = threading.Event()
    signal.signal(signal.SIGTERM, lambda *_: stopped.set())
    signal.signal(signal.SIGINT, lambda *_: stopped.set())
    log.info("Ingest service running")
    stopped.wait()
    client.disconnect()
    client.loop_stop()
    pool.close()


if __name__ == "__main__":
    main()
