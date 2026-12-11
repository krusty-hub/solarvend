# SolarVend device contract v1

Versioned MQTT contract between meters or site gateways and SolarVend.
The simulator is the reference implementation for the demo tenant.
Real hardware integrates behind this contract, the cloud does not change.

## Topics

- Meter telemetry: `grid/{operator_id}/{site_id}/meter/{meter_id}/telemetry`
- Meter ack: `grid/{operator_id}/{site_id}/meter/{meter_id}/ack`
- Meter command: `grid/{operator_id}/{site_id}/meter/{meter_id}/cmd`
- Site telemetry: `grid/{operator_id}/{site_id}/site/telemetry`

Legacy demo topic `grid/demo/meter/{meter_id}/...` is accepted for the
local simulator only. Production uses TLS on port 8883, plaintext 1883
stays inside the Compose network. Broker ACLs restrict each device to
its own topics.

## Meter telemetry payload

JSON, signed. Required: `schema_version` (1), `seq` (monotonic per
meter), `ts` (ISO 8601 with timezone), `wh` (cumulative Wh register),
`mv`, `ma`, `relay_version` (last command version applied).
Optional: `power_w`, `tamper`, `relay_on`, `counter_reset`, `firmware`,
`signal_dbm`.

Billing always comes from cumulative register deltas, never from
summing instantaneous power.

## Site telemetry payload

JSON, signed with the site gateway credential (a feeder meter
credential at the site, or the demo site key). Fields:
`schema_version`, `seq`, `ts`, `pv_w`, `pv_wh`, `battery_soc`,
`battery_mv`, `inverter_status`, `load_w`, `diesel_seconds`.

## Signing

`sig` is HMAC-SHA256 hex over the canonical JSON of the payload without
`sig`: keys sorted, separators `,` and `:`, ASCII. Each meter has its
own HMAC key, issued once at provisioning, stored encrypted at rest,
rotatable and revocable. The MQTT password is a separate credential,
stored hashed. Compromise of one meter does not affect others.

## Ingest rules

- Signature verified, schema validated, unknown or revoked credentials
  dropped.
- Device clock skew beyond `MAX_CLOCK_SKEW_SECONDS` (default 900) is
  not trusted for pricing, receive time is used.
- Duplicates ignored by (meter, seq). Billing advances across
  contiguous sequences only.
- A sequence gap is held, then skipped after `GAP_SKIP_SECONDS`
  (default 3600) with an audit entry, pricing the register difference.
  Billing never stalls forever on a lost reading.
- A counter going backwards is a counter reset event: new baseline, no
  charge for the unknown interval, event recorded.
- Ack is published after database commit. Devices buffer offline and
  replay in order.

## Commands

Relay command payload: `{"on": 0|1, "version": n, "sig": "..."}`,
signed with the meter HMAC key, retained, QoS 1. Published immediately
on balance change (top-up, agent sale, adjustment, refund, override),
not only on telemetry. Devices apply only versions newer than the last
applied and report `relay_version` in telemetry, so desired versus
confirmed state is visible in the UI.

Disconnect policy is server side: grace credit, friendly hours, manual
override with reason and audit. A gateway for dumb meters must enforce
the last known disconnect and load limit locally while offline.

## Provisioning

Operator creates the meter in the UI, then provisions it. Credentials
are shown exactly once. Rotation revokes the old credential. Revocation
stops telemetry acceptance immediately.

## Product boundary

Cloud credit wallet plus remote disconnect. No STS token generation:
certified STS vending needs licensed keys from a meter manufacturer or
vending provider. STS meter id and supply group fields are stored for a
later partner integration.
