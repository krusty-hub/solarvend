import json
from urllib.error import URLError
from urllib.request import Request as ProviderRequest, urlopen

from fastapi import HTTPException

from .billing import credit
from .config import PAYSTACK_SECRET


def provider_name():
    return "paystack" if PAYSTACK_SECRET else "local"


def start_checkout(reference, email, kobo):
    payload = json.dumps(
        {"reference": reference, "email": email, "amount": kobo, "currency": "NGN"}
    ).encode()
    request = ProviderRequest(
        "https://api.paystack.co/transaction/initialize",
        data=payload,
        headers={
            "Authorization": f"Bearer {PAYSTACK_SECRET}",
            "Content-Type": "application/json",
        },
    )
    try:
        with urlopen(request, timeout=10) as result:
            return json.load(result)["data"]["authorization_url"]
    except (URLError, TimeoutError, ValueError, KeyError) as error:
        raise HTTPException(502, "Test checkout could not be started") from error


def apply_webhook(pool, data, publisher=None):
    """Credit a verified Paystack charge exactly once, then reconnect.

    Signature verification happens in the route. Amount and currency
    are matched against the stored order here, and the ledger
    reference makes duplicate webhook deliveries credit once.
    """
    credited_meter = None
    with pool.connection() as db:
        row = db.execute(
            "SELECT * FROM payments WHERE reference=%s AND provider='paystack'",
            (data.get("reference"),),
        ).fetchone()
        if row and data.get("currency") == "NGN" and data.get("amount") == row["amount_kobo"]:
            if credit(db, row["reference"], row["meter_id"], row["amount_kobo"]):
                credited_meter = row["meter_id"]
    if credited_meter and publisher is not None:
        publisher.publish_after_commit(pool, credited_meter)
    return credited_meter is not None
