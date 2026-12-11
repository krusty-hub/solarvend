"""Baseline schema, identical to the pre-Alembic grid/schema.sql.

Revision ID: 0001_baseline
Revises:
Create Date: 2026-12-11

Existing local databases created from schema.sql should be stamped,
not upgraded: alembic stamp head. grid.setup does this automatically.
"""
from alembic import op

revision = "0001_baseline"
down_revision = None
branch_labels = None
depends_on = None

SCHEMA = """
CREATE TABLE IF NOT EXISTS meters (
    id text PRIMARY KEY,
    label text NOT NULL,
    feeder text NOT NULL REFERENCES meters(id),
    kind text NOT NULL CHECK (kind IN ('feeder', 'customer')),
    balance bigint NOT NULL DEFAULT 0,
    last_seq bigint NOT NULL DEFAULT 0,
    last_wh bigint NOT NULL DEFAULT 0,
    desired_on boolean NOT NULL DEFAULT false,
    relay_version bigint NOT NULL DEFAULT 0,
    confirmed_version bigint,
    last_seen timestamptz
);

CREATE TABLE IF NOT EXISTS readings (
    meter_id text NOT NULL REFERENCES meters(id),
    seq bigint NOT NULL CHECK (seq > 0),
    recorded_at timestamptz NOT NULL,
    wh bigint NOT NULL CHECK (wh >= 0),
    voltage_mv integer NOT NULL CHECK (voltage_mv >= 0),
    current_ma integer NOT NULL CHECK (current_ma >= 0),
    PRIMARY KEY (meter_id, seq)
);
CREATE INDEX IF NOT EXISTS readings_meter_time ON readings(meter_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS tariffs (
    effective_at timestamptz NOT NULL,
    start_hour integer NOT NULL CHECK (start_hour BETWEEN 0 AND 23),
    rate integer NOT NULL CHECK (rate BETWEEN 1 AND 100000),
    PRIMARY KEY (effective_at, start_hour)
);
INSERT INTO tariffs VALUES ('2000-01-01', 0, 5500), ('2000-01-01', 17, 8500),
    ('2000-01-01', 22, 5500) ON CONFLICT DO NOTHING;

CREATE TABLE IF NOT EXISTS ledger (
    reference text PRIMARY KEY,
    meter_id text NOT NULL REFERENCES meters(id),
    kind text NOT NULL CHECK (kind IN ('opening', 'purchase', 'usage')),
    amount bigint NOT NULL,
    balance bigint NOT NULL,
    recorded_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS ledger_meter_time ON ledger(meter_id, recorded_at DESC);

CREATE TABLE IF NOT EXISTS payments (
    reference text PRIMARY KEY,
    meter_id text NOT NULL REFERENCES meters(id),
    amount_kobo integer NOT NULL CHECK (amount_kobo > 0),
    provider text NOT NULL CHECK (provider IN ('local', 'paystack'))
);

CREATE TABLE IF NOT EXISTS alerts (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    meter_id text NOT NULL REFERENCES meters(id),
    kind text NOT NULL,
    detail text NOT NULL,
    opened_at timestamptz NOT NULL DEFAULT now(),
    cleared_at timestamptz,
    resolved_at timestamptz
);
ALTER TABLE alerts ADD COLUMN IF NOT EXISTS cleared_at timestamptz;
CREATE UNIQUE INDEX IF NOT EXISTS one_active_event ON alerts(meter_id, kind)
WHERE cleared_at IS NULL;
DROP INDEX IF EXISTS one_open_alert;
"""


def upgrade():
    op.execute(SCHEMA)


def downgrade():
    op.execute("""
        DROP TABLE IF EXISTS alerts, payments, ledger, tariffs, readings, meters CASCADE
    """)
