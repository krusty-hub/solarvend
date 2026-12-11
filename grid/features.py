"""Feature status for external integrations.

One config-driven source of truth. A feature is "available" only when
its provider credentials are present in the environment (and, for
virtual accounts, the operator has enabled them after Paystack
enablement). Otherwise it reports "coming_soon" with a plain reason.
No secret or config value is ever exposed, only status, mode, reason.
Setting the env vars and restarting flips a feature on, no code change.
"""
from fastapi import HTTPException

from .config import (
    PAYSTACK_SECRET, PAYSTACK_VIRTUAL_ACCOUNTS_ENABLED, SMTP_FROM, SMTP_HOST,
    TERMII_API_KEY, TERMII_SENDER_ID,
)

LABELS = {
    "paystack_checkout": "Paystack checkout top-up",
    "paystack_virtual_accounts": "Paystack virtual accounts",
    "sms_termii": "SMS alerts (Termii)",
    "email_smtp": "Email invites and password reset",
    "hardware_gateway": "Real meter and inverter gateway",
}


def _paystack_mode():
    if PAYSTACK_SECRET.startswith("sk_test_"):
        return "test"
    if PAYSTACK_SECRET.startswith("sk_live_"):
        return "live"
    return "configured" if PAYSTACK_SECRET else None


def _entry(name, status, reason, mode=None):
    entry = {"name": name, "label": LABELS[name], "status": status,
             "reason": reason}
    if mode:
        entry["mode"] = mode
    return entry


def feature_status():
    """Return {feature_name: {name, label, status, reason, mode?}}."""
    mode = _paystack_mode()
    features = {}

    if mode:
        reason = ("Available in Paystack test mode, no real money moves."
                  if mode == "test" else "Available.")
        features["paystack_checkout"] = _entry(
            "paystack_checkout", "available", reason, mode)
    else:
        features["paystack_checkout"] = _entry(
            "paystack_checkout", "coming_soon",
            "Coming soon, Paystack activation in progress. "
            "Agent cash top-up still works.")

    if mode and PAYSTACK_VIRTUAL_ACCOUNTS_ENABLED:
        reason = ("Available in Paystack test mode, no real money moves."
                  if mode == "test" else "Available.")
        features["paystack_virtual_accounts"] = _entry(
            "paystack_virtual_accounts", "available", reason, mode)
    else:
        features["paystack_virtual_accounts"] = _entry(
            "paystack_virtual_accounts", "coming_soon",
            "Coming soon, virtual accounts switch on after Paystack "
            "business activation and Dedicated Virtual Account enablement.")

    if TERMII_API_KEY and TERMII_SENDER_ID:
        features["sms_termii"] = _entry("sms_termii", "available", "Available.")
    else:
        features["sms_termii"] = _entry(
            "sms_termii", "coming_soon",
            "Coming soon, Termii sender ID approval in progress. "
            "Alerts still show in the app.")

    if SMTP_HOST and SMTP_FROM:
        features["email_smtp"] = _entry("email_smtp", "available", "Available.")
    else:
        features["email_smtp"] = _entry(
            "email_smtp", "coming_soon",
            "Coming soon, email delivery is not switched on yet. "
            "Invite tokens can still be shared manually.")

    features["hardware_gateway"] = _entry(
        "hardware_gateway", "coming_soon",
        "Coming soon, real meter and inverter gateway integration "
        "is Phase 3. Simulator devices feed the demo tenant only.")
    return features


def is_available(name):
    return feature_status()[name]["status"] == "available"


def coming_soon(name):
    """Consistent 503 for a gated feature that is not switched on."""
    entry = feature_status()[name]
    return HTTPException(503, {
        "code": "coming_soon",
        "feature": name,
        "message": entry["reason"],
    })
