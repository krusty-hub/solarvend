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
from .config import DATABASE_URL, MAX_CLOCK_SKEW_SECONDS, MQTT_HOST, MQTT_PORT, ROOT, config, valid
from .models import Reading
from .relay import RelayPublisher

log = logging.getLogger(__name__)


def clamp_timestamp(device_ts, received_at, max_skew_seconds=MAX_CLOCK_SKEW_SECONDS):
    """Bound device clock skew for pricing.

    A reading whose device timestamp is within the bound of server
    receive time keeps its own timestamp, so short offline buffering
    still prices at the tariff of the interval. Beyond the bound the
    clock is not trusted (wrong or manipulated) and receive time is
    used instead. Trade-off, documented: readings buffered longer than
    the bound reprice at receive time. Phase 1 adds a gap and audit
    policy for long backfills.
    """
    if abs(device_ts - received_at) <= timedelta(seconds=max_skew_seconds):
        return device_ts
    return received_at


def handle_telemetry(pool, data, publisher, meter_id, payload, received_at=None):
    """Validate and bill one telemetry payload. Returns True if billed."""
    key = data["meters"].get(meter_id)
    try:
        if not key or not isinstance(payload, dict) or not valid(key, payload):
            return False
        reading = Reading.model_validate(payload)
    except (ValueError, ValidationError):
        return False
    received_at = received_at or datetime.now(timezone.utc)
    reading = reading.model_copy(
        update={"ts": clamp_timestamp(reading.ts, received_at)}
    )
    with pool.connection() as db:
        ingest(db, meter_id, reading)
        relay = db.execute(
            "SELECT desired_on, relay_version FROM meters WHERE id=%s", (meter_id,)
        ).fetchone()
    publisher.publish(meter_id, relay["desired_on"], relay["relay_version"])
    publisher.client.publish(
        f"{ROOT}/{meter_id}/ack", json.dumps({"seq": reading.seq}), qos=1
    )
    return True


def start_mqtt(pool, data, subscribe=True):
    """Connect the backend MQTT client.

    Returns (client, publisher). The publisher is usable even when
    subscribe is False, which is how the API process publishes relay
    commands on top-up while a dedicated ingest service owns telemetry.
    """
    client_id = os.environ.get("MQTT_CLIENT_ID", "grid-backend")
    client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=client_id)
    client.username_pw_set("backend", data["broker_key"])
    publisher = RelayPublisher(client, data["meters"])

    def connected(client, userdata, flags, reason_code, properties):
        if subscribe and not reason_code.is_failure:
            client.subscribe(f"{ROOT}/+/telemetry", qos=1)

    def received(client, userdata, message):
        meter_id = message.topic.split("/")[-2]
        try:
            payload = json.loads(message.payload)
        except ValueError:
            return
        try:
            handle_telemetry(pool, data, publisher, meter_id, payload)
        except Exception:
            log.exception("Telemetry transaction failed for %s", meter_id)

    client.on_connect = connected
    client.on_message = received
    client.connect_async(MQTT_HOST, MQTT_PORT)
    client.loop_start()
    return client, publisher


def main():
    logging.basicConfig(level=logging.INFO)
    data = config()
    pool = ConnectionPool(DATABASE_URL, kwargs={"row_factory": dict_row}, open=False)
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
