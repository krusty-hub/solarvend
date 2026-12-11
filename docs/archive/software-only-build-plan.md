# Solar Mini-Grid Monitoring & Prepaid Billing — Software-Only Build Plan

A phone/laptop-only implementation plan for PRD 3. No physical ESP32 fleet, no soldering — a realistic meter simulator plays the role of hardware, and one emulated ESP32 (via Wokwi) satisfies the "at least one real or emulated device" rule.

## 1. Scope decision

Everything that would normally live on hardware moves into software:

| Hardware in the original PRD | Software-only replacement |
| --- | --- |
| 100 ESP32 meters | A Python/Node meter-simulator process spawning 100 virtual meters as async tasks |
| 1 required real/emulated ESP32 | Wokwi (browser-based ESP32 simulator, free) running MicroPython or Arduino C, publishing over Wi-Fi to your MQTT broker |
| Physical transformer sensor | A simulated "feeder meter" — same code path as a customer meter, just upstream in the topology |
| Field technician app | A simple web view (ticket list) — no native mobile app needed |

Everything else in the PRD (billing correctness, fault vs. theft detection, offline tolerance, security) is pure software and judged the same way whether the data comes from silicon or a simulator.

## 2. User roles & flows

- **Customer** — logs into a web/PWA dashboard, buys credit (test-mode payment), sees live usage and balance, gets low-credit and outage alerts.
- **Operator** — sees the grid topology map/list, live meter health, open alerts, drills into any meter's time series.
- **Technician** — sees fault tickets assigned by the alerting engine, marks them resolved.
- **Admin** — sets tariffs (including time-of-day rates), manages meter registry, views theft-detection reports.

## 3. High-level architecture

```
 ┌───────────────────────────┐
 │ Meter Simulator (laptop) │ 100 virtual meters + 1 Wokwi ESP32
 │ - per-meter sequence IDs │
 │ - local buffer (offline) │
 └─────────────┬─────────────┘
 │ MQTT (TLS, per-device creds)
 ▼
 ┌───────────────────────────┐
 │ MQTT Broker (Mosquitto) │ topic design, ACLs, client-cert auth
 └─────────────┬─────────────┘
 ▼
 ┌───────────────────────────┐
 │ Ingestion Service │ validates signature, dedups, reorders,
 │ (Node.js or Python) │ writes readings, triggers rules engine
 └──────┬─────────────┬──────┘
 │ │
 ▼ ▼
 ┌───────────────┐ ┌─────────────────────┐
 │ TimescaleDB │ │ Rules / Detection │ fault vs theft vs dead-meter
 │ (hypertables) │ │ Engine │ energy-balance + heartbeat checks
 └───────┬───────┘ └──────────┬──────────┘
 │ │
 ▼ ▼
 ┌───────────────────┐ ┌───────────────────┐
 │ Billing Engine │ │ Alerts / Tickets │ → Technician queue, Customer push
 │ (ledger, tokens, │ └───────────────────┘
 │ cutoff commands) │
 └─────────┬──────────┘
 │ MQTT (cutoff/resume cmd)
 ▼
 back to Meter Simulator (cuts the virtual relay)

 ┌───────────────────────────┐
 │ API Layer (REST/GraphQL) │ — customer/operator/admin apps talk here only
 └─────────────┬─────────────┘
 ▼
 ┌───────────────────────────┐
 │ Dashboard (Grafana + a │ live per-meter & grid-wide views
 │ thin custom web app) │ customer portal, admin tariff UI
 └───────────────────────────┘
```

## 4. Core components & suggested tech

