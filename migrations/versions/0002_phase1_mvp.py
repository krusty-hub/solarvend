"""Phase 1 MVP: tenancy, identity, registry, double-entry money,
payments lifecycle, site telemetry, alerts, audit.

Existing Phase 0 rows are migrated into a default operator/site so a
demo database upgrades in place. New production installs start empty
and bootstrap a platform admin, then onboard operators via the API.

Revision ID: 0002_phase1_mvp
Revises: 0001_baseline
"""
from alembic import op

revision = "0002_phase1_mvp"
down_revision = "0001_baseline"
branch_labels = None
depends_on = None

UP = r"""
CREATE TABLE operators (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL, slug text NOT NULL UNIQUE,
  is_demo boolean NOT NULL DEFAULT false,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended')),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE sites (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint NOT NULL REFERENCES operators(id),
  name text NOT NULL, timezone text NOT NULL DEFAULT 'Africa/Lagos',
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(operator_id, name));
CREATE TABLE feeders (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint NOT NULL REFERENCES operators(id),
  site_id bigint NOT NULL REFERENCES sites(id),
  name text NOT NULL, feeder_meter_id text,
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(site_id, name));
CREATE TABLE customers (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint NOT NULL REFERENCES operators(id),
  site_id bigint REFERENCES sites(id),
  name text NOT NULL, phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '',
  customer_class text NOT NULL DEFAULT 'household'
    CHECK (customer_class IN ('household','commercial','productive')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','suspended','closed')),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX customers_operator ON customers(operator_id, status);
CREATE TABLE agents (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint NOT NULL REFERENCES operators(id),
  site_id bigint REFERENCES sites(id),
  name text NOT NULL, phone text NOT NULL DEFAULT '', email text NOT NULL DEFAULT '',
  commission_bps integer NOT NULL DEFAULT 0 CHECK (commission_bps BETWEEN 0 AND 5000),
  status text NOT NULL DEFAULT 'active',
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE users (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL UNIQUE, name text NOT NULL DEFAULT '',
  password_hash text,
  role text NOT NULL CHECK (role IN
    ('platform_admin','operator_admin','accountant','technician','agent','customer')),
  operator_id bigint REFERENCES operators(id),
  site_id bigint REFERENCES sites(id),
  customer_id bigint REFERENCES customers(id),
  agent_id bigint REFERENCES agents(id),
  is_active boolean NOT NULL DEFAULT true,
  failed_logins integer NOT NULL DEFAULT 0,
  locked_until timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (role='platform_admin' OR operator_id IS NOT NULL));
CREATE TABLE sessions (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
  revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE invites (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  email text NOT NULL, name text NOT NULL DEFAULT '', role text NOT NULL,
  operator_id bigint REFERENCES operators(id), site_id bigint REFERENCES sites(id),
  customer_id bigint REFERENCES customers(id), agent_id bigint REFERENCES agents(id),
  token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
  accepted_at timestamptz, created_by bigint REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE password_resets (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE, expires_at timestamptz NOT NULL,
  used_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE audit_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint, user_id bigint, action text NOT NULL,
  entity text NOT NULL DEFAULT '', entity_id text NOT NULL DEFAULT '',
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX audit_operator_time ON audit_log(operator_id, created_at DESC);

-- Meters gain tenancy and registry links. Legacy feeder text stays for
-- Phase 0 rows, feeder_id is the real relation going forward.
ALTER TABLE meters ADD COLUMN operator_id bigint REFERENCES operators(id);
ALTER TABLE meters ADD COLUMN site_id bigint REFERENCES sites(id);
ALTER TABLE meters ADD COLUMN feeder_id bigint REFERENCES feeders(id);
ALTER TABLE meters ADD COLUMN customer_id bigint REFERENCES customers(id);
ALTER TABLE meters ADD COLUMN serial text NOT NULL DEFAULT '';
ALTER TABLE meters ADD COLUMN status text NOT NULL DEFAULT 'active'
  CHECK (status IN ('active','suspended','decommissioned'));
ALTER TABLE meters ADD COLUMN sts_meter_id text, ADD COLUMN sts_supply_group text;
ALTER TABLE meters ADD COLUMN firmware text NOT NULL DEFAULT '';
ALTER TABLE meters ADD COLUMN override_on boolean, ADD COLUMN override_until timestamptz;
ALTER TABLE meters ALTER COLUMN feeder DROP NOT NULL;
CREATE INDEX meters_operator ON meters(operator_id, status);
CREATE INDEX meters_customer ON meters(customer_id);
CREATE TABLE meter_assignments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meter_id text NOT NULL REFERENCES meters(id),
  customer_id bigint REFERENCES customers(id),
  previous_customer_id bigint REFERENCES customers(id),
  reason text NOT NULL DEFAULT '', created_by bigint REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE device_credentials (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meter_id text NOT NULL REFERENCES meters(id),
  hmac_key_encrypted text NOT NULL, mqtt_username text NOT NULL UNIQUE,
  mqtt_password_hash text NOT NULL,
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active','revoked')),
  created_at timestamptz NOT NULL DEFAULT now(), rotated_at timestamptz, revoked_at timestamptz);
CREATE UNIQUE INDEX one_active_credential ON device_credentials(meter_id)
  WHERE status='active';

-- Double-entry money. Amounts are subunits, thousandths of a kobo.
CREATE TABLE accounts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint REFERENCES operators(id),
  kind text NOT NULL CHECK (kind IN ('customer_wallet','agent_float',
    'agent_commission','payment_clearing','operator_revenue','adjustments','cash')),
  owner_id bigint, label text NOT NULL DEFAULT '',
  balance bigint NOT NULL DEFAULT 0,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(operator_id, kind, owner_id));
CREATE TABLE ledger_entries (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  reference text NOT NULL UNIQUE, operator_id bigint,
  kind text NOT NULL, memo text NOT NULL DEFAULT '',
  reversal_of text, created_by bigint,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE postings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  entry_id bigint NOT NULL REFERENCES ledger_entries(id),
  account_id bigint NOT NULL REFERENCES accounts(id),
  amount bigint NOT NULL, balance_after bigint NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX postings_account ON postings(account_id, id DESC);
CREATE TABLE adjustments (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint NOT NULL REFERENCES operators(id),
  customer_id bigint NOT NULL REFERENCES customers(id),
  amount_kobo bigint NOT NULL CHECK (amount_kobo <> 0),
  reason text NOT NULL, reference text NOT NULL UNIQUE,
  status text NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending','approved','rejected')),
  requested_by bigint REFERENCES users(id), decided_by bigint REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(), decided_at timestamptz);

CREATE TABLE tariff_plans (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint NOT NULL REFERENCES operators(id),
  customer_class text NOT NULL DEFAULT 'household',
  version integer NOT NULL DEFAULT 1,
  standard_rate integer NOT NULL CHECK (standard_rate BETWEEN 1 AND 100000),
  lifeline_rate integer, lifeline_wh_per_day integer NOT NULL DEFAULT 0,
  peak_rate integer, peak_start_hour integer, peak_end_hour integer,
  daily_charge_kobo integer NOT NULL DEFAULT 0 CHECK (daily_charge_kobo >= 0),
  grace_kobo integer NOT NULL DEFAULT 0 CHECK (grace_kobo >= 0),
  low_balance_kobo integer NOT NULL DEFAULT 50000,
  friendly_start_hour integer, friendly_end_hour integer,
  effective_from timestamptz NOT NULL DEFAULT now(),
  created_by bigint REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE(operator_id, customer_class, version));
CREATE TABLE daily_usage (
  customer_id bigint NOT NULL REFERENCES customers(id),
  day date NOT NULL, lifeline_wh integer NOT NULL DEFAULT 0,
  daily_charge_applied boolean NOT NULL DEFAULT false,
  PRIMARY KEY(customer_id, day));

-- Payments lifecycle and provider evidence.
ALTER TABLE payments ADD COLUMN operator_id bigint REFERENCES operators(id);
ALTER TABLE payments ADD COLUMN customer_id bigint REFERENCES customers(id);
ALTER TABLE payments ADD COLUMN status text NOT NULL DEFAULT 'pending'
  CHECK (status IN ('pending','success','failed','reversed'));
ALTER TABLE payments ADD COLUMN channel text NOT NULL DEFAULT 'checkout';
ALTER TABLE payments ADD COLUMN provider_payload jsonb NOT NULL DEFAULT '{}'::jsonb;
ALTER TABLE payments ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE payments ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE payments ALTER COLUMN meter_id DROP NOT NULL;
ALTER TABLE payments DROP CONSTRAINT IF EXISTS payments_provider_check;
ALTER TABLE payments ADD CONSTRAINT payments_provider_check
  CHECK (provider IN ('local','paystack','agent_cash'));
CREATE TABLE webhook_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  provider text NOT NULL, event_type text NOT NULL DEFAULT '',
  reference text NOT NULL DEFAULT '', raw_body text NOT NULL,
  signature_valid boolean NOT NULL, processed_at timestamptz,
  result text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE virtual_accounts (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint NOT NULL REFERENCES operators(id),
  customer_id bigint NOT NULL UNIQUE REFERENCES customers(id),
  provider text NOT NULL DEFAULT 'paystack',
  account_number text, bank_name text NOT NULL DEFAULT '',
  provider_customer_code text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'unavailable'
    CHECK (status IN ('active','unavailable','failed')),
  detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE reconciliation_runs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint, run_date date NOT NULL,
  checked integer NOT NULL DEFAULT 0, mismatches integer NOT NULL DEFAULT 0,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE reconciliation_mismatches (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  run_id bigint NOT NULL REFERENCES reconciliation_runs(id),
  reference text NOT NULL, detail text NOT NULL);

-- Telemetry extensions and site health.
ALTER TABLE readings ADD COLUMN received_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE readings ADD COLUMN power_w integer, ADD COLUMN tamper boolean NOT NULL DEFAULT false;
ALTER TABLE readings ADD COLUMN relay_on boolean, ADD COLUMN schema_version integer NOT NULL DEFAULT 1;
CREATE TABLE site_readings (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  site_id bigint NOT NULL REFERENCES sites(id), seq bigint NOT NULL,
  recorded_at timestamptz NOT NULL, received_at timestamptz NOT NULL DEFAULT now(),
  pv_w integer, pv_wh bigint, battery_soc integer CHECK (battery_soc BETWEEN 0 AND 100),
  battery_mv integer, inverter_status text NOT NULL DEFAULT '',
  load_w integer, diesel_seconds bigint,
  UNIQUE(site_id, seq));
CREATE INDEX site_readings_time ON site_readings(site_id, recorded_at DESC);
CREATE TABLE reading_rollups (
  meter_id text NOT NULL REFERENCES meters(id),
  period text NOT NULL CHECK (period IN ('hour','day')),
  bucket timestamptz NOT NULL, wh_delta bigint NOT NULL DEFAULT 0,
  samples integer NOT NULL DEFAULT 0,
  PRIMARY KEY(meter_id, period, bucket));
CREATE TABLE device_events (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  meter_id text NOT NULL REFERENCES meters(id), kind text NOT NULL,
  detail jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now());

-- Alerts, notifications, jobs.
ALTER TABLE alerts ADD COLUMN operator_id bigint REFERENCES operators(id);
ALTER TABLE alerts ADD COLUMN site_id bigint REFERENCES sites(id);
ALTER TABLE alerts ADD COLUMN customer_id bigint REFERENCES customers(id);
ALTER TABLE alerts ALTER COLUMN meter_id DROP NOT NULL;
ALTER TABLE alerts ADD COLUMN assigned_to bigint REFERENCES users(id);
ALTER TABLE alerts ADD COLUMN resolution_note text NOT NULL DEFAULT '';
ALTER TABLE alerts ADD COLUMN severity text NOT NULL DEFAULT 'warning';
CREATE TABLE notifications (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  operator_id bigint, channel text NOT NULL DEFAULT 'sms',
  recipient text NOT NULL, template text NOT NULL, body text NOT NULL DEFAULT '',
  status text NOT NULL CHECK (status IN ('sent','failed','unconfigured','queued')),
  provider_reference text NOT NULL DEFAULT '', detail text NOT NULL DEFAULT '',
  created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE jobs (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  kind text NOT NULL, payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  run_at timestamptz NOT NULL DEFAULT now(), attempts integer NOT NULL DEFAULT 0,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending','done','failed')),
  last_error text NOT NULL DEFAULT '', created_at timestamptz NOT NULL DEFAULT now());

-- Ledger history kinds expand beyond opening/purchase/usage.
ALTER TABLE ledger DROP CONSTRAINT IF EXISTS ledger_kind_check;
ALTER TABLE ledger ADD CONSTRAINT ledger_kind_check CHECK (kind IN
  ('opening','purchase','usage','daily_charge','adjustment','refund','agent_topup'));

-- Migrate existing Phase 0 rows into a default demo operator/site.
INSERT INTO operators(name, slug, is_demo) VALUES ('Demo Operator','demo',true)
  ON CONFLICT (slug) DO NOTHING;
INSERT INTO sites(operator_id, name)
  SELECT id, 'Demo Site' FROM operators WHERE slug='demo'
  ON CONFLICT DO NOTHING;
UPDATE meters SET operator_id=(SELECT id FROM operators WHERE slug='demo'),
  site_id=(SELECT s.id FROM sites s JOIN operators o ON o.id=s.operator_id
           WHERE o.slug='demo' LIMIT 1)
  WHERE operator_id IS NULL;
INSERT INTO feeders(operator_id, site_id, name, feeder_meter_id)
  SELECT m.operator_id, m.site_id, m.id, m.id FROM meters m WHERE m.kind='feeder'
  ON CONFLICT DO NOTHING;
UPDATE meters m SET feeder_id=f.id FROM feeders f
  WHERE f.feeder_meter_id=m.feeder AND m.feeder_id IS NULL;
UPDATE alerts a SET operator_id=m.operator_id, site_id=m.site_id
  FROM meters m WHERE m.id=a.meter_id AND a.operator_id IS NULL;
"""

