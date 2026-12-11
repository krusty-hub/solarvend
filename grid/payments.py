"""Payments: Paystack checkout, Dedicated Virtual Accounts, webhook
crediting, refunds, reconciliation. Provider HTTP is injectable for
tests. Unconfigured or unavailable provider states are explicit,
account numbers are never invented.
"""
import json
from urllib.error import HTTPError, URLError
from urllib.request import Request as ProviderRequest, urlopen

from fastapi import HTTPException

from .billing import SUBUNITS_PER_KOBO, credit, update_balance
from .config import PAYSTACK_SECRET
from .features import coming_soon
from .ledger import audit, get_account, post_entry

API = "https://api.paystack.co"


def provider_name():
    return "paystack" if PAYSTACK_SECRET else "local"


class PaystackClient:
    def __init__(self, secret=None, opener=urlopen):
        self.secret = PAYSTACK_SECRET if secret is None else secret
        self.opener = opener

    def call(self, method, path, payload=None):
        if not self.secret:
            raise coming_soon("paystack_checkout")
        data = json.dumps(payload).encode() if payload is not None else None
        request = ProviderRequest(
            API + path, data=data, method=method,
            headers={"Authorization": f"Bearer {self.secret}",
                     "Content-Type": "application/json"},
        )
        try:
            with self.opener(request, timeout=15) as result:
                body = json.load(result)
        except HTTPError as error:
            try:
                body = json.load(error)
            except Exception:
                body = {}
            raise HTTPException(502, body.get("message") or "Paystack request failed") from error
        except (URLError, TimeoutError, ValueError) as error:
            raise HTTPException(502, "Paystack could not be reached") from error
        if not body.get("status"):
            raise HTTPException(502, body.get("message") or "Paystack request failed")
        return body.get("data") or {}

    def initialize_checkout(self, reference, email, kobo, metadata=None):
        data = self.call("POST", "/transaction/initialize", {
            "reference": reference, "email": email, "amount": kobo,
            "currency": "NGN", "metadata": metadata or {},
        })
        return data["authorization_url"]

    def verify(self, reference):
        return self.call("GET", f"/transaction/verify/{reference}")

    def create_customer(self, email, name, phone=""):
        first, _, last = name.partition(" ")
        return self.call("POST", "/customer", {
            "email": email, "first_name": first or name, "last_name": last or "-",
            "phone": phone,
        })

    def create_dedicated_account(self, customer_code):
        return self.call("POST", "/dedicated_account", {
            "customer": customer_code, "preferred_bank": "titan-paystack",
        })


def start_checkout(reference, email, kobo, metadata=None, client=None):
    return (client or PaystackClient()).initialize_checkout(reference, email, kobo, metadata)


def ensure_virtual_account(db, customer, client=None):
    """Create or return the customer Dedicated Virtual Account.
    Graceful unavailable state when Paystack is off or not enabled."""
    existing = db.execute(
        "SELECT * FROM virtual_accounts WHERE customer_id=%s", (customer["id"],)
    ).fetchone()
    if existing and existing["status"] == "active" and existing["account_number"]:
        return existing
    client = client or PaystackClient()
    if not client.secret:
        status, detail = "unavailable", ("Coming soon, Paystack activation "
                                        "in progress")
        return _store_virtual_account(db, customer, status, detail)
    if not customer.get("email"):
        return _store_virtual_account(
            db, customer, "unavailable", "Customer email is required for a virtual account")
    try:
        provider_customer = client.create_customer(
            customer["email"], customer["name"], customer.get("phone") or "")
        account = client.create_dedicated_account(provider_customer["customer_code"])
    except HTTPException as error:
        return _store_virtual_account(db, customer, "unavailable", str(error.detail))
    return _store_virtual_account(
        db, customer, "active", "",
        account_number=account.get("account_number"),
        bank_name=(account.get("bank") or {}).get("name", ""),
        customer_code=provider_customer.get("customer_code", ""),
    )


def _store_virtual_account(db, customer, status, detail, account_number=None,
                           bank_name="", customer_code=""):
    return db.execute(
        """INSERT INTO virtual_accounts(operator_id,customer_id,account_number,bank_name,
             provider_customer_code,status,detail)
           VALUES (%s,%s,%s,%s,%s,%s,%s)
           ON CONFLICT (customer_id) DO UPDATE SET account_number=EXCLUDED.account_number,
             bank_name=EXCLUDED.bank_name, provider_customer_code=EXCLUDED.provider_customer_code,
             status=EXCLUDED.status, detail=EXCLUDED.detail, updated_at=now()
           RETURNING *""",
        (customer["operator_id"], customer["id"], account_number, bank_name,
         customer_code, status, detail),
    ).fetchone()


def _meter_for_customer(db, customer_id):
    return db.execute(
        """SELECT * FROM meters WHERE customer_id=%s AND kind='customer'
             AND status='active' ORDER BY id LIMIT 1""", (customer_id,)
    ).fetchone()


