import asyncio
import json
import logging
import os
from contextlib import asynccontextmanager

from fastapi import FastAPI, Request
from fastapi.responses import JSONResponse
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import DATABASE_URL, ENV, RUN_DETECTION, RUN_INGEST, config
from .ingest import start_mqtt
from .registry import router as registry_router
from .routes import router
from .worker import worker_loop

logging.basicConfig(level=logging.INFO,
                    format='{"time":"%(asctime)s","level":"%(levelname)s",'
                           '"logger":"%(name)s","message":"%(message)s"}')
log = logging.getLogger(__name__)


@asynccontextmanager
async def lifespan(app):
    app.state.config = config()
    pool = app.state.pool = ConnectionPool(
        DATABASE_URL, kwargs={"row_factory": dict_row},
        min_size=2, max_size=int(os.environ.get("SOLARVEND_POOL_MAX", "12")),
        timeout=10)
    pool.open(wait=True)
    client, publisher = start_mqtt(pool, app.state.config, subscribe=RUN_INGEST)
    app.state.mqtt_client = client
    app.state.relay = publisher
    worker = asyncio.create_task(worker_loop(pool)) if RUN_DETECTION else None
    log.info("SolarVend API started env=%s", ENV)
    try:
        yield
    finally:
        if worker is not None:
            worker.cancel()
        client.disconnect()
        client.loop_stop()
        pool.close()


app = FastAPI(title="SolarVend", lifespan=lifespan)


@app.middleware("http")
async def csrf_and_logging(request: Request, call_next):
    # Cookie-authenticated mutations must come from our own frontend
    # fetch calls. Webhooks are signature verified and exempt.
    if (request.method in ("POST", "PATCH", "PUT", "DELETE")
            and request.url.path.startswith("/api/")
            and not request.url.path.startswith("/api/webhooks/")
            and request.headers.get("x-requested-with") != "fetch"):
        return JSONResponse({"detail": "Missing X-Requested-With header"},
                            status_code=403)
    response = await call_next(request)
    log.info(json.dumps({"method": request.method, "path": request.url.path,
                         "status": response.status_code}))
    return response


app.include_router(router)
app.include_router(registry_router)
