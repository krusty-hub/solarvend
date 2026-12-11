"""Password hashing, token hashing, device key encryption."""
import base64
import hashlib
import secrets

from argon2 import PasswordHasher
from argon2.exceptions import VerifyMismatchError
from cryptography.fernet import Fernet, InvalidToken

from .config import DEVICE_KEY_ENCRYPTION_KEY, ENV

_hasher = PasswordHasher()  # Argon2id defaults


def hash_password(password):
    return _hasher.hash(password)


def verify_password(password_hash, password):
    if not password_hash:
        return False
    try:
        return _hasher.verify(password_hash, password)
    except (VerifyMismatchError, Exception):
        return False


def new_token():
    return secrets.token_urlsafe(32)


def token_hash(token):
    return hashlib.sha256(token.encode()).hexdigest()


def _fernet():
    key = DEVICE_KEY_ENCRYPTION_KEY
    if not key:
        if ENV == "production":
            raise RuntimeError("DEVICE_KEY_ENCRYPTION_KEY is required in production")
        # Development only deterministic key so local demo works.
        # Production must set a real Fernet key via env.
        key = base64.urlsafe_b64encode(
            hashlib.sha256(b"solarvend-dev-only-device-key").digest()
        ).decode()
    return Fernet(key.encode() if isinstance(key, str) else key)


def encrypt_secret(plaintext):
    return _fernet().encrypt(plaintext.encode()).decode()


def decrypt_secret(ciphertext):
    try:
        return _fernet().decrypt(ciphertext.encode()).decode()
    except InvalidToken:
        return None
