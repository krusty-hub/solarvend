# Security policy

SolarVend moves money and controls power supply, so security reports are
taken seriously.

## Reporting a vulnerability

Please report privately through GitHub: open the repository Security tab
and choose "Report a vulnerability", or contact the maintainer
(@krusty-hub) on GitHub. Do not open a public issue for a security flaw,
and do not test against any deployment you do not own.

Include what you found, how to reproduce it, and the impact you believe
it has. You should get an acknowledgement within a few days.

## Scope notes

- The local demo seed (shared role passwords, simulator fleet, local
  test payments) is demo only and must never be exposed to the internet.
- Production hardening (real accounts, TLS MQTT, credential rotation)
  is tracked in the project roadmap in the README.
