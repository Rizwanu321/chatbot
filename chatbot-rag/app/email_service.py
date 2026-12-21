"""Pluggable email delivery service for the HITL-gated Email Agent."""
from email.message import EmailMessage
import html
import logging
import re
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


_BULLET_LINE_RE = re.compile(r'^(?:•|-)\s+(.+)$')
_LABELED_BULLET_RE = re.compile(r'^([^:\n]{1,65}):\s+([\s\S]+)$')


def _render_html_bullet_item(item_text: str) -> str:
    match = _LABELED_BULLET_RE.match(item_text.strip())
    if match:
        label = html.escape(match.group(1).strip())
        details = html.escape(match.group(2).strip()).replace('\n', '<br>')
        content = f'<strong style="color:#111827;">{label}:</strong> {details}'
    else:
        content = html.escape(item_text.strip()).replace('\n', '<br>')
    return f'<li style="margin:0 0 10px 0; line-height:1.6; color:#1f2937;">{content}</li>'


def render_email_html(subject: str, clean_body: str) -> str:
    """Render clean plain-text email content into a safe, responsive HTML email."""
    escaped_subject = html.escape((subject or '').strip() or 'Message from Riz AI')
    normalized = (clean_body or '').replace('\r\n', '\n').replace('\r', '\n').strip()
    blocks = [b.strip() for b in re.split(r'\n{2,}', normalized) if b.strip()]

    html_parts: list[str] = []
    list_items: list[str] = []

    def _flush_list() -> None:
        if list_items:
            html_parts.append(
                '<ul style="margin:0 0 16px 0; padding-left:20px;">'
                + ''.join(list_items)
                + '</ul>'
            )
            list_items.clear()

    for block in blocks:
        lines = [line.strip() for line in block.split('\n') if line.strip()]
        if not lines:
            continue
        if all(_BULLET_LINE_RE.match(line) for line in lines):
            for line in lines:
                m = _BULLET_LINE_RE.match(line)
                if m:
                    list_items.append(_render_html_bullet_item(m.group(1)))
            continue
        _flush_list()
        para = '<br>'.join(html.escape(line) for line in lines)
        html_parts.append(
            f'<p style="margin:0 0 14px 0; line-height:1.6; color:#1f2937;">{para}</p>'
        )
    _flush_list()

    body_html = ''.join(html_parts)
    return (
        '<!DOCTYPE html>'
        '<html lang="en">'
        '<head><meta charset="utf-8">'
        f'<title>{escaped_subject}</title></head>'
        '<body style="margin:0; padding:24px 12px; background-color:#f9fafb; '
        'font-family:-apple-system,BlinkMacSystemFont,\'Segoe UI\',Roboto,Helvetica,Arial,sans-serif; '
        'color:#1f2937;">'
        '<div style="max-width:640px; margin:0 auto; background-color:#ffffff; '
        'border:1px solid #e5e7eb; border-radius:10px; overflow:hidden;">'
        '<div style="padding:24px 28px; font-size:14px;">'
        f'{body_html}'
        '</div>'
        '<div style="padding:12px 28px; background-color:#f9fafb; border-top:1px solid #e5e7eb; '
        'font-size:12px; color:#6b7280;">'
        'Sent via Riz AI'
        '</div>'
        '</div>'
        '</body></html>'
    )


def send_email(to_email: str, subject: str, body: str) -> dict:
    """Deliver an email via the configured provider ('console', 'smtp', 'ses', or 'resend')."""
    recipient = validate_recipient(to_email)
    s = settings()
    provider = s.email_provider.strip().lower()
    sender = s.email_from.strip() or 'noreply@rizai.local'
    clean_subject = (subject or '').strip() or 'Document Summary from Riz AI'
    clean_body = (body or '').strip()
    html_body = render_email_html(clean_subject, clean_body)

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
        msg.add_alternative(html_body, subtype='html')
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
                    'Body': {
                        'Text': {'Data': clean_body, 'Charset': 'UTF-8'},
                        'Html': {'Data': html_body, 'Charset': 'UTF-8'},
                    },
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
                    'html': html_body,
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
