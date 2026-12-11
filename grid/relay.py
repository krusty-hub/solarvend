import json
import logging

from .config import ROOT, signed

log = logging.getLogger(__name__)


class RelayPublisher:
    """Publishes signed, retained relay commands over MQTT.

    One publisher is shared by telemetry ingest and by every balance
    changing path (local top-up, Paystack webhook), so a reconnect is
    sent immediately on top-up instead of waiting for the next reading.
    Commands are retained, so a meter that reconnects later still gets
    the latest desired state from the broker.
    """

    def __init__(self, client, meter_keys):
        self.client = client
        self.meter_keys = meter_keys

    def publish(self, meter_id, desired_on, relay_version):
        key = self.meter_keys.get(meter_id)
        if not key or self.client is None:
            return False
        command = signed(key, {"on": int(desired_on), "version": relay_version})
        result = self.client.publish(
            f"{ROOT}/{meter_id}/cmd", json.dumps(command), qos=1, retain=True
        )
        return result.rc == 0

    def publish_current(self, db, meter_id):
        """Publish the meter row's current desired relay state."""
        relay = db.execute(
            "SELECT desired_on, relay_version FROM meters WHERE id=%s", (meter_id,)
        ).fetchone()
        if relay is None:
            return False
        return self.publish(meter_id, relay["desired_on"], relay["relay_version"])

    def publish_after_commit(self, pool, meter_id):
        """Publish current state using a fresh connection.

        Call only after the balance change transaction has committed, so
        the command never races ahead of the ledger.
        """
        try:
            with pool.connection() as db:
                return self.publish_current(db, meter_id)
        except Exception:
            log.exception("Relay publish failed for %s", meter_id)
            return False
