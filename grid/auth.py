import hmac
import time

from fastapi import Depends, HTTPException, Request

from .config import signature

COOKIE = "grid_session"
# Demo only: the customer workspace is pinned to one meter until real
# customer accounts land in Phase 1.
CUSTOMER_METER = "M001"


def session(request: Request):
    try:
        role, expiry, mac = request.cookies[COOKIE].split(".")
        known = role in request.app.state.config["users"]
        expected = signature(
            request.app.state.config["session_key"], {"role": role, "expires": expiry}
        )
        if known and int(expiry) > time.time() and hmac.compare_digest(mac, expected):
            return role
    except (ValueError, KeyError):
        pass
    raise HTTPException(401, "Sign in to continue")


def allow(*roles):
    def permitted(role=Depends(session)):
        if role not in roles:
            raise HTTPException(403, "This workspace is unavailable to your account")
        return role

    return Depends(permitted)
