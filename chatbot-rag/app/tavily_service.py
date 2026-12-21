"""Tavily REST API client, URL sanitizer, and per-user rate limiter for web search."""
import logging
import threading
import time
from urllib.parse import urlparse

from fastapi import HTTPException
import httpx

from app.config import settings
from app.guardrails import SENSITIVE_OUTPUT

log = logging.getLogger(__name__)

TAVILY_SEARCH_URL = 'https://api.tavily.com/search'


class TavilyUnavailableError(Exception):
    """Raised when Tavily web search is disabled, unconfigured, over quota, or unreachable."""

    def __init__(self, detail: str, status_code: int = 503) -> None:
        super().__init__(detail)
        self.detail = detail
        self.status_code = status_code


class _WebSearchRateLimiter:
    """Thread-safe per-user sliding-window rate limiter for Tavily web search requests."""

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
        limit = max(1, int(settings().web_search_max_requests_per_hour))
        now = time.monotonic()
        cutoff = now - 3600.0
        key = f'{tenant}:{user_id}'
        with self._lock:
            entries = self._prune(key, cutoff)
            if len(entries) >= limit:
                raise HTTPException(
                    status_code=429,
                    detail=f'Web search limit reached (max {limit} per hour). Please try again later.',
                )
            entries.append(now)
            self._requests[key] = entries

    def clear_all(self) -> None:
        with self._lock:
            self._requests.clear()


web_search_rate_limiter = _WebSearchRateLimiter()


def sanitize_web_query(raw_query: str, max_len: int = 380) -> str:
    """Redact potential secrets, normalize whitespace, and cap length for Tavily's 400-char limit."""
    cleaned = (raw_query or '').strip()
    if not cleaned:
        return ''
    for pattern in SENSITIVE_OUTPUT:
        cleaned = pattern.sub('', cleaned)
    cleaned = ' '.join(cleaned.split()).strip()
    if len(cleaned) <= max_len:
        return cleaned
    truncated = cleaned[:max_len].rsplit(' ', 1)[0].strip()
    return truncated or cleaned[:max_len].strip()


def extract_domain(url: str) -> str:
    """Validate an http(s) URL and return its normalized hostname without port or leading 'www.'."""
    candidate = (url or '').strip()
    if not candidate:
        return ''
    try:
        parsed = urlparse(candidate)
    except ValueError:
        return ''
    if parsed.scheme.lower() not in ('http', 'https'):
        return ''
    host = (parsed.hostname or '').strip().lower()
    if not host:
        return ''
    if host.startswith('www.'):
        host = host[4:]
    return host


def search_tavily(query: str, *, max_results: int | None = None) -> list[dict]:
    """Query Tavily REST API and return normalized, URL-validated web source records."""
    s = settings()
    if not s.web_search_enabled:
        raise TavilyUnavailableError('Web search is disabled by administrator configuration.', 503)

    api_key = s.tavily_api_key.strip()
    if not api_key:
        raise TavilyUnavailableError(
            'Web search is not configured yet. Add TAVILY_API_KEY to enable Tavily web search.',
            503,
        )

    clean_query = sanitize_web_query(query)
    if not clean_query:
        return []

    effective_max = max(1, min(10, int(max_results if max_results is not None else s.tavily_max_results)))
    timeout_secs = float(max(3, int(s.tavily_timeout_seconds)))

    try:
        resp = httpx.post(
            TAVILY_SEARCH_URL,
            headers={
                'Authorization': f'Bearer {api_key}',
                'Content-Type': 'application/json',
            },
            json={
                'api_key': api_key,
                'query': clean_query,
                'search_depth': s.tavily_search_depth,
                'max_results': effective_max,
                'include_answer': False,
                'include_raw_content': False,
            },
            timeout=timeout_secs,
        )
    except httpx.HTTPError as exc:
        log.warning('Tavily request failed: %s', exc)
        raise TavilyUnavailableError(
            'Web search service is temporarily unavailable. Please retry.',
            503,
        ) from exc

    if resp.status_code in (401, 403):
        raise TavilyUnavailableError('Tavily API key is invalid or unauthorized.', 503)
    if resp.status_code in (429, 432, 433):
        raise TavilyUnavailableError(
            'Web search quota or rate limit reached. Please try again later.',
            429,
        )
    if resp.status_code < 200 or resp.status_code >= 300:
        log.warning('Tavily returned HTTP %s: %s', resp.status_code, resp.text[:200])
        raise TavilyUnavailableError(
            'Web search service is temporarily unavailable. Please retry.',
            503,
        )

    try:
        data = resp.json() if resp.content else {}
    except ValueError as exc:
        log.warning('Tavily returned invalid JSON: %s', exc)
        raise TavilyUnavailableError(
            'Web search service returned an invalid response. Please retry.',
            503,
        ) from exc

    raw_results = data.get('results') if isinstance(data, dict) else []
    if not isinstance(raw_results, list):
        return []

    normalized: list[dict] = []
    seen_urls: set[str] = set()
    for item in raw_results:
        if not isinstance(item, dict):
            continue
        url = str(item.get('url') or '').strip()
        domain = extract_domain(url)
        if not domain or url in seen_urls:
            continue
        seen_urls.add(url)

        title = ' '.join(str(item.get('title') or '').split()).strip() or domain
        content = ' '.join(str(item.get('content') or '').split()).strip()
        raw_score = item.get('score')
        score: float | None = None
        if isinstance(raw_score, (int, float)) and not isinstance(raw_score, bool):
            score = round(float(raw_score), 3)

        normalized.append({
            'source_type': 'web',
            'document_id': '',
            'title': title,
            'url': url,
            'domain': domain,
            'page': None,
            'excerpt': content[:360],
            'text': content[:1100],
            'score': score,
        })
    return normalized
