from datetime import datetime, timezone
import re
import uuid

from fastapi import APIRouter, Body, Depends, HTTPException, Request, Response
from fastapi.security import HTTPAuthorizationCredentials
import psycopg
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.auth import (
    ACCESS_COOKIE_NAME,
    REFRESH_COOKIE_NAME,
    Principal,
    bearer_scheme,
    clear_auth_cookies,
    client_ip_from_request,
    create_access_token,
    create_refresh_token,
    decode_token,
    get_current_principal,
    hash_password,
    hash_refresh_token,
    login_rate_limiter,
    set_auth_cookies,
    verify_password,
)
from app.config import settings
from app.db import audit, connection

router = APIRouter(prefix='/api/auth', tags=['Auth'])

# Transaction-scoped advisory lock key so concurrent first signups cannot both claim admin.
_REGISTER_ADVISORY_LOCK_ID = 74829101


def _clean_name_value(value: str) -> str:
    cleaned = ' '.join(value.strip().split())
    if len(cleaned) < 2 or len(cleaned) > 100:
        raise ValueError('full_name must be between 2 and 100 characters')
    return cleaned


def _validate_strong_password(value: str) -> str:
    if not re.search(r'[A-Z]', value):
        raise ValueError('Password must include at least one uppercase letter')
    if not re.search(r'[a-z]', value):
        raise ValueError('Password must include at least one lowercase letter')
    if not re.search(r'\d', value):
        raise ValueError('Password must include at least one number')
    return value


class RegisterRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    full_name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)

    @field_validator('full_name')
    @classmethod
    def _clean_full_name(cls, value: str) -> str:
        return _clean_name_value(value)

    @field_validator('email')
    @classmethod
    def _normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()

    @field_validator('password')
    @classmethod
    def _validate_password_strength(cls, value: str) -> str:
        return _validate_strong_password(value)


class UpdateProfileRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    full_name: str | None = Field(default=None, min_length=2, max_length=100)
    current_password: str | None = Field(default=None, min_length=1, max_length=128)
    new_password: str | None = Field(default=None, min_length=8, max_length=72)

    @field_validator('full_name')
    @classmethod
    def _clean_full_name(cls, value: str | None) -> str | None:
        return _clean_name_value(value) if value is not None else None

    @field_validator('new_password')
    @classmethod
    def _validate_new_password_strength(cls, value: str | None) -> str | None:
        return _validate_strong_password(value) if value is not None else None

    @model_validator(mode='after')
    def _check_fields(self):
        if self.full_name is None and self.new_password is None:
            raise ValueError('Provide at least one of full_name or new_password')
        if self.new_password is not None and not self.current_password:
            raise ValueError('current_password is required when setting new_password')
        return self


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    email: EmailStr
    password: str = Field(min_length=1, max_length=128)

    @field_validator('email')
    @classmethod
    def _normalize_email(cls, value: EmailStr) -> str:
        return str(value).strip().lower()


class RefreshRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    refresh_token: str | None = None


class UserOut(BaseModel):
    id: str
    email: str
    full_name: str
    tenant_id: str
    roles: list[str]
    groups: list[str]
    is_active: bool
    created_at: datetime
    active_sessions: int | None = None


class AuthResponse(BaseModel):
    access_token: str
    token_type: str = 'bearer'
    expires_in: int
    user: UserOut


def _serialize_user(row: dict, *, active_sessions: int | None = None) -> UserOut:
    return UserOut(
        id=str(row['id']),
        email=row['email'],
        full_name=row['full_name'],
        tenant_id=row['tenant_id'],
        roles=list(row['roles'] or []),
        groups=list(row['groups'] or []),
        is_active=bool(row['is_active']),
        created_at=row['created_at'],
        active_sessions=active_sessions,
    )


def _configured_admin_emails() -> set[str]:
    raw = settings().admin_emails
    if not raw:
        return set()
    return {item.strip().lower() for item in raw.split(',') if item.strip()}


