"""Shared DB test setup: fresh schema with baseline + Phase 1 migration."""
import importlib.util
import os
from pathlib import Path

import psycopg
from psycopg.rows import dict_row


def load_migration(name):
    path = Path("migrations/versions") / name
    spec = importlib.util.spec_from_file_location(name, path)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def fresh_db(schema="grid_test_phase1"):
    db = psycopg.connect(os.environ["TEST_DATABASE_URL"], row_factory=dict_row)
    db.execute(f'DROP SCHEMA IF EXISTS "{schema}" CASCADE')
    db.execute(f'CREATE SCHEMA "{schema}"')
    db.execute(f'SET search_path TO "{schema}"')
    db.execute(load_migration("0001_baseline.py").SCHEMA)
    db.execute(load_migration("0002_phase1_mvp.py").UP)
    db.commit()
    return db


def seed_operator(db, slug="op1", is_demo=False, meter_id="M1", feeder_meter_id="F01"):
    operator = db.execute(
        "INSERT INTO operators(name,slug,is_demo) VALUES (%s,%s,%s) RETURNING *",
        (slug.title(), slug, is_demo),
    ).fetchone()
    site = db.execute(
        "INSERT INTO sites(operator_id,name) VALUES (%s,'Site A') RETURNING *",
        (operator["id"],),
    ).fetchone()
    feeder = db.execute(
        """INSERT INTO feeders(operator_id,site_id,name,feeder_meter_id)
           VALUES (%s,%s,'Feeder A',%s) RETURNING *""",
        (operator["id"], site["id"], feeder_meter_id),
    ).fetchone()
    customer = db.execute(
        """INSERT INTO customers(operator_id,site_id,name,phone,email)
           VALUES (%s,%s,'Ada Customer','08030000000','ada@example.com') RETURNING *""",
        (operator["id"], site["id"]),
    ).fetchone()
    db.execute(
        """INSERT INTO meters(id,label,kind,operator_id,site_id,feeder_id,customer_id,
             balance,desired_on) VALUES (%s,'Ada meter','customer',%s,%s,%s,%s,0,false)""",
        (meter_id, operator["id"], site["id"], feeder["id"], customer["id"]),
    )
    db.execute(
        """INSERT INTO meters(id,label,kind,operator_id,site_id,feeder_id,desired_on)
           VALUES (%s,'Feeder meter','feeder',%s,%s,%s,true)""",
        (feeder_meter_id, operator["id"], site["id"], feeder["id"]),
    )
    db.commit()
    return operator, site, feeder, customer
