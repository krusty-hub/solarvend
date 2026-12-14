import hashlib
import hmac
import io
import json
import os
import unittest
from datetime import datetime, timedelta, timezone
from types import SimpleNamespace
from unittest.mock import patch

from grid.billing import (
    apply_daily_charges, credit, desired_state, ingest, skip_stale_gaps,
)
from grid.ledger import get_account, post_entry, rebuild_balance
from grid.money import agent_cash_topup, decide_adjustment, fund_float
from grid.notifications import send_sms
from grid.payments import PaystackClient, apply_charge, ensure_virtual_account, reconcile
from grid.security import hash_password, verify_password


class UnitTests(unittest.TestCase):
    def test_argon2id_password_roundtrip(self):
        hashed = hash_password("correct horse battery")
        self.assertTrue(hashed.startswith("$argon2id$"))
        self.assertTrue(verify_password(hashed, "correct horse battery"))
        self.assertFalse(verify_password(hashed, "wrong"))

    def test_disconnect_policy_grace_and_friendly_hours(self):
        plan = {"grace_kobo": 20000, "friendly_start_hour": 22, "friendly_end_hour": 6}
        noon = datetime(2026, 1, 1, 11, tzinfo=timezone.utc)  # 12:00 Lagos
        night = datetime(2026, 1, 1, 22, tzinfo=timezone.utc)  # 23:00 Lagos
        self.assertTrue(desired_state(1000, plan, noon))
        self.assertTrue(desired_state(-10_000_000, plan, noon))  # within grace
        self.assertFalse(desired_state(-30_000_000, plan, noon))  # beyond grace
        self.assertTrue(desired_state(-30_000_000, plan, night, current_on=True))
        self.assertFalse(desired_state(-30_000_000, plan, night, current_on=False))
        self.assertTrue(desired_state(
            -30_000_000, plan, noon, override_on=True,
            override_until=noon + timedelta(hours=1)))

    def test_sms_unconfigured_is_explicit(self):
        with patch("grid.notifications.TERMII_API_KEY", ""), \
                patch("grid.notifications.TERMII_SENDER_ID", ""):
            result = send_sms(None, "08030000000", "low_balance", "body")
        self.assertEqual(result["status"], "unconfigured")

    def test_paystack_client_mocked_checkout(self):
        captured = {}

        class Response(io.BytesIO):
            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

        def opener(request, timeout=0):
            captured["url"] = request.full_url
            captured["auth"] = request.headers.get("Authorization")
            return Response(json.dumps({
                "status": True,
                "data": {"authorization_url": "https://checkout.example/abc"},
            }).encode())

        client = PaystackClient(secret="sk_test_example", opener=opener)
        url = client.initialize_checkout("ref-1234567890", "a@example.com", 50000)
        self.assertEqual(url, "https://checkout.example/abc")
        self.assertIn("/transaction/initialize", captured["url"])


@unittest.skipUnless(os.environ.get("TEST_DATABASE_URL"),
                     "Set TEST_DATABASE_URL for PostgreSQL tests")
