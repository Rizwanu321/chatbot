from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import hashlib
import threading
import time
import uuid

from argon2 import PasswordHasher
from argon2.exceptions import Argon2Error
from fastapi import Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
import jwt

from app.config import settings

ACCESS_COOKIE_NAME = 'JWT_TOKEN'
REFRESH_COOKIE_NAME = 'REFRESH_TOKEN'

_ph = PasswordHasher()
_DUMMY_PASSWORD_HASH = _ph.hash('rizai-dummy-password-for-constant-time-check')

bearer_scheme = HTTPBearer(
    auto_error=False,
    scheme_name='BearerAuth',
    description='Paste the access_token from /api/auth/register or /api/auth/login.',
)


@dataclass(frozen=True)
class Principal:
    subject: str
    tenant: str
    groups: tuple[str, ...] = ('workspace',)
    admin: bool = False


def _jwt_secret() -> str:
    secret = settings().jwt_secret_key.strip()
    if len(secret) < 32:
        raise RuntimeError(
            'JWT_SECRET_KEY must be configured in .env and be at least 32 characters long.'
        )
    return secret


def hash_password(password: str) -> str:
    return _ph.hash(password)


def verify_password(password: str, password_hash: str | None) -> bool:
    target_hash = password_hash if password_hash else _DUMMY_PASSWORD_HASH
    try:
        matched = _ph.verify(target_hash, password)
        return matched and bool(password_hash)
    except (Argon2Error, ValueError):
        return False


def hash_refresh_token(raw_token: str) -> str:
    return hashlib.sha256(raw_token.encode('utf-8')).hexdigest()


def create_access_token(
    user_id: str,
    tenant: str,
    roles: list[str] | tuple[str, ...],
    groups: list[str] | tuple[str, ...],
) -> tuple[str, int]:
    s = settings()
    now = datetime.now(timezone.utc)
    expires_delta = timedelta(minutes=s.access_token_expire_minutes)
    payload = {
        'sub': str(user_id),
        'tenant': tenant,
        'roles': list(roles),
        'groups': list(groups),
        'type': 'access',
        'jti': str(uuid.uuid4()),
        'iat': now,
        'exp': now + expires_delta,
    }
    token = jwt.encode(payload, _jwt_secret(), algorithm=s.jwt_algorithm)
    return token, int(expires_delta.total_seconds())


def create_refresh_token(user_id: str) -> tuple[str, datetime]:
    s = settings()
    now = datetime.now(timezone.utc)
    expires_at = now + timedelta(days=s.refresh_token_expire_days)
    payload = {
        'sub': str(user_id),
        'type': 'refresh',
        'jti': str(uuid.uuid4()),
        'iat': now,
        'exp': expires_at,
    }
    token = jwt.encode(payload, _jwt_secret(), algorithm=s.jwt_algorithm)
    return token, expires_at


def decode_token(token: str, expected_type: str = 'access') -> dict:
    s = settings()
    try:
        claims = jwt.decode(
            token,
            _jwt_secret(),
            algorithms=[s.jwt_algorithm],
            options={'require': ['sub', 'exp', 'iat', 'type']},
        )
    except jwt.ExpiredSignatureError as exc:
        raise HTTPException(
            status_code=401,
            detail='Token has expired',
            headers={'WWW-Authenticate': 'Bearer'},
        ) from exc
    except jwt.PyJWTError as exc:
        raise HTTPException(
            status_code=401,
            detail='Invalid authentication token',
            headers={'WWW-Authenticate': 'Bearer'},
        ) from exc

    if claims.get('type') != expected_type:
        raise HTTPException(
            status_code=401,
            detail='Invalid token type',
            headers={'WWW-Authenticate': 'Bearer'},
        )
    return claims


def set_auth_cookies(response: Response, access_token: str, refresh_token: str) -> None:
    s = settings()
    samesite = s.cookie_samesite.lower()
    response.set_cookie(
        key=ACCESS_COOKIE_NAME,
        value=access_token,
        max_age=s.access_token_expire_minutes * 60,
        httponly=True,
        secure=s.cookie_secure,
        samesite=samesite,
        path='/',
    )
    response.set_cookie(
        key=REFRESH_COOKIE_NAME,
        value=refresh_token,
        max_age=s.refresh_token_expire_days * 86400,
        httponly=True,
        secure=s.cookie_secure,
        samesite=samesite,
        path='/',
    )


