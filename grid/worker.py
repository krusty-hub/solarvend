"""Background worker: detection, gap skip, daily charges, low balance
SMS, rollups, reconciliation. Plain loop, Postgres is the queue."""
import asyncio
import logging
import signal
from datetime import date

from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool

from .billing import apply_daily_charges, skip_stale_gaps
from .config import DATABASE_URL, GAP_SKIP_SECONDS
from .detection import scan
from .notifications import send_sms
from .payments import reconcile

log = logging.getLogger(__name__)


def build_rollups(db):
    for period, trunc in (("hour", "hour"), ("day", "day")):
        db.execute(
            f"""INSERT INTO reading_rollups(meter_id,period,bucket,wh_delta,samples)
                SELECT meter_id, %s, date_trunc('{trunc}', recorded_at),
                       greatest(max(wh)-min(wh),0), count(*)
                FROM readings WHERE recorded_at >= now()-interval '2 days'
                GROUP BY meter_id, date_trunc('{trunc}', recorded_at)
                ON CONFLICT (meter_id,period,bucket) DO UPDATE
                  SET wh_delta=EXCLUDED.wh_delta, samples=EXCLUDED.samples""",
            (period,),
        )


def low_balance_sms(db):
    rows = db.execute(
        """SELECT c.id, c.phone, c.operator_id, m.balance
           FROM customers c JOIN meters m ON m.customer_id=c.id
           WHERE c.status='active' AND c.phone <> '' AND m.kind='customer'
             AND m.balance < 50000000"""
    ).fetchall()
    sent = 0
    for row in rows:
        already = db.execute(
            """SELECT 1 FROM notifications WHERE recipient=%s
                 AND template='low_balance' AND created_at::date=current_date""",
            (row["phone"],),
        ).fetchone()
        if already:
            continue
        balance_ngn = row["balance"] / 100000
        send_sms(db, row["phone"], "low_balance",
                 f"SolarVend: your electricity balance is low "
                 f"(about NGN {balance_ngn:,.0f}). Please top up to stay connected.",
                 operator_id=row["operator_id"])
        sent += 1
    return sent


def run_once(pool, today=None):
    today = today or date.today()
    with pool.connection() as db:
        scan(db)
        skip_stale_gaps(db, GAP_SKIP_SECONDS)
        apply_daily_charges(db, today)
        build_rollups(db)
        low_balance_sms(db)
        already = db.execute(
            "SELECT 1 FROM reconciliation_runs WHERE run_date=%s", (today,)
        ).fetchone()
        if not already:
            reconcile(db, run_date=today)


async def worker_loop(pool, interval=60):
    while True:
        try:
            await asyncio.to_thread(run_once, pool)
        except Exception:
            log.exception("Worker run failed")
        await asyncio.sleep(interval)


# Phase 0 name kept for api lifespan compatibility.
detection_loop = worker_loop


def main():
    logging.basicConfig(level=logging.INFO)
    pool = ConnectionPool(DATABASE_URL, kwargs={"row_factory": dict_row})
    pool.open(wait=True)
    loop = asyncio.new_event_loop()
    task = loop.create_task(worker_loop(pool))
    for sig in (signal.SIGTERM, signal.SIGINT):
        loop.add_signal_handler(sig, task.cancel)
    log.info("Worker running")
    try:
        loop.run_until_complete(task)
    except asyncio.CancelledError:
        pass
    finally:
        pool.close()


if __name__ == "__main__":
    main()
