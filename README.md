# SolarVend

Prepaid billing and monitoring platform for solar mini-grids. Smart meter
telemetry over MQTT, an exact-money wallet ledger, Paystack top-ups,
remote disconnect and reconnect, and feeder loss alerts.
FastAPI, PostgreSQL, Mosquitto, React.

## Honest status

SolarVend is in Phase 0 hardening on the way to a pilot-ready MVP.
What is real today, and what is not, stated plainly:

Real and kept:

- Exact billing core. Balances are integers in thousandths of a kobo,
  usage debits come from cumulative Wh register deltas, and ledger
  references make duplicate readings and duplicate payments credit or
  debit exactly once.
- Per-meter HMAC signed telemetry, Mosquitto ACLs per meter, offline
  buffering with acknowledgement after database commit, signed and
  versioned relay commands, published immediately on top-up and
  retained for reconnecting meters.
- Feeder energy balance theft detection with a two-window false
  positive guard, plus feeder fault and meter offline alerts.
- Paystack webhook verification (signature, amount, currency) in test
  mode, crediting through the same idempotent ledger path.
- Alembic migrations, Docker Compose stack, and CI with a real
  PostgreSQL test database.

Simulated or demo only, not production:

- Devices. The only meter sources are the Python simulator fleet and a
  Wokwi ESP32 sketch sending fixed values. No real meter, inverter,
  battery, or solar generation telemetry is integrated yet.
- Identity. Four shared role passwords and one hardcoded customer
  meter (M001). No user accounts, no multi-tenancy yet.
- Money. Local test payments credit free, Paystack is test keys only.
  Virtual accounts, agent cash vending, refunds, and reconciliation
  are Phase 1 roadmap, not built yet.
- Deployment. The Compose stack runs the full system, but broker TLS,
  backups, and a production runbook are Phase 1 work. Do not expose
  the demo seed to the internet.

Product boundary: SolarVend uses a cloud credit wallet plus remote
disconnect. It does not generate STS prepaid tokens. Certified STS
vending needs licensed vending keys from a meter manufacturer or
vending provider, so STS is a later partner integration, not a claim
this repo makes today.

## Roadmap

- Phase 0 (current): module split, migrations, Compose, CI, licence,
  honest docs, relay publish on balance change, clock skew bound.
- Phase 1 (MVP): real users and tenancy, customer, meter, and agent
  registry, double-entry ledger, Paystack live with virtual accounts,
  agent cash vending, site telemetry model (PV, battery, inverter),
  SMS alerts, VPS deployment with TLS and backups.
- Phase 2 (V1): pilot feedback hardening, OTP login, second payment
  provider, reporting pack.
- Phase 3 (hardware): site gateway (Modbus, SunSpec), real meter path
  behind the same MQTT device contract.

## Architecture

| Service | Job |
|---|---|
| web (Caddy) | HTTPS, serves the built React frontend, proxies `/api` |
| api | FastAPI HTTP API, publishes relay commands on balance change |
| ingest | MQTT telemetry subscriber, validation, billing ingest, acks |
| worker | Detection loop (feeder fault, offline, suspected theft) |
| broker | Mosquitto, per-meter credentials and ACLs |
| db | PostgreSQL 16 |
| simulator | Virtual meter fleet, Compose profile, demo only |

Backend modules: `grid/routes.py` (HTTP), `grid/ingest.py` (MQTT in),
`grid/billing.py` (money core), `grid/detection.py`, `grid/auth.py`,
`grid/payments.py`, `grid/relay.py` (MQTT commands out),
`grid/config.py`, `grid/models.py`, `grid/worker.py`.

Local non-Docker runs keep ingest and detection inside the API process
(Honcho, Procfile). Compose sets `SOLARVEND_RUN_INGEST=0` and
`SOLARVEND_RUN_DETECTION=0` on the API and runs dedicated services.

## Run with Docker Compose

```sh
cp .env.example .env
docker compose up -d db broker
docker compose run --rm api python -m grid.setup   # demo seed, prints role passwords
docker compose up --build
docker compose --profile simulator up simulator    # optional demo fleet
```

Open http://localhost:8080. `grid.setup` seeds 100 demo customer meters,
10 feeders, and opening credit, and writes `.local/config.json` plus
broker credentials. That seed is demo only.

## Run natively

Install Python 3.11+, Node 22.12+, PostgreSQL 15+, Mosquitto 2
(including `mosquitto_passwd`), and Make.

```sh
createdb solar_grid
export DATABASE_URL=postgresql://localhost/solar_grid
make setup
make dev
```

Open http://127.0.0.1:5173. Broker on loopback 18883, API on 8000.
Use `make dev PROCESSES='broker api web'` plus
`.venv/bin/python -m grid.simulator --count 5` for a five-meter demo.

Demo scenarios: write `.local/scenario.json`, for example
`{"offline_meter":"M002","fault_feeder":"F02","theft_feeder":"F03"}`,
and remove the file to return to normal. `{"buffer_only":true}` pauses
publishes while readings buffer in SQLite, then replays on removal.

## Database migrations

Alembic owns the schema. `grid/schema.sql` is kept only as the baseline
reference the first migration was generated from.

```sh
alembic upgrade head     # fresh database
alembic stamp head       # existing database created by the old schema file
alembic downgrade base   # drop everything (destructive)
```

`grid.setup` detects a pre-Alembic database and stamps it automatically.

## Environment variables

See `.env.example`. Key ones: `DATABASE_URL`, `MQTT_HOST`, `MQTT_PORT`,
`PAYSTACK_TEST_SECRET` (test key only, empty means local test credit),
`MAX_CLOCK_SKEW_SECONDS` (device timestamps beyond this bound price at
server receive time, default 900), `DOMAIN` and `WEB_PORT` for Compose.

## Payments

Default local test payment credits M001 with no external account. For
Paystack test checkout, set `PAYSTACK_TEST_SECRET` to a `sk_test_` key.
Paystack must reach `/api/webhooks/paystack` for credit to land. The
webhook validates signature, reference, amount, and currency, and
repeated events credit once. Live keys are refused in Phase 0.

## Tests

```sh
python -m unittest discover -s tests -v
TEST_DATABASE_URL=postgresql://localhost/solar_grid_test \
  python -m unittest discover -s tests -v
npm --prefix frontend run build
```

CI runs lint, migration up/down/up, the full test suite against a
PostgreSQL service (database test included, not skipped), the frontend
build, and compose validation.

## Wokwi ESP32

The optional `W001` meter is seeded by setup, which also writes its key
to `wokwi/grid_meter/secrets.h` (gitignored). Compile with Arduino CLI
and the ESP32 core, PubSubClient, and ArduinoJson 7:

```sh
arduino-cli compile --fqbn esp32:esp32:esp32 --output-dir wokwi/build wokwi/grid_meter
```

The sketch sends fixed values and has no sensor or relay pin yet. It is
a firmware test harness, not a real meter.

## Docs

- `docs/validation.md`: what was tested, what is synthetic, what is pending.
- `docs/archive/`: the original software-only build plan, kept for history.
- `SECURITY.md`: vulnerability reporting.

## Licence

All rights reserved, source visible for evaluation. See `LICENSE`.