@router.post('/register', status_code=201, response_model=AuthResponse, summary='Register a new user account')
def register(body: RegisterRequest, response: Response):
    s = settings()
    email = body.email.strip().lower()
    pwd_hash = hash_password(body.password)
    tenant_id = s.default_tenant
    groups = ['workspace']

    try:
        with connection() as conn:
            with conn.transaction():
                conn.execute('SELECT pg_advisory_xact_lock(%s)', (_REGISTER_ADVISORY_LOCK_ID,))
                existing = conn.execute(
                    'SELECT 1 FROM users WHERE email = %s',
                    (email,),
                ).fetchone()
                if existing:
                    raise HTTPException(status_code=409, detail='Email is already registered')

                has_users = conn.execute(
                    'SELECT EXISTS (SELECT 1 FROM users) AS has_users'
                ).fetchone()['has_users']
                is_admin = (not has_users) or (email in _configured_admin_emails())
                roles = ['admin'] if is_admin else ['user']

                user = conn.execute(
                    """INSERT INTO users (tenant_id, email, full_name, password_hash, roles, groups, is_active)
                       VALUES (%s, %s, %s, %s, %s, %s, true)
                       RETURNING id, tenant_id, email, full_name, roles, groups, is_active, created_at""",
                    (tenant_id, email, body.full_name, pwd_hash, roles, groups),
                ).fetchone()

                user_id = str(user['id'])
                access_token, expires_in = create_access_token(
                    user_id=user_id,
                    tenant=tenant_id,
                    roles=roles,
                    groups=groups,
                )
                refresh_token, refresh_expires_at = create_refresh_token(user_id)
                conn.execute(
                    """INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
                       VALUES (%s, %s, %s)""",
                    (user['id'], hash_refresh_token(refresh_token), refresh_expires_at),
                )
                audit(
                    conn,
                    user_id,
                    tenant_id,
                    'user_registered',
                    {'email': email, 'roles': roles},
                )
    except psycopg.errors.UniqueViolation as exc:
        raise HTTPException(status_code=409, detail='Email is already registered') from exc

    set_auth_cookies(response, access_token, refresh_token)
    return AuthResponse(
        access_token=access_token,
        expires_in=expires_in,
        user=_serialize_user(user),
    )


@router.post('/login', response_model=AuthResponse, summary='Authenticate with email and password')
def login(body: LoginRequest, request: Request, response: Response):
    s = settings()
    email = body.email.strip().lower()
    client_ip = client_ip_from_request(request)
    login_rate_limiter.check(email, client_ip)

    with connection() as conn:
        user = conn.execute(
            """SELECT id, tenant_id, email, full_name, password_hash, roles, groups, is_active, created_at
               FROM users WHERE email = %s""",
            (email,),
        ).fetchone()

        password_ok = verify_password(body.password, user['password_hash'] if user else None)
        if not user or not password_ok or not user['is_active']:
            login_rate_limiter.record_failure(email, client_ip)
            reason = (
                'inactive_user'
                if (user and password_ok and not user['is_active'])
                else 'invalid_credentials'
            )
            audit(
                conn,
                str(user['id']) if user else email,
                user['tenant_id'] if user else s.default_tenant,
                'login_failed',
                {'ip': client_ip, 'reason': reason},
            )
            conn.commit()
            raise HTTPException(status_code=401, detail='Invalid email or password')

        login_rate_limiter.reset_for(email, client_ip)
        user_id = str(user['id'])
        access_token, expires_in = create_access_token(
            user_id=user_id,
            tenant=user['tenant_id'],
            roles=user['roles'],
            groups=user['groups'],
        )
        refresh_token, refresh_expires_at = create_refresh_token(user_id)
        conn.execute(
            """INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
               VALUES (%s, %s, %s)""",
            (user['id'], hash_refresh_token(refresh_token), refresh_expires_at),
        )
        audit(
            conn,
            user_id,
            user['tenant_id'],
            'user_login',
            {'ip': client_ip},
        )

    set_auth_cookies(response, access_token, refresh_token)
    return AuthResponse(
        access_token=access_token,
        expires_in=expires_in,
        user=_serialize_user(user),
    )


