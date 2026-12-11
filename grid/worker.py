import asyncio
import logging
import signal

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .config import DATABASE_URL
from .detection import scan

log = logging.getLogger(__name__)


def check_grid(pool):
    with pool.connection() as db:
        scan(db)


async def detection_loop(pool):
    while True:
        await asyncio.sleep(5)
        try:
            await asyncio.to_thread(check_grid, pool)
        except Exception:
            log.exception("Grid detection failed")


def main():
    logging.basicConfig(level=logging.INFO)
    pool = ConnectionPool(DATABASE_URL, kwargs={"row_factory": dict_row}, open=False)
    pool.open(wait=True)
    loop = asyncio.new_event_loop()
    task = loop.create_task(detection_loop(pool))
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, task.cancel)
    log.info("Detection worker running")
    try:
        loop.run_until_complete(task)
    except asyncio.CancelledError:
        pass
    finally:
        pool.close()


if __name__ == "__main__":
    main()
