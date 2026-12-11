import unittest
from unittest.mock import patch

from fastapi import HTTPException

from grid.features import coming_soon, feature_status
from grid.notifications import send_email, send_sms
from grid.payments import PaystackClient

UNCONFIGURED = {
    "PAYSTACK_SECRET": "",
    "PAYSTACK_VIRTUAL_ACCOUNTS_ENABLED": False,
    "TERMII_API_KEY": "",
    "TERMII_SENDER_ID": "",
    "SMTP_HOST": "",
    "SMTP_FROM": "",
}


def patched(values):
    return patch.multiple("grid.features", **values)


class FeatureStatusTests(unittest.TestCase):
    def test_unconfigured_is_coming_soon_without_secrets(self):
        with patched(UNCONFIGURED):
            features = feature_status()
        for name in ("paystack_checkout", "paystack_virtual_accounts",
                     "sms_termii", "email_smtp", "hardware_gateway"):
            self.assertEqual(features[name]["status"], "coming_soon", name)
            self.assertIn("Coming soon", features[name]["reason"], name)
            self.assertNotIn("mode", features[name], name)

    def test_test_key_available_labelled_test_mode(self):
        values = {**UNCONFIGURED, "PAYSTACK_SECRET": "sk_test_" + "example"}
        with patched(values):
            features = feature_status()
        checkout = features["paystack_checkout"]
        self.assertEqual(checkout["status"], "available")
        self.assertEqual(checkout["mode"], "test")
        self.assertIn("test mode", checkout["reason"])
        # Virtual accounts stay coming soon until explicitly enabled.
        self.assertEqual(
            features["paystack_virtual_accounts"]["status"], "coming_soon")

    def test_live_key_and_enablement_flip_features_on(self):
        values = {
            "PAYSTACK_SECRET": "sk_live_" + "example",
            "PAYSTACK_VIRTUAL_ACCOUNTS_ENABLED": True,
            "TERMII_API_KEY": "key", "TERMII_SENDER_ID": "SolarVend",
            "SMTP_HOST": "smtp.example.com", "SMTP_FROM": "a@example.com",
        }
        with patched(values):
            features = feature_status()
        for name in ("paystack_checkout", "paystack_virtual_accounts",
                     "sms_termii", "email_smtp"):
            self.assertEqual(features[name]["status"], "available", name)
        self.assertEqual(features["paystack_checkout"]["mode"], "live")
        self.assertEqual(
            features["paystack_virtual_accounts"]["mode"], "live")

    def test_partial_config_stays_coming_soon(self):
        values = {**UNCONFIGURED, "TERMII_API_KEY": "key", "SMTP_HOST": "h"}
        with patched(values):
            features = feature_status()
        self.assertEqual(features["sms_termii"]["status"], "coming_soon")
        self.assertEqual(features["email_smtp"]["status"], "coming_soon")

    def test_coming_soon_error_shape(self):
        with patched(UNCONFIGURED):
            error = coming_soon("paystack_checkout")
        self.assertEqual(error.status_code, 503)
        self.assertEqual(error.detail["code"], "coming_soon")
        self.assertEqual(error.detail["feature"], "paystack_checkout")
        self.assertIn("Coming soon", error.detail["message"])

    def test_paystack_client_unconfigured_is_coming_soon(self):
        with patched(UNCONFIGURED):
            with self.assertRaises(HTTPException) as raised:
                PaystackClient(secret="").verify("ref-1234567890")
        self.assertEqual(raised.exception.status_code, 503)
        self.assertEqual(raised.exception.detail["code"], "coming_soon")
        self.assertEqual(
            raised.exception.detail["feature"], "paystack_checkout")

    def test_notifications_unconfigured_never_fake_sent(self):
        with patch("grid.notifications.TERMII_API_KEY", ""), \
                patch("grid.notifications.TERMII_SENDER_ID", ""):
            sms = send_sms(None, "08030000000", "low_balance", "body")
        self.assertEqual(sms["status"], "unconfigured")
        self.assertIn("Coming soon", sms["detail"])
        with patch("grid.notifications.SMTP_HOST", ""), \
                patch("grid.notifications.SMTP_FROM", ""):
            email = send_email("a@example.com", "Subject", "Body")
        self.assertEqual(email["status"], "unconfigured")
        self.assertIn("Coming soon", email["detail"])

    def test_features_endpoint_is_public_and_secret_free(self):
        from fastapi.testclient import TestClient

        from grid.api import app

        with patched(UNCONFIGURED):
            response = TestClient(app).get("/api/v1/features")
        self.assertEqual(response.status_code, 200)
        features = response.json()["features"]
        self.assertEqual(
            features["paystack_checkout"]["status"], "coming_soon")
        self.assertNotIn("sk_", response.text)


if __name__ == "__main__":
    unittest.main()
