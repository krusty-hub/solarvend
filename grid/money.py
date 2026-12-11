"""Agent float, cash top-up, commission, adjustments."""
from fastapi import HTTPException

from .billing import SUBUNITS_PER_KOBO, credit, update_balance
from .ledger import audit, get_account, post_entry


def agent_accounts(db, agent):
    float_account = get_account(db, agent["operator_id"], "agent_float", agent["id"])
    commission = get_account(db, agent["operator_id"], "agent_commission", agent["id"])
    return float_account, commission


def fund_float(db, agent, amount_kobo, reference, user_id=None):
    float_account, _commission = agent_accounts(db, agent)
    cash = get_account(db, agent["operator_id"], "cash", 0)
    amount = amount_kobo * SUBUNITS_PER_KOBO
    posted = post_entry(
        db, f"float:{reference}", "agent_float_funding",
        [(float_account["id"], amount), (cash["id"], -amount)],
        operator_id=agent["operator_id"], created_by=user_id,
    )
    if posted:
        audit(db, "agent.float_funded", operator_id=agent["operator_id"],
              user_id=user_id, entity="agent", entity_id=agent["id"],
              detail={"amount_kobo": amount_kobo, "reference": reference})
    return posted


def agent_cash_topup(db, agent, meter, amount_kobo, reference, user_id=None):
    """Cash collected by agent credits customer against agent float.
    Commission posts separately. Idempotent by reference."""
    float_account, commission_account = agent_accounts(db, agent)
    amount = amount_kobo * SUBUNITS_PER_KOBO
    existing = db.execute(
        "SELECT 1 FROM ledger_entries WHERE reference=%s", (f"purchase:{reference}",)
    ).fetchone()
    if existing:
        return False
    balance = db.execute(
        "SELECT balance FROM accounts WHERE id=%s FOR UPDATE", (float_account["id"],)
    ).fetchone()["balance"]
    if balance < amount:
        raise HTTPException(409, "Insufficient agent float")
    db.execute(
        """INSERT INTO payments(reference,meter_id,amount_kobo,provider,operator_id,
             customer_id,status,channel)
           VALUES (%s,%s,%s,'agent_cash',%s,%s,'success','agent')
           ON CONFLICT DO NOTHING""",
        (reference, meter["id"], amount_kobo, meter["operator_id"], meter["customer_id"]),
    )
    credited = credit(
        db, reference, meter["id"], amount_kobo, kind="agent_topup",
        source_kind="agent_float", source_owner=agent["id"], created_by=user_id,
    )
    if credited and agent["commission_bps"]:
        commission = amount * agent["commission_bps"] // 10000
        if commission:
            revenue = get_account(db, agent["operator_id"], "operator_revenue", 0)
            post_entry(
                db, f"commission:{reference}", "agent_commission",
                [(commission_account["id"], commission), (revenue["id"], -commission)],
                operator_id=agent["operator_id"], created_by=user_id,
            )
    return credited


def decide_adjustment(db, adjustment, approve, user_id):
    if adjustment["status"] != "pending":
        raise HTTPException(409, "Adjustment already decided")
    if adjustment["requested_by"] == user_id:
        raise HTTPException(403, "Requester cannot approve their own adjustment")
    status = "approved" if approve else "rejected"
    db.execute(
        "UPDATE adjustments SET status=%s, decided_by=%s, decided_at=now() WHERE id=%s",
        (status, user_id, adjustment["id"]),
    )
    meter_id = None
    if approve:
        meter = db.execute(
            """SELECT * FROM meters WHERE customer_id=%s AND kind='customer'
                 AND status='active' ORDER BY id LIMIT 1""",
            (adjustment["customer_id"],),
        ).fetchone()
        if meter is None:
            raise HTTPException(409, "Customer has no active meter")
        meter_id = meter["id"]
        amount = adjustment["amount_kobo"] * SUBUNITS_PER_KOBO
        wallet = get_account(db, adjustment["operator_id"], "customer_wallet",
                             adjustment["customer_id"])
        adjustments = get_account(db, adjustment["operator_id"], "adjustments", 0)
        posted = post_entry(
            db, f"adjustment:{adjustment['reference']}", "adjustment",
            [(wallet["id"], amount), (adjustments["id"], -amount)],
            operator_id=adjustment["operator_id"], memo=adjustment["reason"],
            created_by=user_id,
        )
        if posted:
            locked = db.execute(
                "SELECT * FROM meters WHERE id=%s FOR UPDATE", (meter_id,)
            ).fetchone()
            balance = locked["balance"] + amount
            db.execute(
                """INSERT INTO ledger(reference,meter_id,kind,amount,balance)
                   VALUES (%s,%s,'adjustment',%s,%s) ON CONFLICT DO NOTHING""",
                (f"adjustment:{adjustment['reference']}", meter_id, amount, balance),
            )
            update_balance(db, locked, balance)
    audit(db, f"adjustment.{status}", operator_id=adjustment["operator_id"],
          user_id=user_id, entity="adjustment", entity_id=adjustment["id"])
    return meter_id