def clear_auth_cookies(response: Response) -> None:
    s = settings()
    samesite = s.cookie_samesite.lower()
    response.delete_cookie(
        key=ACCESS_COOKIE_NAME,
        path='/',
        secure=s.cookie_secure,
        httponly=True,
        samesite=samesite,
    )
    response.delete_cookie(
        key=REFRESH_COOKIE_NAME,
        path='/',
        secure=s.cookie_secure,
        httponly=True,
        samesite=samesite,
    )


class _LoginRateLimiter:
    """In-memory sliding-window rate limiter for failed login attempts."""

    def __init__(self) -> None:
        self._lock = threading.Lock()
        self._attempts: dict[str, list[float]] = {}

    def _prune(self, key: str, cutoff: float) -> list[float]:
        entries = [ts for ts in self._attempts.get(key, []) if ts > cutoff]
        if entries:
            self._attempts[key] = entries
        else:
            self._attempts.pop(key, None)
        return entries

    def check(self, email: str, client_ip: str) -> None:
        s = settings()
        window_seconds = s.login_window_minutes * 60
        cutoff = time.monotonic() - window_seconds
        pair_key = f'pair:{client_ip}:{email}'
        email_key = f'email:{email}'
        ip_key = f'ip:{client_ip}'

        with self._lock:
            pair_hits = len(self._prune(pair_key, cutoff))
            email_hits = len(self._prune(email_key, cutoff))
            ip_hits = len(self._prune(ip_key, cutoff))

        if (
            pair_hits >= s.login_max_attempts
            or email_hits >= s.login_max_attempts
            or ip_hits >= s.login_max_attempts * 3
        ):
            raise HTTPException(
                status_code=429,
                detail='Too many failed login attempts. Please try again later.',
            )

    def record_failure(self, email: str, client_ip: str) -> None:
        s = settings()
        now = time.monotonic()
        cutoff = now - (s.login_window_minutes * 60)
        keys = (f'pair:{client_ip}:{email}', f'email:{email}', f'ip:{client_ip}')
        with self._lock:
            for key in keys:
                entries = self._prune(key, cutoff)
                entries.append(now)
                self._attempts[key] = entries

    def reset_for(self, email: str, client_ip: str) -> None:
        with self._lock:
            self._attempts.pop(f'pair:{client_ip}:{email}', None)
            self._attempts.pop(f'email:{email}', None)

    def clear_all(self) -> None:
        with self._lock:
            self._attempts.clear()


login_rate_limiter = _LoginRateLimiter()


def client_ip_from_request(request: Request) -> str:
    forwarded = request.headers.get('x-forwarded-for')
    if forwarded:
        return forwarded.split(',')[0].strip()
    if request.client and request.client.host:
        return request.client.host
    return 'unknown'


def get_current_principal(
    request: Request,
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
) -> Principal:
    token = creds.credentials if creds else request.cookies.get(ACCESS_COOKIE_NAME)
    if not token:
        raise HTTPException(
            status_code=401,
            detail='Not authenticated',
            headers={'WWW-Authenticate': 'Bearer'},
        )
    claims = decode_token(token, expected_type='access')
    subject = str(claims.get('sub') or '').strip()
    tenant = str(claims.get('tenant') or '').strip()
    if not subject or not tenant:
        raise HTTPException(
            status_code=401,
            detail='Malformed authentication token',
            headers={'WWW-Authenticate': 'Bearer'},
        )
    raw_groups = claims.get('groups')
    groups = tuple(raw_groups) if isinstance(raw_groups, list) and raw_groups else ('workspace',)
    raw_roles = claims.get('roles')
    roles = raw_roles if isinstance(raw_roles, list) else []
    return Principal(
        subject=subject,
        tenant=tenant,
        groups=groups,
        admin='admin' in roles,
    )


def require_admin(p: Principal = Depends(get_current_principal)) -> Principal:
    if not p.admin:
        raise HTTPException(status_code=403, detail='Admin only')
    return p
