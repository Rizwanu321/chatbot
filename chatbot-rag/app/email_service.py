"""Pluggable email delivery service for the HITL-gated Email Agent."""
from email.message import EmailMessage
import logging
import smtplib
import threading
import time
import uuid

from email_validator import EmailNotValidError, validate_email
from fastapi import HTTPException
import httpx

from app.aws import client as aws_client
from app.config import settings

log = logging.getLogger(__name__)


class RecipientValidationError(ValueError):
    """Raised when a recipient email address is invalid or not allowed."""


class EmailDeliveryError(ValueError):
    """Raised when sending an email fails at the configured provider."""


class _EmailRateLimiter:
    """Thread-safe per-user sliding-window rate limiter for outbound email requests."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._requests: dict[str, list[float]] = {}

    def _prune(self, key: str, cutoff: float) -> list[float]:
        entries = [ts for ts in self._requests.get(key, []) if ts > cutoff]
        if entries:
            self._requests[key] = entries
        else:
            self._requests.pop(key, None)
        return entries

    def check_and_record(self, tenant: str, user_id: str) -> None:
        limit = max(1, int(settings().email_max_requests_per_hour))
        now = time.monotonic()
        cutoff = now - 3600.0
        key = f'{tenant}:{user_id}'
        with self._lock:
            entries = self._prune(key, cutoff)
            if len(entries) >= limit:
                raise HTTPException(
                    status_code=429,
                    detail=f'Email request limit reached (max {limit} per hour). Please try again later.',
                )
            entries.append(now)
            self._requests[key] = entries

    def clear_all(self) -> None:
        with self._lock:
            self._requests.clear()


email_rate_limiter = _EmailRateLimiter()


def validate_recipient(raw_email: str) -> str:
    """Validate syntax and optional domain allowlist, returning a normalized address."""
    candidate = (raw_email or '').strip()
    if not candidate:
        raise RecipientValidationError('Recipient email address is required.')
    try:
        info = validate_email(candidate, check_deliverability=False)
    except EmailNotValidError as exc:
        raise RecipientValidationError(f'Invalid recipient email address: {exc}') from exc

    normalized = info.normalized
    allowed_raw = settings().email_allowed_domains.strip()
    if allowed_raw:
        allowed_domains = {
            d.strip().lower() for d in allowed_raw.split(',') if d.strip()
        }
        domain = normalized.rsplit('@', 1)[-1].lower()
        if allowed_domains and domain not in allowed_domains:
            raise RecipientValidationError(
                f"Recipient domain '{domain}' is not in EMAIL_ALLOWED_DOMAINS."
            )
    return normalized


def send_email(to_email: str, subject: str, body: str) -> dict:
    """Deliver an email via the configured provider ('console', 'smtp', 'ses', or 'resend')."""
    recipient = validate_recipient(to_email)
    s = settings()
    provider = s.email_provider.strip().lower()
    sender = s.email_from.strip() or 'noreply@rizai.local'
    clean_subject = (subject or '').strip() or 'Document Summary from Riz AI'
    clean_body = (body or '').strip()

    if provider == 'console':
        msg_id = f'console-{uuid.uuid4().hex[:12]}'
        log.info(
            'Email simulated (console mode) id=%s to=%s subject=%r',
            msg_id,
            recipient,
            clean_subject,
        )
        return {
            'delivered': True,
            'simulated': True,
            'provider': 'console',
            'message_id': msg_id,
        }

    if provider == 'smtp':
        host = s.smtp_host.strip()
        if not host:
            raise EmailDeliveryError('SMTP_HOST is not configured.')
        msg = EmailMessage()
        msg['From'] = sender
        msg['To'] = recipient
        msg['Subject'] = clean_subject
        msg.set_content(clean_body)
        try:
            if int(s.smtp_port) == 465:
                with smtplib.SMTP_SSL(host, int(s.smtp_port), timeout=10) as server:
                    if s.smtp_username:
                        server.login(s.smtp_username, s.smtp_password)
                    server.send_message(msg)
            else:
                with smtplib.SMTP(host, int(s.smtp_port), timeout=10) as server:
                    if s.smtp_use_tls:
                        server.starttls()
                    if s.smtp_username:
                        server.login(s.smtp_username, s.smtp_password)
                    server.send_message(msg)
        except (smtplib.SMTPException, OSError) as exc:
            raise EmailDeliveryError(f'SMTP delivery failed: {exc}') from exc
        msg_id = msg.get('Message-ID') or f'smtp-{uuid.uuid4().hex[:12]}'
        return {
            'delivered': True,
            'simulated': False,
            'provider': 'smtp',
            'message_id': msg_id,
        }

    if provider == 'ses':
        if not s.email_from.strip():
            raise EmailDeliveryError('EMAIL_FROM must be configured for AWS SES.')
        try:
            resp = aws_client('ses').send_email(
                Source=sender,
                Destination={'ToAddresses': [recipient]},
                Message={
                    'Subject': {'Data': clean_subject, 'Charset': 'UTF-8'},
                    'Body': {'Text': {'Data': clean_body, 'Charset': 'UTF-8'}},
                },
            )
        except Exception as exc:
            raise EmailDeliveryError(f'AWS SES delivery failed: {exc}') from exc
        return {
            'delivered': True,
            'simulated': False,
            'provider': 'ses',
            'message_id': resp.get('MessageId', ''),
        }

    if provider == 'resend':
        api_key = s.resend_api_key.strip()
        if not api_key or not s.email_from.strip():
            raise EmailDeliveryError('RESEND_API_KEY and EMAIL_FROM must be configured.')
        try:
            resp = httpx.post(
                'https://api.resend.com/emails',
                headers={
                    'Authorization': f'Bearer {api_key}',
                    'Content-Type': 'application/json',
                },
                json={
                    'from': sender,
                    'to': [recipient],
                    'subject': clean_subject,
                    'text': clean_body,
                },
                timeout=10.0,
            )
        except httpx.HTTPError as exc:
            raise EmailDeliveryError(f'Resend request failed: {exc}') from exc
        if resp.status_code < 200 or resp.status_code >= 300:
            raise EmailDeliveryError(
                f'Resend delivery failed ({resp.status_code}): {resp.text[:200]}'
            )
        data = resp.json() if resp.content else {}
        return {
            'delivered': True,
            'simulated': False,
            'provider': 'resend',
            'message_id': data.get('id', ''),
        }

    raise EmailDeliveryError(f'Unsupported EMAIL_PROVIDER: {provider}')
