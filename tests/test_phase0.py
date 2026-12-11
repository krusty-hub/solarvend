import json
import unittest
from datetime import datetime, timedelta, timezone

from grid.config import ROOT, valid
from grid.ingest import clamp_timestamp
from grid.relay import RelayPublisher


class FakeResult:
    rc = 0


class FakeMqttClient:
    def __init__(self):
        self.published = []

    def publish(self, topic, payload, qos=0, retain=False):
        self.published.append((topic, json.loads(payload), qos, retain))
        return FakeResult()


class ClockSkewTests(unittest.TestCase):
    def setUp(self):
        self.received = datetime(2026, 12, 11, 12, 0, tzinfo=timezone.utc)

    def test_within_bound_keeps_device_time(self):
        device = self.received - timedelta(minutes=10)
        self.assertEqual(clamp_timestamp(device, self.received, 900), device)

    def test_future_clock_falls_back_to_receive_time(self):
        device = self.received + timedelta(hours=6)
        self.assertEqual(clamp_timestamp(device, self.received, 900), self.received)

    def test_stale_clock_falls_back_to_receive_time(self):
        device = self.received - timedelta(days=30)
        self.assertEqual(clamp_timestamp(device, self.received, 900), self.received)


class RelayPublisherTests(unittest.TestCase):
    def test_publish_is_signed_retained_and_versioned(self):
        client = FakeMqttClient()
        publisher = RelayPublisher(client, {"M001": "meter-key"})
        self.assertTrue(publisher.publish("M001", True, 7))
        topic, payload, qos, retain = client.published[0]
        self.assertEqual(topic, f"{ROOT}/M001/cmd")
        self.assertEqual((payload["on"], payload["version"]), (1, 7))
        self.assertTrue(valid("meter-key", payload))
        self.assertEqual(qos, 1)
        self.assertTrue(retain)

    def test_unknown_meter_publishes_nothing(self):
        client = FakeMqttClient()
        publisher = RelayPublisher(client, {})
        self.assertFalse(publisher.publish("M999", True, 1))
        self.assertEqual(client.published, [])


class AppSmokeTests(unittest.TestCase):
    def test_app_imports_and_health_route(self):
        from fastapi.testclient import TestClient

        from grid.api import app

        # No context manager, so lifespan (database, broker) does not run.
        client = TestClient(app)
        response = client.get("/health")
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.json()["service"], "solarvend-api")
        paths = set(app.openapi()["paths"])
        for expected in ("/api/v1/auth/login", "/api/v1/meters",
                         "/api/v1/me/topup", "/api/webhooks/paystack"):
            self.assertIn(expected, paths)


if __name__ == "__main__":
    unittest.main()