@router.post('/refresh', response_model=AuthResponse, summary='Rotate refresh token and issue a new access token')
def refresh(
    request: Request,
    response: Response,
    body: RefreshRequest | None = Body(default=None),
):
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME) or (
        body.refresh_token if body else None
    )
    if not raw_refresh:
        raise HTTPException(status_code=401, detail='Refresh token missing')

    decode_token(raw_refresh, expected_type='refresh')
    token_hash = hash_refresh_token(raw_refresh)
    now = datetime.now(timezone.utc)

    with connection() as conn:
        row = conn.execute(
            """SELECT rt.id AS rt_id, rt.user_id, rt.revoked_at, rt.expires_at,
                      u.id, u.tenant_id, u.email, u.full_name, u.roles, u.groups, u.is_active, u.created_at
               FROM refresh_tokens rt
               JOIN users u ON u.id = rt.user_id
               WHERE rt.token_hash = %s
               FOR UPDATE""",
            (token_hash,),
        ).fetchone()

        if not row:
            raise HTTPException(status_code=401, detail='Invalid refresh token')

        if row['revoked_at'] is not None:
            # Replay of an already-rotated refresh token: revoke active sessions for safety.
            conn.execute(
                'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = %s AND revoked_at IS NULL',
                (row['user_id'],),
            )
            conn.commit()
            raise HTTPException(status_code=401, detail='Refresh token has been revoked')

        if row['expires_at'] <= now or not row['is_active']:
            conn.execute(
                'UPDATE refresh_tokens SET revoked_at = now() WHERE id = %s',
                (row['rt_id'],),
            )
            conn.commit()
            raise HTTPException(status_code=401, detail='Refresh token expired or user inactive')

        user_id = str(row['id'])
        access_token, expires_in = create_access_token(
            user_id=user_id,
            tenant=row['tenant_id'],
            roles=row['roles'],
            groups=row['groups'],
        )
        new_refresh_token, refresh_expires_at = create_refresh_token(user_id)

        conn.execute(
            'UPDATE refresh_tokens SET revoked_at = now() WHERE id = %s',
            (row['rt_id'],),
        )
        conn.execute(
            """INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
               VALUES (%s, %s, %s)""",
            (row['id'], hash_refresh_token(new_refresh_token), refresh_expires_at),
        )

    set_auth_cookies(response, access_token, new_refresh_token)
    return AuthResponse(
        access_token=access_token,
        expires_in=expires_in,
        user=_serialize_user(row),
    )


@router.post('/logout', summary='Revoke refresh token and clear authentication cookies')
def logout(
    request: Request,
    response: Response,
    body: RefreshRequest | None = Body(default=None),
    creds: HTTPAuthorizationCredentials | None = Depends(bearer_scheme),
):
    raw_refresh = request.cookies.get(REFRESH_COOKIE_NAME) or (
        body.refresh_token if body else None
    )
    raw_access = creds.credentials if creds else request.cookies.get(ACCESS_COOKIE_NAME)

    actor_id: str | None = None
    tenant_id = settings().default_tenant

    if raw_access:
        try:
            claims = decode_token(raw_access, expected_type='access')
            actor_id = str(claims.get('sub') or '') or None
            tenant_id = str(claims.get('tenant') or tenant_id)
        except HTTPException:
            pass

    with connection() as conn:
        if raw_refresh:
            revoked = conn.execute(
                """UPDATE refresh_tokens
                   SET revoked_at = now()
                   WHERE token_hash = %s AND revoked_at IS NULL
                   RETURNING user_id""",
                (hash_refresh_token(raw_refresh),),
            ).fetchone()
            if revoked and not actor_id:
                actor_id = str(revoked['user_id'])
                user_row = conn.execute(
                    'SELECT tenant_id FROM users WHERE id = %s',
                    (revoked['user_id'],),
                ).fetchone()
                if user_row:
                    tenant_id = user_row['tenant_id']

        if actor_id:
            audit(conn, actor_id, tenant_id, 'user_logout', {})

    clear_auth_cookies(response)
    return {'logged_out': True}


@router.post('/logout-all', summary='Revoke all active sessions for the current user')
def logout_all(response: Response, p: Principal = Depends(get_current_principal)):
    try:
        user_uuid = uuid.UUID(p.subject)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail='Invalid user subject') from exc

    with connection() as conn:
        revoked_rows = conn.execute(
            """UPDATE refresh_tokens
               SET revoked_at = now()
               WHERE user_id = %s AND revoked_at IS NULL
               RETURNING id""",
            (user_uuid,),
        ).fetchall()
        revoked_count = len(revoked_rows)
        audit(
            conn,
            p.subject,
            p.tenant,
            'user_logout_all',
            {'revoked_sessions': revoked_count},
        )

    clear_auth_cookies(response)
    return {'logged_out_all': True, 'revoked_sessions': revoked_count}


