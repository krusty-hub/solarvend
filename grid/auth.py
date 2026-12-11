"""Real user accounts: Argon2id passwords, server sessions with hashed
tokens in an httpOnly cookie, RBAC plus operator scoping.
"""
from datetime import datetime, timedelta, timezone

from fastapi import Depends, HTTPException, Request

from .security import new_token, token_hash, verify_password

COOKIE = "solarvend_session"
SESSION_DAYS = 7
ROLES = ("platform_admin", "operator_admin", "accountant", "technician", "agent", "customer")
STAFF_ROLES = ("platform_admin", "operator_admin", "accountant", "technician")


def create_session(db, user_id):
    token = new_token()
    db.execute(
        "INSERT INTO sessions(user_id,token_hash,expires_at) VALUES (%s,%s,%s)",
        (user_id, token_hash(token), datetime.now(timezone.utc) + timedelta(days=SESSION_DAYS)),
    )
    return token


def revoke_session(db, token):
    if token:
        db.execute(
            "UPDATE sessions SET revoked_at=now() WHERE token_hash=%s AND revoked_at IS NULL",
            (token_hash(token),),
        )


def authenticate(db, email, password):
    """Returns user row or None. Lockout after 5 failures for 15 minutes."""
    user = db.execute(
        "SELECT * FROM users WHERE lower(email)=lower(%s) AND is_active", (email,)
    ).fetchone()
    now = datetime.now(timezone.utc)
    if user and user["locked_until"] and user["locked_until"] > now:
        raise HTTPException(423, "Account temporarily locked, try again later")
    if not user or not verify_password(user["password_hash"], password):
        if user:
            failed = user["failed_logins"] + 1
            locked = now + timedelta(minutes=15) if failed >= 5 else None
            db.execute(
                "UPDATE users SET failed_logins=%s, locked_until=%s WHERE id=%s",
                (0 if locked else failed, locked, user["id"]),
            )
            db.commit()
        return None
    db.execute(
        "UPDATE users SET failed_logins=0, locked_until=NULL WHERE id=%s", (user["id"],)
    )
    return user


def current_user(request: Request):
    token = request.cookies.get(COOKIE)
    if not token:
        raise HTTPException(401, "Sign in to continue")
    with request.app.state.pool.connection() as db:
        user = db.execute(
            """SELECT u.* FROM sessions s JOIN users u ON u.id=s.user_id
               WHERE s.token_hash=%s AND s.revoked_at IS NULL
                 AND s.expires_at > now() AND u.is_active""",
            (token_hash(token),),
        ).fetchone()
    if not user:
        raise HTTPException(401, "Session expired, sign in again")
    return user


def allow(*roles):
    def permitted(user=Depends(current_user)):
        if user["role"] not in roles:
            raise HTTPException(403, "This workspace is unavailable to your account")
        return user

    return Depends(permitted)


def scope_operator(user, requested=None):
    """Operator a query may touch. Platform admin may pick, everyone
    else is pinned to their own operator. Cross-tenant is denied."""
    if user["role"] == "platform_admin":
        return requested
    if requested is not None and int(requested) != user["operator_id"]:
        raise HTTPException(403, "Cross-tenant access denied")
    return user["operator_id"]


def check_operator_access(user, operator_id):
    if user["role"] != "platform_admin" and operator_id != user["operator_id"]:
        raise HTTPException(403, "Cross-tenant access denied")


def public_user(user):
    return {key: user.get(key) for key in
            ("id", "email", "name", "role", "operator_id", "site_id",
             "customer_id", "agent_id")}
