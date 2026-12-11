import asyncio
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import DATABASE_URL, PAYSTACK_SECRET, RUN_DETECTION, RUN_INGEST, config
from .ingest import start_mqtt
from .routes import router
from .worker import detection_loop

log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app):
    if PAYSTACK_SECRET and not PAYSTACK_SECRET.startswith("sk_test_"):
        raise RuntimeError("PAYSTACK_TEST_SECRET must be a Paystack test key")
    app.state.config = config()
    pool = app.state.pool = ConnectionPool(
        DATABASE_URL, kwargs={"row_factory": dict_row}, open=False
    )
    pool.open(wait=True)
    # The API always owns a publish-capable MQTT client so top-ups can
    # send relay commands immediately. Telemetry subscription stays in
    # this process for local runs, or moves to grid.ingest under Compose.
    client, publisher = start_mqtt(pool, app.state.config, subscribe=RUN_INGEST)
    app.state.mqtt_client = client
    app.state.relay = publisher
    detector = asyncio.create_task(detection_loop(pool)) if RUN_DETECTION else None
    try:
        yield
    finally:
        if detector is not None:
            detector.cancel()
        client.disconnect()
        client.loop_stop()
        pool.close()


app = FastAPI(title="SolarVend", lifespan=lifespan)
app.include_router(router)
