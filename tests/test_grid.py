import os
import unittest
from datetime import datetime, timezone
from types import SimpleNamespace

from grid.billing import credit, ingest
from grid.config import signed, valid
from grid.detection import classify


class GridRulesTests(unittest.TestCase):
    def test_signature_rejects_modified_payload(self):
        reading = signed("meter-key", {"seq": 2, "wh": 10})
        self.assertTrue(valid("meter-key", reading))
        self.assertFalse(valid("different-key", reading))
        self.assertFalse(valid("meter-key", {**reading, "wh": 11}))

    def test_injected_detection_cases(self):
        feeder = {"id": "F01", "energy": 105, "offline": False,
                  "low_voltage": False, "covered": True}
        meters = [{"id": f"M{i}", "energy": 25, "offline": False,
                   "low_voltage": False, "covered": True} for i in range(4)]
        cases = [
            ("normal losses", feeder, meters, []),
            ("isolated outage", feeder, [{**meters[0], "offline": True}, *meters[1:]],
             ["meter_offline"]),
            ("feeder outage", feeder, [{**m, "offline": True} for m in meters],
             ["feeder_fault"]),
            ("feeder sag", feeder, [{**m, "low_voltage": True} for m in meters],
             ["feeder_fault"]),
            ("unmetered load", {**feeder, "energy": 165}, meters, ["suspected_theft"]),
            ("late customer data", {**feeder, "energy": 165},
             [{**meters[0], "covered": False}, *meters[1:]], []),
        ]
        for name, upstream, downstream, expected in cases:
            with self.subTest(name=name):
                self.assertEqual([kind for _, kind, _ in classify(upstream, downstream)], expected)


@unittest.skipUnless(os.environ.get("TEST_DATABASE_URL"), "Set TEST_DATABASE_URL for PostgreSQL tests")
class BillingTests(unittest.TestCase):
    def test_late_replay_tariff_and_retry(self):
        from tests.helpers import fresh_db, seed_operator

        db = fresh_db("grid_test_billing")
        try:
            seed_operator(db, "billing-op")
            db.execute("UPDATE meters SET balance=75000, desired_on=true WHERE id='M1'")
            db.commit()

            def send(seq, wh, hour, minute):
                reading = SimpleNamespace(seq=seq, wh=wh, mv=230000, ma=1000,
                                          relay_version=0, ts=datetime(
                                              2025, 1, 1, hour, minute, tzinfo=timezone.utc))
                ingest(db, "M1", reading)

            def snapshot():
                return db.execute("""SELECT last_seq,balance,desired_on,relay_version
                                     FROM meters WHERE id='M1'""").fetchone()

            send(1, 0, 15, 58)
            send(3, 12, 16, 0)
            self.assertEqual(snapshot()["last_seq"], 1)
            send(2, 6, 15, 59)
            send(2, 6, 15, 59)
            self.assertEqual(snapshot(), {"last_seq": 3, "balance": -9000,
                                          "desired_on": False, "relay_version": 1})
            self.assertTrue(credit(db, "test-payment", "M1", 10000))
            self.assertFalse(credit(db, "test-payment", "M1", 10000))
            self.assertEqual(snapshot(), {"last_seq": 3, "balance": 9991000,
                                          "desired_on": True, "relay_version": 2})
            self.assertEqual(
                db.execute("SELECT count(*) AS n FROM ledger").fetchone()["n"], 3)
            # Double-entry postings balance to zero per entry.
            unbalanced = db.execute(
                """SELECT count(*) AS n FROM (SELECT entry_id FROM postings
                   GROUP BY entry_id HAVING sum(amount) <> 0) t""").fetchone()["n"]
            self.assertEqual(unbalanced, 0)
        finally:
            db.rollback()
            db.close()
