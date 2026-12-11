"""SMS via Termii and email via SMTP, both behind honest interfaces.
Unconfigured providers return status unconfigured, never fake sent.
"""
import json
import logging
import smtplib
from email.message import EmailMessage
from urllib.error import URLError
from urllib.request import Request as HttpRequest, urlopen

from .config import (
    SMTP_FROM, SMTP_HOST, SMTP_PASSWORD, SMTP_PORT, SMTP_USERNAME,
    TERMII_API_KEY, TERMII_SENDER_ID,
)

log = logging.getLogger(__name__)


def sms_configured():
    return bool(TERMII_API_KEY and TERMII_SENDER_ID)


def send_sms(db, recipient, template, body, operator_id=None, opener=urlopen):
    status, reference, detail = "unconfigured", "", (
        "Coming soon, Termii sender ID approval in progress")
    if sms_configured() and recipient:
        payload = json.dumps({
            "api_key": TERMII_API_KEY, "to": recipient, "from": TERMII_SENDER_ID,
            "sms": body, "type": "plain", "channel": "generic",
        }).encode()
        request = HttpRequest(
            "https://api.ng.termii.com/api/sms/send", data=payload,
            headers={"Content-Type": "application/json"},
        )
        try:
            with opener(request, timeout=10) as result:
                data = json.load(result)
            reference = str(data.get("message_id", ""))
            status = "sent" if reference else "failed"
            detail = "" if reference else "Provider returned no message id"
        except (URLError, TimeoutError, ValueError) as error:
            status, detail = "failed", type(error).__name__
    if db is not None:
        db.execute(
            """INSERT INTO notifications(operator_id,channel,recipient,template,body,
                 status,provider_reference,detail)
               VALUES (%s,'sms',%s,%s,%s,%s,%s,%s)""",
            (operator_id, recipient or "", template, body, status, reference, detail),
        )
    return {"status": status, "provider_reference": reference, "detail": detail}


def email_configured():
    return bool(SMTP_HOST and SMTP_FROM)


def send_email(recipient, subject, body):
    """Returns status dict. Unconfigured is explicit, never fake success."""
    if not email_configured():
        return {"status": "unconfigured",
                "detail": "Coming soon, email delivery is not switched on yet"}
    message = EmailMessage()
    message["From"] = SMTP_FROM
    message["To"] = recipient
    message["Subject"] = subject
    message.set_content(body)
    try:
        with smtplib.SMTP(SMTP_HOST, SMTP_PORT, timeout=10) as server:
            server.starttls()
            if SMTP_USERNAME:
                server.login(SMTP_USERNAME, SMTP_PASSWORD)
            server.send_message(message)
        return {"status": "sent", "detail": ""}
    except (OSError, smtplib.SMTPException) as error:
        log.warning("Email send failed: %s", type(error).__name__)
        return {"status": "failed", "detail": type(error).__name__}
