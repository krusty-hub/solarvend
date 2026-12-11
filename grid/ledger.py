"""Double-entry ledger. Every money movement is one entry whose
postings sum to zero. Amounts are subunits (thousandths of a kobo).
Account balances are cached projections, rebuildable from postings.
Idempotency is the unique entry reference.
"""


def get_account(db, operator_id, kind, owner_id=None, label=""):
    row = db.execute(
        """INSERT INTO accounts(operator_id,kind,owner_id,label)
           VALUES (%s,%s,%s,%s)
           ON CONFLICT (operator_id,kind,owner_id) DO UPDATE SET label=EXCLUDED.label
           RETURNING *""",
        (operator_id, kind, owner_id, label),
    ).fetchone()
    return row


def post_entry(db, reference, kind, postings, operator_id=None, memo="",
               reversal_of=None, created_by=None):
    """Post a balanced entry. postings: [(account_id, amount), ...].

    Returns True if posted, False if reference already existed.
    Raises ValueError if postings do not sum to zero.
    """
    if sum(amount for _account, amount in postings) != 0:
        raise ValueError("Postings must sum to zero")
    if not postings:
        raise ValueError("Entry needs postings")
    entry = db.execute(
        """INSERT INTO ledger_entries(reference,operator_id,kind,memo,reversal_of,created_by)
           VALUES (%s,%s,%s,%s,%s,%s) ON CONFLICT (reference) DO NOTHING RETURNING id""",
        (reference, operator_id, kind, memo, reversal_of, created_by),
    ).fetchone()
    if not entry:
        return False
    for account_id, amount in postings:
        account = db.execute(
            "UPDATE accounts SET balance=balance+%s WHERE id=%s RETURNING balance",
            (amount, account_id),
        ).fetchone()
        db.execute(
            """INSERT INTO postings(entry_id,account_id,amount,balance_after)
               VALUES (%s,%s,%s,%s)""",
            (entry["id"], account_id, amount, account["balance"]),
        )
    return True


def account_balance(db, account_id):
    row = db.execute("SELECT balance FROM accounts WHERE id=%s", (account_id,)).fetchone()
    return row["balance"] if row else 0


def rebuild_balance(db, account_id):
    """Recompute cached balance from postings. Returns corrected balance."""
    total = db.execute(
        "SELECT coalesce(sum(amount),0) AS total FROM postings WHERE account_id=%s",
        (account_id,),
    ).fetchone()["total"]
    db.execute("UPDATE accounts SET balance=%s WHERE id=%s", (total, account_id))
    return total


def audit(db, action, operator_id=None, user_id=None, entity="", entity_id="", detail=None):
    import json

    db.execute(
        """INSERT INTO audit_log(operator_id,user_id,action,entity,entity_id,detail)
           VALUES (%s,%s,%s,%s,%s,%s::jsonb)""",
        (operator_id, user_id, action, entity, str(entity_id), json.dumps(detail or {})),
    )
