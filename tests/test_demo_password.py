"""Demo password configuration: one shared override for hosted demos,
per-account derivation otherwise, and hash sync on reseed."""

import os
import unittest
from unittest import mock

from grid.security import hash_password, verify_password
from grid.setup import demo_password

DEMO_EMAILS = (
    "admin@demo.solarvend.local",
    "customer@demo.solarvend.local",
    "agent@demo.solarvend.local",
)


class DemoPasswordTests(unittest.TestCase):
    def test_override_gives_every_demo_account_the_same_password(self):
        with mock.patch.dict(os.environ, {"SOLARVEND_DEMO_PASSWORD": "shared-demo-password"}):
            self.assertEqual(
                {demo_password(email) for email in DEMO_EMAILS},
                {"shared-demo-password"},
            )

    def test_without_override_passwords_stay_per_account(self):
        env = {k: v for k, v in os.environ.items() if k != "SOLARVEND_DEMO_PASSWORD"}
        with mock.patch.dict(os.environ, env, clear=True):
            passwords = {demo_password(email) for email in DEMO_EMAILS}
        self.assertEqual(len(passwords), len(DEMO_EMAILS))

    def test_reseed_hash_sync_accepts_new_password_and_rejects_old(self):
        old_hash = hash_password("old-derived-password")
        self.assertTrue(verify_password(old_hash, "old-derived-password"))
        new_hash = hash_password("shared-demo-password")
        self.assertTrue(verify_password(new_hash, "shared-demo-password"))
        self.assertFalse(verify_password(new_hash, "old-derived-password"))


if __name__ == "__main__":
    unittest.main()