| Component | Tool | Why |
| --- | --- | --- |
| Meter simulator | Python (`asyncio` + `paho-mqtt`) | Easiest to run 100 concurrent lightweight "devices" with realistic jitter, noise, and buffering on one laptop |
| Emulated hardware proof | Wokwi ESP32 (MicroPython or Arduino) | Free, browser-based, publishes real MQTT over simulated Wi-Fi — satisfies the "one real/emulated device" rule with zero hardware spend |
| Message broker | Mosquitto (Docker) | Lightweight, TLS + per-client cert auth supported, easy to run with 100+ clients |
| Ingestion/backend | Node.js (Fastify) or Python (FastAPI) | Either is fine; pick what you're fastest in — you'll be defending design decisions live |
| Time-series store | TimescaleDB (Postgres extension) | Relational joins between readings, tariffs, and billing ledger in one DB engine — avoids running two databases. InfluxDB is the alternative if you want pure TSDB and are comfortable with Flux/InfluxQL |
| Dashboard | Grafana (meter/grid views) + a small Next.js or plain React app (customer/admin actions Grafana can't do) | Grafana gets you a live dashboard fast; the custom app handles buy-credit, tariff edits, ticket resolution |
| Payments | Paystack or Flutterwave **test mode** | Both have sandbox keys and webhooks; no real money per ground rules |
| Containerization | Docker Compose | One `docker-compose up` brings up broker + DB + backend + Grafana locally or on a single small cloud VM |
| Auth | mTLS or per-device signed JWT for meters; standard JWT + bcrypt for human users | Prevents a fake meter from publishing or buying credit |

Everything above runs on a laptop via Docker Compose; for a public demo link, the same compose file deploys to one small VM (Railway, Render, or a $5 DigitalOcean droplet) — nothing requires physical infrastructure.

## 5. Data model (sketch)

```
meters(meter_id PK, grid_id, feeder_id, type[customer|feeder], pubkey, status)
readings(meter_id, ts, seq_no, voltage, current, energy_cum, PRIMARY KEY(meter_id, seq_no))
 -- energy_cum is a monotonically increasing counter, like a real meter's register
tariffs(tariff_id, rate, time_of_day_start, time_of_day_end, effective_from)
ledger(ledger_id PK, customer_id, meter_id, type[purchase|consumption|token_issued],
 amount, balance_after, idempotency_key UNIQUE, created_at)
tokens(token_id PK, meter_id, amount_kwh, issued_at, redeemed_at)
alerts(alert_id PK, meter_id, type[fault|theft|dead], opened_at, resolved_at, ticket_owner)
```

Key design point: `readings` is keyed on `(meter_id, seq_no)`, not `(meter_id, ts)`. A monotonic sequence number from each simulated/emulated meter makes duplicate and out-of-order detection a plain upsert — re-sending `seq_no=482` twice is a no-op, and `seq_no` arriving after `seq_no+3` just back-fills a gap instead of corrupting the timeline.

## 6. MQTT topic & message design

```
grid/{grid_id}/meter/{meter_id}/telemetry → {seq_no, ts, voltage, current, energy_cum, sig}
grid/{grid_id}/meter/{meter_id}/status → {online: bool, buffered_count}
grid/{grid_id}/meter/{meter_id}/cmd → {action: "cutoff"|"resume"|"set_token"}
```

- `sig` is an HMAC or Ed25519 signature over the payload using a per-meter secret/keypair provisioned at "install" time — this is what stops a fake meter from reporting or redeeming tokens.
- QoS 1 (at-least-once) on telemetry; the `seq_no` + DB primary key handles the resulting duplicates, which is simpler than relying on MQTT QoS 2 alone.

## 7. Offline tolerance (buffering)

Each simulated meter keeps a small local ring buffer (SQLite file or in-memory deque capped at, say, 2000 readings). On a simulated disconnect:

1. Readings keep incrementing `energy_cum` and get appended to the buffer instead of published.
2. On reconnect, the meter replays the buffer **in seq\_no order**, oldest first.
3. Ingestion's `(meter_id, seq_no)` primary key makes replays idempotent even if the same batch is sent twice (e.g., ack lost after a second disconnect mid-replay).

This one mechanism (monotonic seq\_no + idempotent upsert) is what makes both "offline-tolerant meters" and "no double billing" hold at the same time — worth stating explicitly in your design-decisions writeup, since it's exactly the kind of thing reviewers probe.

## 8. Billing engine

- **Purchase:** customer pays via Paystack/Flutterwave test mode → webhook hits backend → backend writes a `ledger` row with a unique `idempotency_key` derived from the provider's transaction ID (so a retried webhook can't double-credit) → issues a signed prepaid **token** (amount of kWh) → publishes `set_token` command to the meter.
- **Consumption:** ingestion computes `Δenergy = energy_cum_now − energy_cum_last` per reading, deducts from the meter's running credit balance, and writes a `consumption` ledger row — also idempotent via `(meter_id, seq_no)` as the dedup key, so a replayed reading can't be billed twice.
- **Cutoff:** when balance hits zero, backend publishes `cmd: cutoff`; the simulator/emulated meter flips a virtual relay flag and stops reporting positive consumption (or reports zero current) until a new token arrives.
- **Time-of-day tariffs:** the rate used for a given `Δenergy` is resolved from `tariffs` using the reading's timestamp, not the processing timestamp — important for late/out-of-order readings.