@router.get('/me', response_model=UserOut, summary='Get current authenticated user profile')
def me(p: Principal = Depends(get_current_principal)):
    try:
        user_uuid = uuid.UUID(p.subject)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail='Invalid user subject') from exc

    with connection() as conn:
        user = conn.execute(
            """SELECT id, tenant_id, email, full_name, roles, groups, is_active, created_at
               FROM users WHERE id = %s""",
            (user_uuid,),
        ).fetchone()
        if not user or not user['is_active']:
            raise HTTPException(status_code=401, detail='User account is inactive or not found')
        sess_row = conn.execute(
            """SELECT count(*) AS cnt FROM refresh_tokens
               WHERE user_id = %s AND revoked_at IS NULL AND expires_at > now()""",
            (user_uuid,),
        ).fetchone()

    active_sessions = int(sess_row['cnt']) if sess_row else 0
    return _serialize_user(user, active_sessions=active_sessions)


@router.put('/me', response_model=UserOut, summary='Update current authenticated user profile')
def update_me(
    body: UpdateProfileRequest,
    request: Request,
    response: Response,
    p: Principal = Depends(get_current_principal),
):
    try:
        user_uuid = uuid.UUID(p.subject)
    except ValueError as exc:
        raise HTTPException(status_code=401, detail='Invalid user subject') from exc

    rotated_tokens: tuple[str, str] | None = None
    has_cookie_session = bool(
        request.cookies.get(ACCESS_COOKIE_NAME) or request.cookies.get(REFRESH_COOKIE_NAME)
    )

    with connection() as conn:
        user = conn.execute(
            """SELECT id, tenant_id, email, full_name, password_hash, roles, groups, is_active, created_at
               FROM users WHERE id = %s""",
            (user_uuid,),
        ).fetchone()

        if not user or not user['is_active']:
            raise HTTPException(status_code=401, detail='User account is inactive or not found')

        updated_fields: list[str] = []
        new_full_name = user['full_name']
        new_password_hash = user['password_hash']

        if body.full_name is not None and body.full_name != user['full_name']:
            new_full_name = body.full_name
            updated_fields.append('full_name')

        if body.new_password is not None:
            if body.new_password == body.current_password:
                raise HTTPException(
                    status_code=400,
                    detail='New password must be different from your current password',
                )
            if not verify_password(body.current_password or '', user['password_hash']):
                raise HTTPException(status_code=400, detail='Current password is incorrect')
            new_password_hash = hash_password(body.new_password)
            updated_fields.append('password')

        if updated_fields:
            with conn.transaction():
                user = conn.execute(
                    """UPDATE users
                       SET full_name = %s, password_hash = %s, updated_at = now()
                       WHERE id = %s
                       RETURNING id, tenant_id, email, full_name, roles, groups, is_active, created_at""",
                    (new_full_name, new_password_hash, user_uuid),
                ).fetchone()
                if 'password' in updated_fields:
                    conn.execute(
                        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = %s AND revoked_at IS NULL',
                        (user_uuid,),
                    )
                    if has_cookie_session:
                        new_access, _ = create_access_token(
                            user_id=str(user['id']),
                            tenant=user['tenant_id'],
                            roles=user['roles'],
                            groups=user['groups'],
                        )
                        new_refresh, refresh_expires_at = create_refresh_token(str(user['id']))
                        conn.execute(
                            """INSERT INTO refresh_tokens (user_id, token_hash, expires_at)
                               VALUES (%s, %s, %s)""",
                            (user['id'], hash_refresh_token(new_refresh), refresh_expires_at),
                        )
                        rotated_tokens = (new_access, new_refresh)
                audit(
                    conn,
                    p.subject,
                    p.tenant,
                    'profile_updated',
                    {'fields': updated_fields},
                )

        sess_row = conn.execute(
            """SELECT count(*) AS cnt FROM refresh_tokens
               WHERE user_id = %s AND revoked_at IS NULL AND expires_at > now()""",
            (user_uuid,),
        ).fetchone()

    if rotated_tokens is not None:
        set_auth_cookies(response, rotated_tokens[0], rotated_tokens[1])

    active_sessions = int(sess_row['cnt']) if sess_row else 0
    return _serialize_user(user, active_sessions=active_sessions)
