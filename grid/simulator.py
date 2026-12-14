import argparse
import json
import math
import random
import signal
import sqlite3
import threading
import time
from datetime import datetime, timedelta, timezone

import paho.mqtt.client as mqtt

from .config import ENV, LOCAL, MQTT_HOST, MQTT_PORT, ROOT, config, signed, valid


class Device:
    def __init__(self, name, key):
        self.name = name
        self.key = key
        self.ack = 0
        self.command = None
        self.pending = None
        self.sent_at = 0
        self.last_command = -1
        self.client = mqtt.Client(mqtt.CallbackAPIVersion.VERSION2, client_id=name)
        self.client.username_pw_set(name, key)
        self.client.on_connect = self.connected
        self.client.on_message = self.received
        self.client.connect_async(MQTT_HOST, MQTT_PORT)
        self.client.loop_start()

    def connected(self, client, userdata, flags, reason_code, properties):
        if not reason_code.is_failure:
            client.subscribe([(f"{ROOT}/{self.name}/ack", 1), (f"{ROOT}/{self.name}/cmd", 1)])

    def received(self, client, userdata, message):
        payload = json.loads(message.payload)
        if message.topic.endswith("/ack"):
            self.ack = max(self.ack, payload["seq"])
        elif valid(self.key, payload) and payload["version"] > self.last_command:
            self.command = payload

    def drain(self, db, connected):
        if self.command is not None and self.command["version"] > self.last_command:
            command = self.command
            db.execute("UPDATE device SET relay=?, version=? WHERE id=?",
                       (command["on"], command["version"], self.name))
            db.commit()
            self.last_command = command["version"]
        if self.pending and self.ack >= self.pending[0]:
            db.execute("DELETE FROM pending WHERE id=? AND seq<=?", (self.name, self.ack))
            db.commit()
            self.pending = None
        if not connected or not self.client.is_connected():
            return
        if self.pending is None:
            self.pending = db.execute("SELECT seq,body FROM pending WHERE id=? ORDER BY seq LIMIT 1",
                                      (self.name,)).fetchone()
            self.sent_at = 0
        if self.pending and time.monotonic() - self.sent_at >= 2:
            self.client.publish(f"{ROOT}/{self.name}/telemetry", self.pending[1], qos=1)
            self.sent_at = time.monotonic()


def feeder(name):
    return name if name.startswith("F") else f"F{(int(name[1:]) - 1) // 10 + 1:02}"