DOWN = r"""
DROP TABLE IF EXISTS jobs, notifications, device_events, reading_rollups,
  site_readings, reconciliation_mismatches, reconciliation_runs,
  virtual_accounts, webhook_events, daily_usage, tariff_plans, adjustments,
  postings, ledger_entries, accounts, device_credentials, meter_assignments,
  audit_log, password_resets, invites, sessions, users, agents, customers,
  feeders, sites, operators CASCADE;
ALTER TABLE meters DROP COLUMN IF EXISTS operator_id, DROP COLUMN IF EXISTS site_id,
  DROP COLUMN IF EXISTS feeder_id, DROP COLUMN IF EXISTS customer_id,
  DROP COLUMN IF EXISTS serial, DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS sts_meter_id, DROP COLUMN IF EXISTS sts_supply_group,
  DROP COLUMN IF EXISTS firmware, DROP COLUMN IF EXISTS override_on,
  DROP COLUMN IF EXISTS override_until;
ALTER TABLE payments DROP COLUMN IF EXISTS operator_id,
  DROP COLUMN IF EXISTS customer_id, DROP COLUMN IF EXISTS status,
  DROP COLUMN IF EXISTS channel, DROP COLUMN IF EXISTS provider_payload,
  DROP COLUMN IF EXISTS created_at, DROP COLUMN IF EXISTS updated_at;
ALTER TABLE readings DROP COLUMN IF EXISTS received_at,
  DROP COLUMN IF EXISTS power_w, DROP COLUMN IF EXISTS tamper,
  DROP COLUMN IF EXISTS relay_on, DROP COLUMN IF EXISTS schema_version;
ALTER TABLE alerts DROP COLUMN IF EXISTS operator_id, DROP COLUMN IF EXISTS site_id,
  DROP COLUMN IF EXISTS customer_id, DROP COLUMN IF EXISTS assigned_to,
  DROP COLUMN IF EXISTS resolution_note, DROP COLUMN IF EXISTS severity;
"""


def upgrade():
    op.execute(UP)


def downgrade():
    op.execute(DOWN)
