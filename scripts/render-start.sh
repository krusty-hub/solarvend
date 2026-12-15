#!/bin/sh
# Render demo start: migrate and seed, run the MQTT broker and the
# demo simulator beside the API in one container. The broker only
# listens on localhost; real hardware deployments should point
# MQTT_HOST at a managed broker instead.
set -e

python -m grid.setup --demo

mosquitto -c .local/mosquitto.conf -d

python -m grid.simulator --count 20 --interval 5 &

exec python -m uvicorn grid.api:app --host 0.0.0.0 --port "${PORT:-8000}"