def household_load_w(idx, elapsed):
    """Varied per-home draw: base load, slow drift, appliance bursts, noise."""
    base = 240 + (idx * 37 % 420)
    drift = 130 * math.sin(elapsed / 85 + idx * .19) + 60 * math.sin(elapsed / 23 + idx * 1.7)
    window = int(elapsed // 150)
    burst = 650 + (idx + window) % 5 * 70 if (idx * 31 + window * 17) % 9 == 0 else 0
    return max(40.0, base + drift + burst + random.randint(-25, 25))


def record(db, devices, elapsed, interval, scenario):
    ts = datetime.now(timezone.utc).isoformat()
    states = db.execute("SELECT * FROM device").fetchall()
    increments = {}
    loads = {}
    for state in states:
        name = state["id"]
        if name not in devices or not name.startswith("M"):
            continue
        load = household_load_w(int(name[1:]), elapsed) if state["relay"] else 0.0
        loads[name] = load
        # Accumulate fractional watt-hours so whole-Wh increments vary with
        # load instead of pinning every meter to a constant 1 Wh per tick.
        carried = state["frac"] if "frac" in state.keys() else 0.0
        total = carried + load * interval / 3600
        increments[name] = int(total)
        db.execute("UPDATE device SET frac=? WHERE id=?", (total - int(total), name))
    for state in states:
        name = state["id"]
        if name not in devices or name == scenario.get("offline_meter") or feeder(name) == scenario.get("fault_feeder"):
            continue
        if name.startswith("F"):
            delivered = sum(delta for meter, delta in increments.items() if feeder(meter) == name)
            delta = delivered + round(delivered * .04)
            # Instantaneous power is measured, not derived from the Wh
            # register, so it tracks real load instead of tick quantization.
            power_w = sum(load for meter, load in loads.items() if feeder(meter) == name) * 1.04
            if name == scenario.get("theft_feeder"):
                delta += max(3, round(delivered * .55))
                power_w *= 1.55
        else:
            delta = increments[name]
            power_w = loads.get(name, 0.0)
        mv = 228000 + random.randint(-2200, 2200)
        ma = round(power_w * 1_000_000 / mv)
        seq, wh = state["seq"] + 1, state["wh"] + delta
        payload = signed(devices[name].key,
                         {"schema_version": 1, "seq": seq, "ts": ts, "wh": wh,
                          "mv": mv, "ma": ma, "relay_version": state["version"],
                          "power_w": round(mv * ma / 1_000_000), "tamper": False,
                          "relay_on": bool(state["relay"]), "firmware": "simulator"})
        db.execute("UPDATE device SET seq=?, wh=? WHERE id=?", (seq, wh, name))
        db.execute("INSERT INTO pending VALUES(?,?,?)", (name, seq, json.dumps(payload)))
    db.commit()
    # Demo site health feed: PV, battery, inverter for the demo tenant.
    data = config()
    site_key = (data.get("site_keys") or {}).get(str(data.get("site_id")))
    feeder_device = devices.get("F01")
    if site_key and feeder_device and feeder_device.client.is_connected():
        # Solar curve on local (WAT) time so the demo tells the right
        # story for a Nigerian evening: PV fading, battery taking over.
        wat = datetime.now(timezone.utc) + timedelta(hours=1)
        hour_frac = wat.hour + wat.minute / 60
        sun = math.sin((hour_frac - 6) / 12 * math.pi) if 6 <= hour_frac <= 18 else 0.0
        cloud = 0.92 + 0.08 * math.sin(elapsed / 47)
        pv_w = max(0, int(8000 * sun * cloud + random.randint(-60, 60)))
        load_w = int(sum(loads.values()))
        site = db.execute("SELECT soc, pv_wh FROM site_state WHERE id=1").fetchone()
        soc = site["soc"] if site else 72.0
        pv_wh = site["pv_wh"] if site else 0.0
        # About 180 Wh per battery percent: charge on surplus, drain on deficit.
        soc = min(98.0, max(15.0, soc + (pv_w - load_w) * interval / 3600 / 180))
        pv_wh += pv_w * interval / 3600
        db.execute("INSERT INTO site_state(id, soc, pv_wh) VALUES(1, ?, ?) "
                   "ON CONFLICT(id) DO UPDATE SET soc=excluded.soc, pv_wh=excluded.pv_wh",
                   (soc, pv_wh))
        db.commit()
        site_payload = signed(site_key, {
            "schema_version": 1, "seq": int(time.time()), "ts": ts,
            "pv_w": pv_w, "pv_wh": int(pv_wh), "battery_soc": int(round(soc)),
            "battery_mv": 48000 + int(soc * 60), "inverter_status": "online",
            "load_w": load_w, "diesel_seconds": 0})
        feeder_device.client.publish(
            f"grid/{data.get('operator_id')}/{data.get('site_id')}/site/telemetry",
            json.dumps(site_payload), qos=1)


def run(count, interval):
    if ENV == "production":
        raise SystemExit("Simulator refuses to run in production, demo tenant only")
    with sqlite3.connect(LOCAL / "simulator.sqlite3") as db:
        db.row_factory = sqlite3.Row
        db.executescript("""
            CREATE TABLE IF NOT EXISTS device (
              id TEXT PRIMARY KEY, seq INTEGER DEFAULT 0, wh INTEGER DEFAULT 0,
              relay INTEGER DEFAULT 1, version INTEGER DEFAULT 0
            );
            CREATE TABLE IF NOT EXISTS pending (
              id TEXT, seq INTEGER, body TEXT, PRIMARY KEY(id,seq)
            );
            CREATE TABLE IF NOT EXISTS site_state (
              id INTEGER PRIMARY KEY, soc REAL DEFAULT 72, pv_wh REAL DEFAULT 0
            );
        """)
        columns = {row[1] for row in db.execute("PRAGMA table_info(device)")}
        if "frac" not in columns:
            db.execute("ALTER TABLE device ADD COLUMN frac REAL DEFAULT 0")
            db.commit()
        keys = config()["meters"]
        customers = sorted(name for name in keys if name.startswith("M"))[:count]
        names = sorted(set(customers) | {feeder(name) for name in customers})
        db.executemany("INSERT OR IGNORE INTO device(id) VALUES(?)", [(name,) for name in names])
        db.commit()
        devices = {name: Device(name, keys[name]) for name in names}
        stop = threading.Event()
        signal.signal(signal.SIGTERM, lambda *_: stop.set())
        signal.signal(signal.SIGINT, lambda *_: stop.set())
        started = next_tick = time.monotonic()
        path = LOCAL / "scenario.json"
        scenario = {}
        try:
            while not stop.is_set():
                now = time.monotonic()
                if now >= next_tick:
                    try:
                        scenario = json.loads(path.read_text())
                    except FileNotFoundError:
                        scenario = {}
                    except (ValueError, OSError):
                        pass
                    record(db, devices, now - started, interval, scenario)
                    next_tick = now + interval
                for device in devices.values():
                    device.drain(db, not scenario.get("buffer_only"))
                stop.wait(.1)
        finally:
            for device in devices.values():
                device.client.disconnect()
            for device in devices.values():
                device.client.loop_stop()


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--count", type=int, choices=range(1, 101), default=100, metavar="1..100")
    parser.add_argument("--interval", type=float, default=5)
    args = parser.parse_args()
    if not 1 <= args.interval <= 60:
        parser.error("--interval must be between 1 and 60 seconds")
    run(args.count, args.interval)