def apply_charge(db, data):
    """Credit a verified charge exactly once. Returns meter_id or None.
    Matches by payment reference, metadata customer, or virtual account."""
    reference = data.get("reference")
    amount = data.get("amount")
    if data.get("currency") not in (None, "NGN") or not isinstance(amount, int) or amount <= 0:
        return None
    payment = None
    if reference:
        payment = db.execute(
            "SELECT * FROM payments WHERE reference=%s AND provider='paystack'",
            (reference,),
        ).fetchone()
    if payment is not None:
        if payment["amount_kobo"] != amount:
            db.execute(
                "UPDATE payments SET status='failed', provider_payload=%s::jsonb, "
                "updated_at=now() WHERE reference=%s",
                (json.dumps(data), reference),
            )
            return None
        meter_id = payment["meter_id"]
        if meter_id is None and payment["customer_id"]:
            meter = _meter_for_customer(db, payment["customer_id"])
            meter_id = meter["id"] if meter else None
    else:
        # Virtual account transfer: identify customer, create payment row.
        customer_id = (data.get("metadata") or {}).get("customer_id")
        account_number = (data.get("authorization") or {}).get(
            "receiver_bank_account_number")
        virtual = None
        if account_number:
            virtual = db.execute(
                "SELECT * FROM virtual_accounts WHERE account_number=%s AND status='active'",
                (account_number,),
            ).fetchone()
        if virtual:
            customer_id = virtual["customer_id"]
        if not customer_id or not reference:
            return None
        meter = _meter_for_customer(db, int(customer_id))
        if meter is None:
            return None
        meter_id = meter["id"]
        db.execute(
            """INSERT INTO payments(reference,meter_id,amount_kobo,provider,operator_id,
                 customer_id,status,channel)
               VALUES (%s,%s,%s,'paystack',%s,%s,'pending','virtual_account')
               ON CONFLICT DO NOTHING""",
            (reference, meter_id, amount, meter["operator_id"], int(customer_id)),
        )
    if meter_id is None:
        return None
    credited = credit(db, reference, meter_id, amount)
    db.execute(
        """UPDATE payments SET status='success', provider_payload=%s::jsonb,
             updated_at=now() WHERE reference=%s""",
        (json.dumps(data), reference),
    )
    return meter_id if credited else None


def apply_webhook(pool, data, publisher=None):
    credited_meter = None
    with pool.connection() as db:
        credited_meter = apply_charge(db, data)
    if credited_meter and publisher is not None:
        publisher.publish_after_commit(pool, credited_meter)
    return credited_meter is not None


def refund_payment(db, reference, reason, user_id=None):
    """Compensating entry, never an edit. Returns meter_id."""
    payment = db.execute(
        "SELECT * FROM payments WHERE reference=%s FOR UPDATE", (reference,)
    ).fetchone()
    if payment is None:
        raise HTTPException(404, "Payment not found")
    if payment["status"] != "success":
        raise HTTPException(409, "Only successful payments can be refunded")
    meter = db.execute(
        "SELECT * FROM meters WHERE id=%s FOR UPDATE", (payment["meter_id"],)
    ).fetchone()
    amount = payment["amount_kobo"] * SUBUNITS_PER_KOBO
    wallet = get_account(db, meter["operator_id"], "customer_wallet",
                         meter["customer_id"] or 0)
    clearing = get_account(db, meter["operator_id"], "payment_clearing", 0)
    posted = post_entry(
        db, f"refund:{reference}", "refund",
        [(wallet["id"], -amount), (clearing["id"], amount)],
        operator_id=meter["operator_id"], memo=reason,
        reversal_of=f"purchase:{reference}", created_by=user_id,
    )
    if posted:
        balance = meter["balance"] - amount
        db.execute(
            """INSERT INTO ledger(reference,meter_id,kind,amount,balance)
               VALUES (%s,%s,'refund',%s,%s) ON CONFLICT DO NOTHING""",
            (f"refund:{reference}", meter["id"], -amount, balance),
        )
        update_balance(db, meter, balance)
    db.execute(
        "UPDATE payments SET status='reversed', updated_at=now() WHERE reference=%s",
        (reference,),
    )
    audit(db, "payment.refund", operator_id=meter["operator_id"], user_id=user_id,
          entity="payment", entity_id=reference, detail={"reason": reason})
    return meter["id"]


def reconcile(db, operator_id=None, run_date=None):
    """Compare successful payments against ledger entries, record mismatches."""
    from datetime import date

    run_date = run_date or date.today()
    rows = db.execute(
        """SELECT p.reference, p.amount_kobo, p.status,
                  EXISTS(SELECT 1 FROM ledger_entries e
                         WHERE e.reference='purchase:'||p.reference) AS credited
           FROM payments p
           WHERE (%s::bigint IS NULL OR p.operator_id=%s) AND p.created_at::date <= %s""",
        (operator_id, operator_id, run_date),
    ).fetchall()
    mismatches = []
    for row in rows:
        if row["status"] == "success" and not row["credited"]:
            mismatches.append((row["reference"], "Successful payment has no ledger entry"))
        if row["status"] in ("pending", "failed") and row["credited"]:
            mismatches.append((row["reference"], "Credited payment is not marked success"))
    run = db.execute(
        """INSERT INTO reconciliation_runs(operator_id,run_date,checked,mismatches)
           VALUES (%s,%s,%s,%s) RETURNING id""",
        (operator_id, run_date, len(rows), len(mismatches)),
    ).fetchone()
    for reference, detail in mismatches:
        db.execute(
            "INSERT INTO reconciliation_mismatches(run_id,reference,detail) VALUES (%s,%s,%s)",
            (run["id"], reference, detail),
        )
    return {"run_id": run["id"], "checked": len(rows), "mismatches": len(mismatches),
            "details": [{"reference": r, "detail": d} for r, d in mismatches]}
