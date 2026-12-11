import hashlib
import hmac
import json
import os
from pathlib import Path

LOCAL = Path(os.environ.get("SOLARVEND_LOCAL_DIR", ".local")).resolve()
ENV = os.environ.get("SOLARVEND_ENV", "development")
# Legacy demo topic root. Production topics are
# grid/{operator_id}/{site_id}/meter/{meter_id}/... see device contract.
GRID = os.environ.get("SOLARVEND_GRID", "demo")
ROOT = f"grid/{GRID}/meter"
DATABASE_URL = os.environ.get(
    "DATABASE_URL", "postgresql://solarvend:solarvend@127.0.0.1:5432/solar_grid"
)
MQTT_HOST = os.environ.get("MQTT_HOST", "127.0.0.1")
MQTT_PORT = int(os.environ.get("MQTT_PORT", "18883"))
MQTT_USERNAME = os.environ.get("MQTT_USERNAME", "backend")
MQTT_PASSWORD = os.environ.get("MQTT_PASSWORD", "")
MQTT_TLS = os.environ.get("MQTT_TLS", "").strip().lower() in ("1", "true", "yes")
# Paystack: test key in development, live key only via env in production.
PAYSTACK_SECRET = os.environ.get("PAYSTACK_SECRET_KEY") or os.environ.get(
    "PAYSTACK_TEST_SECRET", ""
)
PAYSTACK_PUBLIC_KEY = os.environ.get("PAYSTACK_PUBLIC_KEY", "")
# Dedicated Virtual Accounts need enablement on the Paystack account on
# top of a key. Set true only after Paystack confirms enablement.
PAYSTACK_VIRTUAL_ACCOUNTS_ENABLED = os.environ.get(
    "PAYSTACK_VIRTUAL_ACCOUNTS_ENABLED", ""
).strip().lower() in ("1", "true", "yes", "on")
TERMII_API_KEY = os.environ.get("TERMII_API_KEY", "")
TERMII_SENDER_ID = os.environ.get("TERMII_SENDER_ID", "")
SMTP_HOST = os.environ.get("SMTP_HOST", "")
SMTP_PORT = int(os.environ.get("SMTP_PORT", "587"))
SMTP_USERNAME = os.environ.get("SMTP_USERNAME", "")
SMTP_PASSWORD = os.environ.get("SMTP_PASSWORD", "")
SMTP_FROM = os.environ.get("SMTP_FROM", "")
APP_BASE_URL = os.environ.get("APP_BASE_URL", "http://127.0.0.1:5173")
SESSION_COOKIE_SECURE = os.environ.get(
    "SESSION_COOKIE_SECURE", ""
).strip().lower() in ("1", "true", "yes") or ENV == "production"
DEVICE_KEY_ENCRYPTION_KEY = os.environ.get("DEVICE_KEY_ENCRYPTION_KEY", "")
MAX_CLOCK_SKEW_SECONDS = int(os.environ.get("MAX_CLOCK_SKEW_SECONDS", "900"))
GAP_SKIP_SECONDS = int(os.environ.get("GAP_SKIP_SECONDS", "3600"))


def _env_flag(name, default=True):
    value = os.environ.get(name)
    if value is None:
        return default
    return value.strip().lower() in ("1", "true", "yes", "on")


RUN_INGEST = _env_flag("SOLARVEND_RUN_INGEST", True)
RUN_DETECTION = _env_flag("SOLARVEND_RUN_DETECTION", True)


def config():
    """Demo simulator config from grid.setup --demo. Never committed."""
    path = LOCAL / "config.json"
    if not path.exists():
        return {"meters": {}, "broker_key": MQTT_PASSWORD}
    return json.loads(path.read_text())


def signature(key, data):
    encoded = json.dumps(data, sort_keys=True, separators=(",", ":"), ensure_ascii=True)
    return hmac.new(key.encode(), encoded.encode(), hashlib.sha256).hexdigest()


def signed(key, data):
    return {**data, "sig": signature(key, data)}


def valid(key, data):
    sig = data.get("sig")
    return isinstance(sig, str) and hmac.compare_digest(
        sig, signature(key, {n: v for n, v in data.items() if n != "sig"})
    )