class Phase1DbTests(unittest.TestCase):
    def setUp(self):
        from tests.helpers import fresh_db, seed_operator

        self.db = fresh_db("grid_test_phase1")
        self.operator, self.site, self.feeder, self.customer = seed_operator(self.db)
        self.db.execute(
            """INSERT INTO tariff_plans(operator_id,customer_class,version,standard_rate,
                 lifeline_rate,lifeline_wh_per_day,peak_rate,peak_start_hour,peak_end_hour,
                 daily_charge_kobo,grace_kobo,low_balance_kobo,effective_from)
               VALUES (%s,'household',1,5500,3000,100,8500,17,22,2000,20000,50000,'2025-01-01')""",
            (self.operator["id"],),
        )
        self.db.commit()

    def tearDown(self):
        self.db.rollback()
        self.db.close()

    def reading(self, seq, wh, hour=11, received_at=None, tamper=False):
        return SimpleNamespace(
            seq=seq, wh=wh, mv=230000, ma=1000, relay_version=0,
            ts=datetime(2026, 1, 1, hour, 0, tzinfo=timezone.utc),
            received_at=received_at, tamper=tamper, power_w=230,
            relay_on=True, schema_version=1)

    def test_lifeline_then_standard_and_daily_charge(self):
        credit(self.db, "seed-topup-1", "M1", 1_000_000)
        ingest(self.db, "M1", self.reading(1, 0))
        ingest(self.db, "M1", self.reading(2, 150))  # 100 lifeline, 50 standard
        balance = self.db.execute(
            "SELECT balance FROM meters WHERE id='M1'").fetchone()["balance"]
        expected = 1_000_000_000 - (100 * 3000 + 50 * 5500)
        self.assertEqual(balance, expected)
        applied = apply_daily_charges(
            self.db, datetime(2026, 1, 1, tzinfo=timezone.utc).date())
        self.assertEqual(applied, 1)
        self.assertEqual(apply_daily_charges(
            self.db, datetime(2026, 1, 1, tzinfo=timezone.utc).date()), 0)
        balance = self.db.execute(
            "SELECT balance FROM meters WHERE id='M1'").fetchone()["balance"]
        self.assertEqual(balance, expected - 2000 * 1000)

    def test_gap_skip_and_counter_reset(self):
        credit(self.db, "seed-topup-2", "M1", 1_000_000)
        old = datetime.now(timezone.utc) - timedelta(hours=3)
        ingest(self.db, "M1", self.reading(1, 0, received_at=old))
        ingest(self.db, "M1", self.reading(5, 100, received_at=old))
        self.assertEqual(self.db.execute(
            "SELECT last_seq FROM meters WHERE id='M1'").fetchone()["last_seq"], 1)
        skipped = skip_stale_gaps(self.db, older_than_seconds=3600)
        self.assertEqual(skipped, ["M1"])
        self.assertEqual(self.db.execute(
            "SELECT last_seq FROM meters WHERE id='M1'").fetchone()["last_seq"], 5)
        self.assertTrue(self.db.execute(
            "SELECT 1 FROM audit_log WHERE action='telemetry.gap_skip'").fetchone())
        ingest(self.db, "M1", self.reading(6, 10))  # counter reset
        self.assertTrue(self.db.execute(
            "SELECT 1 FROM device_events WHERE kind='counter_reset'").fetchone())

    def test_agent_float_commission_and_reconciliation(self):
        agent = self.db.execute(
            """INSERT INTO agents(operator_id,site_id,name,commission_bps)
               VALUES (%s,%s,'Agent A',200) RETURNING *""",
            (self.operator["id"], self.site["id"]),
        ).fetchone()
        self.assertTrue(fund_float(self.db, agent, 500_000, "float-ref-001"))
        self.assertFalse(fund_float(self.db, agent, 500_000, "float-ref-001"))
        meter = self.db.execute("SELECT * FROM meters WHERE id='M1'").fetchone()
        self.assertTrue(agent_cash_topup(
            self.db, agent, meter, 100_000, "agent-sale-001"))
        self.assertFalse(agent_cash_topup(
            self.db, agent, meter, 100_000, "agent-sale-001"))
        float_balance = self.db.execute(
            """SELECT balance FROM accounts WHERE kind='agent_float' AND owner_id=%s""",
            (agent["id"],),
        ).fetchone()["balance"]
        self.assertEqual(float_balance, 400_000_000)
        commission = self.db.execute(
            """SELECT balance FROM accounts WHERE kind='agent_commission' AND owner_id=%s""",
            (agent["id"],),
        ).fetchone()["balance"]
        self.assertEqual(commission, 2_000_000)  # 2 percent of NGN 1000
        result = reconcile(self.db, self.operator["id"])
        self.assertEqual(result["mismatches"], 0)

    def test_adjustment_approval_separation(self):
        requester = self.db.execute(
            """INSERT INTO users(email,name,password_hash,role,operator_id)
               VALUES ('acct@example.com','Acct',%s,'accountant',%s) RETURNING *""",
            (hash_password("password-12345"), self.operator["id"]),
        ).fetchone()
        approver = self.db.execute(
            """INSERT INTO users(email,name,password_hash,role,operator_id)
               VALUES ('admin@example.com','Admin',%s,'operator_admin',%s) RETURNING *""",
            (hash_password("password-12345"), self.operator["id"]),
        ).fetchone()
        adjustment = self.db.execute(
            """INSERT INTO adjustments(operator_id,customer_id,amount_kobo,reason,
                 reference,requested_by) VALUES (%s,%s,50000,'goodwill','adj-ref-0001',%s)
               RETURNING *""",
            (self.operator["id"], self.customer["id"], requester["id"]),
        ).fetchone()
        with self.assertRaises(Exception):
            decide_adjustment(self.db, adjustment, True, requester["id"])
        decide_adjustment(self.db, adjustment, True, approver["id"])
        balance = self.db.execute(
            "SELECT balance FROM meters WHERE id='M1'").fetchone()["balance"]
        self.assertEqual(balance, 50_000_000)

    def test_webhook_charge_credits_once_and_virtual_account_unavailable(self):
        self.db.execute(
            """INSERT INTO payments(reference,meter_id,amount_kobo,provider,operator_id,
                 customer_id,status) VALUES ('pay-ref-00001','M1',100000,'paystack',%s,%s,
                 'pending')""",
            (self.operator["id"], self.customer["id"]),
        )
        data = {"reference": "pay-ref-00001", "amount": 100000, "currency": "NGN"}
        self.assertEqual(apply_charge(self.db, data), "M1")
        self.assertIsNone(apply_charge(self.db, data))  # duplicate webhook
        balance = self.db.execute(
            "SELECT balance FROM meters WHERE id='M1'").fetchone()["balance"]
        self.assertEqual(balance, 100_000_000)
        virtual = ensure_virtual_account(
            self.db, self.customer, client=PaystackClient(secret=""))
        self.assertEqual(virtual["status"], "unavailable")
        self.assertIsNone(virtual["account_number"])

    def test_ledger_rebuild_matches_cached_balance(self):
        wallet = get_account(self.db, self.operator["id"], "customer_wallet",
                             self.customer["id"])
        clearing = get_account(self.db, self.operator["id"], "payment_clearing", 0)
        post_entry(self.db, "manual:1", "purchase",
                   [(wallet["id"], 5000), (clearing["id"], -5000)],
                   operator_id=self.operator["id"])
        self.assertFalse(post_entry(
            self.db, "manual:1", "purchase",
            [(wallet["id"], 5000), (clearing["id"], -5000)]))
        with self.assertRaises(ValueError):
            post_entry(self.db, "manual:bad", "purchase", [(wallet["id"], 1)])
        self.assertEqual(rebuild_balance(self.db, wallet["id"]), 5000)

    def test_detection_scan_opens_and_dedupes_alerts(self):
        # Regression: _open_alert used "%s IS NOT NULL" in SQL, which
        # PostgreSQL cannot type, so every worker scan failed with
        # IndeterminateDatatype once any alert condition triggered.
        from grid.detection import scan

        self.db.execute("UPDATE meters SET last_seen=now() WHERE id='M1'")
        self.db.execute(
            """INSERT INTO site_readings(site_id,seq,recorded_at,received_at,
                 pv_w,pv_wh,battery_soc,battery_mv,inverter_status,load_w,
                 diesel_seconds)
               VALUES (%s,1,now(),now(),0,0,10,48000,'online',0,0)""",
            (self.site["id"],),
        )
        self.db.commit()
        scan(self.db)
        self.db.commit()
        kinds = [row["kind"] for row in self.db.execute(
            "SELECT kind FROM alerts WHERE cleared_at IS NULL ORDER BY kind"
        ).fetchall()]
        self.assertEqual(kinds, ["low_balance", "low_battery"])
        scan(self.db)
        self.db.commit()
        count = self.db.execute(
            "SELECT count(*) AS n FROM alerts WHERE cleared_at IS NULL"
        ).fetchone()["n"]
        self.assertEqual(count, 2)


