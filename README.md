# SolarVend

Prepaid billing and monitoring platform for solar mini-grids. Smart meter
telemetry over MQTT, an exact-money wallet ledger, Paystack top-ups,
remote disconnect and reconnect, and feeder loss alerts.
FastAPI, PostgreSQL, Mosquitto, React.

## Honest status

Phase 1 MVP is built for one pilot operator. What is real, and what is
still gated on outside parties, stated plainly:

Real now:

- Identity and tenancy. Argon2id passwords, server sessions, RBAC
  (platform admin, operator admin, accountant, technician, agent,
  customer), operator scoping on every query, invites, password reset.
  No shared role passwords, no hardcoded customer.
- Registry. Operators, sites, feeders, customers, meters, agents,
  meter assignment history, CSV import with error report, device
  provisioning with one-time credential display, rotation, revocation.
- Money. Double-entry ledger (accounts, entries, postings that sum to
  zero), exact integer subunits, versioned tariff plans with lifeline
  block, daily service charge, peak window as data, grace credit,
  friendly hours, manual override with reason and audit, agent float
  and cash top-up with commission, adjustments with approval,
  refunds as compensating entries, reconciliation.
- Payments. Paystack checkout and webhook crediting exactly once with
  raw event storage and verify fallback, Dedicated Virtual Account
  integration, payment lifecycle. Local free credit exists only inside
  the flagged demo tenant and is impossible for production tenants.
- Telemetry. Versioned device contract (docs/device-contract.md),
  HMAC signed meter and site telemetry (PV, battery, inverter),
  sequence gap skip with audit, counter reset events, hourly and daily
  rollups, paginated APIs, alert rules with assignment and resolution,
  SMS via Termii interface with honest unconfigured state.
- Deployment readiness. Docker Compose with Caddy HTTPS, Mosquitto TLS
  listener, health checks, structured logs, backup and restore scripts
  tested in CI, operator runbook (docs/runbook.md).

External gates, not code gaps:

- Paystack live mode needs a registered business and compliance
  documents, Dedicated Virtual Accounts must be enabled on the account.
  Until then test keys only, virtual accounts report unavailable.
- Termii SMS needs an approved sender ID. SMTP needs a mail account.
- No VPS or domain yet, so no production deployment has run. Compose
  is validated in CI, first real boot happens on the pilot server.
- Hardware. Devices are still the simulator fleet (demo tenant only)
  and a Wokwi sketch. Real meters and inverters integrate in Phase 3
  behind the device contract.

Product boundary: cloud credit wallet plus remote disconnect. SolarVend
does not generate STS prepaid tokens. Certified STS vending needs
licensed keys from a meter manufacturer or vending provider, so STS is
a later partner integration. STS metadata fields are stored.

## Roadmap

- Phase 0: done, hardening, migrations, Compose, CI.
- Phase 1: this MVP, pilot-ready pending external gates above.
- Phase 2: pilot feedback, OTP login, second payment provider, reports.
- Phase 3: hardware gateway (Modbus, SunSpec), real meter path.

## Architecture

| Service | Job |
|---|---|
| web (Caddy) | HTTPS, serves built React frontend, proxies `/api` |
| api | FastAPI HTTP API, publishes relay commands on balance change |
| ingest | MQTT telemetry subscriber, validation, billing, acks |
| worker | Detection, gap skip, daily charges, SMS, rollups, reconciliation |
| broker | Mosquitto, TLS 8883 for devices, internal 1883, per-device ACLs |
| db | PostgreSQL 16 |
| simulator | Virtual fleet plus site health, Compose profile, demo only |

Money is integer thousandths of a kobo. Usage debits come from
cumulative Wh register deltas across contiguous sequences. Every money
movement is a balanced double-entry entry with an idempotent reference.

## Run with Docker Compose

```sh
cp .env.example .env
docker compose up -d db broker
docker compose run --rm api alembic upgrade head
docker compose run --rm -e SOLARVEND_ADMIN_PASSWORD='choose-a-strong-one' \
  api python -m grid.bootstrap --email you@example.com
docker compose up -d --build
```

Open http://localhost:8080, sign in as platform admin, create the
operator, site, tariff, customers, and meters in the UI.

Demo tenant, local only, never production:

```sh
docker compose run --rm api python -m grid.setup --demo
docker compose --profile simulator up simulator
```

Demo seed prints demo user passwords once and flags the operator
`is_demo`. Free local top-up works only for that tenant.

## Run natively

Install Python 3.11+, Node 22.12+, PostgreSQL 15+, Mosquitto 2
(including `mosquitto_passwd`), and Make.

```sh
createdb solar_grid
export DATABASE_URL=postgresql://solarvend:solarvend@127.0.0.1:5432/solar_grid
make setup        # venv, deps, demo seed
make dev
```

Open http://127.0.0.1:5173. For a non-demo native run, use
`.venv/bin/alembic upgrade head` plus `grid.bootstrap` instead of the
demo seed.

## Configuration

See `.env.example` for every variable. Key ones: `SOLARVEND_ENV`,
`DEVICE_KEY_ENCRYPTION_KEY` (required in production),
`PAYSTACK_SECRET_KEY` (test in development, live only in production
env), `TERMII_API_KEY` and `TERMII_SENDER_ID`, `SMTP_*`, `DOMAIN`,
`APP_BASE_URL`, `SESSION_COOKIE_SECURE`, `GAP_SKIP_SECONDS`.

## Tests and migrations

```sh
.venv/bin/python -m unittest discover -s tests -v
alembic upgrade head
alembic downgrade base   # tested in CI, up down up
scripts/test_backup_restore.sh   # needs TEST_DATABASE_URL and pg tools
```

CI runs backend tests against real PostgreSQL, frontend build, compose
validation, and the backup restore round trip.

## Docs

- docs/device-contract.md: MQTT contract v1 for meter and gateway makers
- docs/runbook.md: deployment, onboarding, incidents, backups
- docs/validation.md: validation notes
