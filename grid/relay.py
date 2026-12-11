import json
import logging

from .config import ROOT, signed
from .security import decrypt_secret

log = logging.getLogger(__name__)


class RelayPublisher:
    """Signed, retained relay commands. Keys come from
    device_credentials in production, demo config keys as fallback."""

    def __init__(self, client, meter_keys=None, pool=None):
        self.client = client
        self.meter_keys = meter_keys or {}
        self.pool = pool

    def _key_and_topic(self, meter_id):
        if self.pool is not None:
            try:
                with self.pool.connection() as db:
                    row = db.execute(
                        """SELECT m.operator_id, m.site_id, d.hmac_key_encrypted
                           FROM meters m LEFT JOIN device_credentials d
                             ON d.meter_id=m.id AND d.status='active'
                           WHERE m.id=%s""", (meter_id,),
                    ).fetchone()
                if row and row["hmac_key_encrypted"]:
                    key = decrypt_secret(row["hmac_key_encrypted"])
                    topic = (f"grid/{row['operator_id']}/{row['site_id']}"
                             f"/meter/{meter_id}/cmd")
                    return key, topic
            except Exception:
                log.exception("Relay key lookup failed for %s", meter_id)
        return self.meter_keys.get(meter_id), f"{ROOT}/{meter_id}/cmd"

    def publish(self, meter_id, desired_on, relay_version, key=None, topic=None):
        if key is None or topic is None:
            found_key, found_topic = self._key_and_topic(meter_id)
            key = key or found_key
            topic = topic or found_topic
        if not key or self.client is None:
            return False
        command = signed(key, {"on": int(desired_on), "version": relay_version})
        result = self.client.publish(topic, json.dumps(command), qos=1, retain=True)
        return result.rc == 0

    def publish_current(self, db, meter_id):
        relay = db.execute(
            "SELECT desired_on, relay_version FROM meters WHERE id=%s", (meter_id,)
        ).fetchone()
        if relay is None:
            return False
        return self.publish(meter_id, relay["desired_on"], relay["relay_version"])

    def publish_after_commit(self, pool, meter_id):
        try:
            with pool.connection() as db:
                return self.publish_current(db, meter_id)
        except Exception:
            log.exception("Relay publish failed for %s", meter_id)
            return False