@unittest.skipUnless(os.environ.get("TEST_DATABASE_URL"),
                     "Set TEST_DATABASE_URL for PostgreSQL tests")
class ApiTests(unittest.TestCase):
    """End to end API against the migrated test schema."""

    @classmethod
    def setUpClass(cls):
        from fastapi.testclient import TestClient
        from psycopg.rows import dict_row
        from psycopg_pool import ConnectionPool

        from grid.api import app
        from tests.helpers import fresh_db, seed_operator

        db = fresh_db("grid_test_api")
        cls.operator, cls.site, cls.feeder, cls.customer = seed_operator(db, "api-op")
        cls.other_operator, _, _, cls.other_customer = seed_operator(
            db, "other-op", meter_id="M9", feeder_meter_id="F09")
        users = {}
        for email, role, operator_id, customer_id in (
            ("admin@api.example", "operator_admin", cls.operator["id"], None),
            ("cust@api.example", "customer", cls.operator["id"], cls.customer["id"]),
            ("other@api.example", "operator_admin", cls.other_operator["id"], None),
        ):
            users[email] = db.execute(
                """INSERT INTO users(email,name,password_hash,role,operator_id,customer_id)
                   VALUES (%s,'User',%s,%s,%s,%s) RETURNING *""",
                (email, hash_password("password-12345"), role, operator_id, customer_id),
            ).fetchone()
        db.commit()
        db.close()
        cls.pool = ConnectionPool(
            os.environ["TEST_DATABASE_URL"],
            kwargs={"row_factory": dict_row,
                    "options": "-c search_path=grid_test_api"})
        cls.pool.open(wait=True)
        app.state.pool = cls.pool
        app.state.config = {"meters": {}, "broker_key": ""}
        cls.published = []
        app.state.relay = SimpleNamespace(
            publish_after_commit=lambda pool, meter: cls.published.append(meter) or True)
        cls.client = TestClient(app)
        cls.headers = {"x-requested-with": "fetch"}

    @classmethod
    def tearDownClass(cls):
        cls.pool.close()

    def login(self, email):
        response = self.client.post(
            "/api/v1/auth/login", headers=self.headers,
            json={"email": email, "password": "password-12345"})
        self.assertEqual(response.status_code, 200, response.text)
        return response

    def test_login_rbac_tenant_isolation_and_demo_free_payment_blocked(self):
        self.login("admin@api.example")
        meters = self.client.get("/api/v1/meters?page=1&page_size=1")
        self.assertEqual(meters.status_code, 200)
        self.assertEqual(meters.json()["total"], 2)  # own tenant only
        self.assertEqual(len(meters.json()["items"]), 1)  # pagination
        forbidden = self.client.get("/api/v1/meters/M9/history")
        self.assertEqual(forbidden.status_code, 403)
        # customer cannot use admin registry
        self.login("cust@api.example")
        self.assertEqual(self.client.post(
            "/api/v1/customers", headers=self.headers,
            json={"name": "Nope"}).status_code, 403)
        # production tenant, no Paystack key: free credit impossible
        with patch("grid.routes.PAYSTACK_SECRET", ""):
            topup = self.client.post(
                "/api/v1/me/topup", headers=self.headers,
                json={"kobo": 50000, "reference": "free-try-0001"})
        self.assertEqual(topup.status_code, 503)
        # CSRF header required
        self.assertEqual(self.client.post(
            "/api/v1/me/topup",
            json={"kobo": 50000, "reference": "free-try-0002"}).status_code, 403)

    def test_invite_accept_and_registry_provisioning(self):
        self.login("admin@api.example")
        invite = self.client.post(
            "/api/v1/users/invite", headers=self.headers, json={
                "email": "tech@api.example", "name": "Tech", "role": "technician"})
        self.assertEqual(invite.status_code, 200, invite.text)
        token = invite.json()["invite_token"]
        accepted = self.client.post(
            "/api/v1/auth/invites/accept", headers=self.headers,
            json={"token": token, "password": "password-67890", "name": "Tech"})
        self.assertEqual(accepted.status_code, 200, accepted.text)
        created = self.client.post(
            "/api/v1/customers", headers=self.headers,
            json={"name": "New Customer", "phone": "0803", "email": "n@example.com"})
        self.assertEqual(created.status_code, 200, created.text)
        provision = self.client.post(
            "/api/v1/meters/M1/provision", headers=self.headers)
        self.assertEqual(provision.status_code, 200, provision.text)
        self.assertTrue(provision.json()["shown_once"])
        self.assertTrue(provision.json()["hmac_key"])
        imported = self.client.post(
            "/api/v1/import/customers", headers=self.headers,
            files={"file": ("customers.csv",
                            b"name,phone,customer_class\nCsv One,0803,household\n,0803,bad\n",
                            "text/csv")})
        self.assertEqual(imported.status_code, 200, imported.text)
        self.assertEqual(imported.json()["imported"], 1)
        self.assertEqual(len(imported.json()["errors"]), 1)

    def test_webhook_signature_and_idempotency(self):
        with self.pool.connection() as db:
            db.execute(
                """INSERT INTO payments(reference,meter_id,amount_kobo,provider,
                     operator_id,customer_id,status)
                   VALUES ('hook-ref-0001','M1',70000,'paystack',%s,%s,'pending')
                   ON CONFLICT DO NOTHING""",
                (self.operator["id"], self.customer["id"]),
            )
        body = json.dumps({"event": "charge.success", "data": {
            "reference": "hook-ref-0001", "amount": 70000, "currency": "NGN"}}).encode()
        secret = "sk_test_webhook"
        signature = hmac.new(secret.encode(), body, hashlib.sha512).hexdigest()
        with patch("grid.routes.PAYSTACK_SECRET", secret):
            bad = self.client.post("/api/webhooks/paystack", content=body,
                                   headers={"x-paystack-signature": "bad"})
            self.assertEqual(bad.status_code, 401)
            for _ in range(2):
                ok = self.client.post(
                    "/api/webhooks/paystack", content=body,
                    headers={"x-paystack-signature": signature})
                self.assertEqual(ok.status_code, 200, ok.text)
        with self.pool.connection() as db:
            balance = db.execute(
                "SELECT balance FROM meters WHERE id='M1'").fetchone()["balance"]
            events = db.execute(
                "SELECT count(*) AS n FROM webhook_events").fetchone()["n"]
        self.assertGreaterEqual(balance, 70_000_000)
        self.assertGreaterEqual(events, 3)  # raw events stored incl. bad signature


if __name__ == "__main__":
    unittest.main()