## 9. Fault vs. theft vs. dead-meter detection

This is the "hard part" the brief flags, so give it a deliberate design:

| Signal | Likely cause |
| --- | --- |
| One meter stops publishing, neighbors on the same feeder are fine | **Dead meter / local fault** |
| Whole feeder (all meters downstream of one feeder meter) stops together | **Line fault upstream** |
| Feeder meter's energy delivered > sum of its customer meters' energy consumed, sustained over a window | **Suspected theft** (unmetered tap) |
| Sudden voltage spike/drop across multiple meters on a feeder simultaneously | **Line fault**, not a meter problem |
| Single meter's voltage/current pattern diverges statistically from its own history (z-score) with no feeder-level event | **Meter fault or tamper**, not line-wide |

Implementation: a small rules/scoring service that runs on each ingested batch, grouped by feeder, comparing feeder-level energy balance against the sum of child meters over a rolling window (handles the fact that readings arrive async and slightly out of sync). Document your chosen threshold and the test set you build to report accuracy — the brief explicitly asks for this.

## 10. Security notes

- Per-meter keypair or HMAC secret, provisioned once, never transmitted — this is what makes "fake meter can't report or buy credit" true even with zero physical hardware.
- Mosquitto ACLs: a meter's credentials can only publish to its own `grid/.../meter/{its_id}/...` topics and subscribe to its own `cmd` topic — compromising one simulated meter's secret doesn't expose others.
- Human users: JWT + refresh tokens, role claims (customer/operator/technician/admin) checked at the API layer.

## 11. Local dev environment (Docker Compose)

```
services: mosquitto, timescaledb, backend, grafana
```

One `docker-compose up`, then run the Python meter-simulator script against `localhost:1883`, and separately open the Wokwi project in a browser pointed at the same broker (use a public broker bridge or ngrok/Cloudflare Tunnel if Wokwi needs to reach your local Mosquitto over the internet).

## 12. Build phases

1. **Week 1 — plumbing:** Docker Compose stack up; meter simulator publishing fake readings for 5 meters; ingestion writing to TimescaleDB; basic Grafana panel.
2. **Week 2 — scale + resilience:** scale simulator to 100 meters; add seq\_no/offline buffering/replay; add signing + ACLs.
3. **Week 3 — billing:** ledger, tokens, cutoff/resume loop, Paystack/Flutterwave test-mode webhook, tariff engine with time-of-day rates.
4. **Week 4 — detection + polish:** fault/theft rules engine, alert → ticket flow, Wokwi ESP32 device, architecture diagram, README, billing-correctness test report, fault-detection evaluation writeup.

## 13. Mapping to success criteria

| PRD success criterion | How this plan satisfies it |
| --- | --- |
| 100 simulated meters @ 5s, no data loss | seq\_no primary key + buffered replay; load-test by killing/restarting the simulator mid-run |
| Correct fault vs. theft classification with reported accuracy | Section 9's rules engine + a hand-built test set of injected scenarios (kill a meter, kill a feeder, inflate one meter's reported-vs-actual gap) |
| Replays/duplicates never double-bill | `(meter_id, seq_no)` dedup key on both `readings` and `ledger` idempotency keys |

## 14. Deliverables checklist

- [ ] GitHub repo (simulator, backend, Compose file, Wokwi project link)
- [ ] README with setup steps (this plan's Section 11, turned into copy-paste commands)
- [ ] Architecture diagram (Section 3, cleaned up as an image)
- [ ] Billing-correctness test report (replay/duplicate test cases + results)
- [ ] Fault-detection evaluation (your test set + accuracy numbers)
- [ ] Short live-review notes on every design decision above, since you must be able to defend them
