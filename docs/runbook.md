# SolarVend operator runbook

## First deployment

1. Copy `.env.example` to `.env`, set strong `POSTGRES_PASSWORD`,
   `DEVICE_KEY_ENCRYPTION_KEY` (Fernet key), `DOMAIN`, `APP_BASE_URL`,
   `SOLARVEND_ENV=production`, `SESSION_COOKIE_SECURE=1`.
2. `docker compose up -d db broker`, then
   `docker compose run --rm api alembic upgrade head`.
3. Bootstrap the first platform admin, no default password exists:
   `docker compose run --rm -e SOLARVEND_ADMIN_PASSWORD=... api python -m grid.bootstrap --email you@example.com`
4. `docker compose up -d --build`. Sign in, create the operator, site,
   feeders, tariff plan, customers, meters. Provision each meter and
   copy credentials once into the device or gateway.
5. Demo data is separate and flagged: `python -m grid.setup --demo`
   refuses to run in production. Never seed demo on a pilot server.

## External gates before real money

- Paystack live keys need a registered business and compliance
  documents. Dedicated Virtual Accounts must be enabled on the
  Paystack account. Until then checkout and virtual accounts return an
  honest unavailable state, no fake account numbers.
- Termii SMS needs an API key and approved sender ID. Until then low
  balance notifications log as unconfigured, never as sent.
- SMTP for invites and password reset. Invite tokens are also shown
  once to the inviting admin for manual delivery.
- A VPS and domain for HTTPS and MQTT TLS certificates.

## Daily operations

- Dashboard: fleet online, sales today, open alerts, site health.
- Alerts: assign, resolve with a note. Feeder fault and tamper are
  critical. Low balance alerts clear on top-up.
- Agent float: fund before sales, agent cash top-ups debit float and
  post commission. Reconcile agent cash against float movements daily.
- Reconciliation: worker runs daily, mismatches land in
  reconciliation_mismatches. Also runnable from the API by accountants.

## Incidents

Meter offline: check site power and gateway first, then broker
credentials. One meter offline while feeder mates report is a device
or local wiring issue. All meters on a feeder offline is feeder fault.

Payment not credited: find the payment reference, check
webhook_events for delivery and result, then use customer top-up verify
as fallback. Credits are idempotent, retrying is safe. Never edit
ledger rows, use adjustments with approval or refunds.

Webhook backlog: check api logs and webhook_events rows with no
processed_at. Paystack retries deliveries. Signature failures mean the
secret key in env does not match the Paystack dashboard.

Broker down: meters buffer and replay. Restart broker, confirm ingest
resubscribes, watch readings catch up. Relay commands are retained, so
meters get the latest desired state on reconnect.

Credential leak: revoke the meter credential in the UI, rotate, update
the device. Rotate DEVICE_KEY_ENCRYPTION_KEY only with a re-encryption
plan, existing device keys are encrypted with it.

Database restore: stop api, ingest, worker. Run
`CONFIRM_RESTORE=1 scripts/restore.sh backups/<file>.dump`, start
services, check /ready, dashboard totals, and one customer statement.
Test this quarterly on a scratch server, an untested backup is a hope.

## Backups

`scripts/backup.sh` writes a timestamped custom-format pg_dump to
BACKUP_DIR (default ./backups). Schedule daily with cron, copy off the
server, keep at least 14 days. CI tests dump and restore round trip
against PostgreSQL on every change.
