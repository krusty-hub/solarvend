"""Bootstrap the first platform admin. No default password.

Usage:
  SOLARVEND_ADMIN_PASSWORD=... python -m grid.bootstrap --email you@example.com
  python -m grid.bootstrap --email you@example.com   (prompts)
"""
import argparse
import getpass
import os

import psycopg
from psycopg.rows import dict_row

from .config import DATABASE_URL
from .security import hash_password


def bootstrap(email, name, password):
    if len(password) < 12:
        raise SystemExit("Password must be at least 12 characters")
    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as db:
        existing = db.execute(
            "SELECT id FROM users WHERE role='platform_admin'"
        ).fetchone()
        if existing:
            raise SystemExit("A platform admin already exists, use invites instead")
        user = db.execute(
            """INSERT INTO users(email,name,password_hash,role)
               VALUES (%s,%s,%s,'platform_admin') RETURNING id,email""",
            (email, name, hash_password(password)),
        ).fetchone()
    print(f"Platform admin created: {user['email']} (id {user['id']})")
    return user


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--email", required=True)
    parser.add_argument("--name", default="Platform Admin")
    args = parser.parse_args()
    password = os.environ.get("SOLARVEND_ADMIN_PASSWORD") or getpass.getpass(
        "Admin password: ")
    bootstrap(args.email, args.name, password)


if __name__ == "__main__":
    main()
