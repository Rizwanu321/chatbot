from datetime import datetime
from typing import Literal
import uuid

from fastapi import APIRouter, Depends, HTTPException, Query
import psycopg
from pydantic import BaseModel, ConfigDict, EmailStr, Field, field_validator, model_validator

from app.auth import Principal, hash_password, require_admin
from app.auth_routes import _clean_name_value, _validate_strong_password
from app.db import audit, connection

router = APIRouter(prefix='/api/admin/users', tags=['Admin'])

_ALLOWED_SORT_COLUMNS = {
    'created_at': 'u.created_at',
    'updated_at': 'u.updated_at',
    'full_name': 'u.full_name',
    'email': 'u.email',
    'is_active': 'u.is_active',
}


class AdminUserOut(BaseModel):
    id: str
    email: str
    full_name: str
    tenant_id: str
    roles: list[str]
    groups: list[str]
    is_active: bool
    created_at: datetime
    updated_at: datetime
    active_sessions: int = 0
    document_count: int = 0
    conversation_count: int = 0
    last_login_at: datetime | None = None


class AdminUsersSummaryOut(BaseModel):
    total: int
    active: int
    inactive: int
    admins: int
    members: int


class AdminUsersListResponse(BaseModel):
    users: list[AdminUserOut]
    total: int
    page: int
    size: int
    summary: AdminUsersSummaryOut


class AdminCreateUserRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    full_name: str = Field(min_length=2, max_length=100)
    email: EmailStr
    password: str = Field(min_length=8, max_length=72)
    role: Literal['user', 'admin'] = 'user'
    is_active: bool = True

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


class AdminUpdateUserRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    full_name: str | None = Field(default=None, min_length=2, max_length=100)
    role: Literal['user', 'admin'] | None = None
    is_active: bool | None = None

    @field_validator('full_name')
    @classmethod
    def _clean_full_name(cls, value: str | None) -> str | None:
        return _clean_name_value(value) if value is not None else None

    @model_validator(mode='after')
    def _require_at_least_one_field(self):
        if self.full_name is None and self.role is None and self.is_active is None:
            raise ValueError('Provide at least one of full_name, role, or is_active')
        return self


def _serialize_admin_user(row: dict) -> AdminUserOut:
    return AdminUserOut(
        id=str(row['id']),
        email=row['email'],
        full_name=row['full_name'],
        tenant_id=row['tenant_id'],
        roles=list(row['roles'] or []),
        groups=list(row['groups'] or []),
        is_active=bool(row['is_active']),
        created_at=row['created_at'],
        updated_at=row['updated_at'],
        active_sessions=int(row.get('active_sessions') or 0),
        document_count=int(row.get('document_count') or 0),
        conversation_count=int(row.get('conversation_count') or 0),
        last_login_at=row.get('last_login_at'),
    )


def _fetch_enriched_user(conn, tenant_id: str, user_id: uuid.UUID) -> dict | None:
    return conn.execute(
        """SELECT u.id, u.tenant_id, u.email, u.full_name, u.roles, u.groups,
                  u.is_active, u.created_at, u.updated_at,
                  COALESCE(sess.cnt, 0) AS active_sessions,
                  COALESCE(docs.cnt, 0) AS document_count,
                  COALESCE(convs.cnt, 0) AS conversation_count,
                  logins.last_login_at
           FROM users u
           LEFT JOIN LATERAL (
               SELECT count(*) AS cnt
               FROM refresh_tokens rt
               WHERE rt.user_id = u.id AND rt.revoked_at IS NULL AND rt.expires_at > now()
           ) sess ON true
           LEFT JOIN LATERAL (
               SELECT count(*) AS cnt
               FROM documents d
               WHERE d.tenant_id = u.tenant_id AND d.owner_sub = u.id::text
           ) docs ON true
           LEFT JOIN LATERAL (
               SELECT count(*) AS cnt
               FROM conversations c
               WHERE c.tenant_id = u.tenant_id AND c.user_id = u.id::text
           ) convs ON true
           LEFT JOIN LATERAL (
               SELECT max(ae.created_at) AS last_login_at
               FROM audit_events ae
               WHERE ae.tenant_id = u.tenant_id AND ae.actor = u.id::text AND ae.action = 'user_login'
           ) logins ON true
           WHERE u.id = %s AND u.tenant_id = %s""",
        (user_id, tenant_id),
    ).fetchone()


@router.get('', response_model=AdminUsersListResponse, summary='List all workspace users (admin only)')
def list_users(
    page: int = Query(0, ge=0),
    size: int = Query(10, ge=1, le=100),
    search: str = Query(''),
    role: str = Query('all'),
    status: str = Query('all'),
    sort_by: str = Query('created_at'),
    sort_dir: str = Query('desc'),
    p: Principal = Depends(require_admin),
):
    sort_col = _ALLOWED_SORT_COLUMNS.get(sort_by, 'u.created_at')
    direction = 'ASC' if sort_dir.lower() == 'asc' else 'DESC'
    order = f'{sort_col} {direction}, u.created_at DESC, u.id DESC'

    conditions = ['u.tenant_id = %s']
    params: list = [p.tenant]

    normalized_role = (role or '').strip().lower()
    if normalized_role in ('admin', 'user'):
        conditions.append('%s = ANY(u.roles)')
        params.append(normalized_role)

    normalized_status = (status or '').strip().lower()
    if normalized_status == 'active':
        conditions.append('u.is_active = true')
    elif normalized_status == 'inactive':
        conditions.append('u.is_active = false')

    term = search.strip()
    if term:
        like = f'%{term}%'
        conditions.append('(u.full_name ILIKE %s OR u.email ILIKE %s OR u.id::text ILIKE %s)')
        params.extend([like, like, like])

    where = ' AND '.join(conditions)

    with connection() as conn:
        summary_row = conn.execute(
            """SELECT count(*) AS total,
                      count(*) FILTER (WHERE is_active = true) AS active,
                      count(*) FILTER (WHERE is_active = false) AS inactive,
                      count(*) FILTER (WHERE 'admin' = ANY(roles)) AS admins,
                      count(*) FILTER (WHERE NOT ('admin' = ANY(roles))) AS members
               FROM users
               WHERE tenant_id = %s""",
            (p.tenant,),
        ).fetchone()

        total_row = conn.execute(
            f'SELECT count(*) AS total FROM users u WHERE {where}',
            tuple(params),
        ).fetchone()
        total = int(total_row['total']) if total_row else 0

        rows = conn.execute(
            f"""WITH paged_users AS (
                    SELECT u.id, u.tenant_id, u.email, u.full_name, u.roles, u.groups,
                           u.is_active, u.created_at, u.updated_at,
                           row_number() OVER (ORDER BY {order}) AS _rn
                    FROM users u
                    WHERE {where}
                    ORDER BY {order}
                    LIMIT %s OFFSET %s
                )
                SELECT pu.id, pu.tenant_id, pu.email, pu.full_name, pu.roles, pu.groups,
                       pu.is_active, pu.created_at, pu.updated_at,
                       COALESCE(sess.cnt, 0) AS active_sessions,
                       COALESCE(docs.cnt, 0) AS document_count,
                       COALESCE(convs.cnt, 0) AS conversation_count,
                       logins.last_login_at
                FROM paged_users pu
                LEFT JOIN LATERAL (
                    SELECT count(*) AS cnt
                    FROM refresh_tokens rt
                    WHERE rt.user_id = pu.id AND rt.revoked_at IS NULL AND rt.expires_at > now()
                ) sess ON true
                LEFT JOIN LATERAL (
                    SELECT count(*) AS cnt
                    FROM documents d
                    WHERE d.tenant_id = pu.tenant_id AND d.owner_sub = pu.id::text
                ) docs ON true
                LEFT JOIN LATERAL (
                    SELECT count(*) AS cnt
                    FROM conversations c
                    WHERE c.tenant_id = pu.tenant_id AND c.user_id = pu.id::text
                ) convs ON true
                LEFT JOIN LATERAL (
                    SELECT max(ae.created_at) AS last_login_at
                    FROM audit_events ae
                    WHERE ae.tenant_id = pu.tenant_id AND ae.actor = pu.id::text AND ae.action = 'user_login'
                ) logins ON true
                ORDER BY pu._rn""",
            (*params, size, page * size),
        ).fetchall()

    return AdminUsersListResponse(
        users=[_serialize_admin_user(row) for row in rows],
        total=total,
        page=page,
        size=size,
        summary=AdminUsersSummaryOut(
            total=int(summary_row['total']) if summary_row else 0,
            active=int(summary_row['active']) if summary_row else 0,
            inactive=int(summary_row['inactive']) if summary_row else 0,
            admins=int(summary_row['admins']) if summary_row else 0,
            members=int(summary_row['members']) if summary_row else 0,
        ),
    )


@router.get('/{user_id}', response_model=AdminUserOut, summary='Get workspace user details (admin only)')
def get_user(user_id: uuid.UUID, p: Principal = Depends(require_admin)):
    with connection() as conn:
        row = _fetch_enriched_user(conn, p.tenant, user_id)
    if not row:
        raise HTTPException(status_code=404, detail='User not found')
    return _serialize_admin_user(row)


@router.post('', status_code=201, response_model=AdminUserOut, summary='Create a workspace user (admin only)')
def create_user(body: AdminCreateUserRequest, p: Principal = Depends(require_admin)):
    email = body.email.strip().lower()
    pwd_hash = hash_password(body.password)
    roles = [body.role]
    groups = ['workspace']

    try:
        with connection() as conn:
            with conn.transaction():
                existing = conn.execute(
                    'SELECT 1 FROM users WHERE email = %s',
                    (email,),
                ).fetchone()
                if existing:
                    raise HTTPException(status_code=409, detail='Email is already registered')

                row = conn.execute(
                    """INSERT INTO users (tenant_id, email, full_name, password_hash, roles, groups, is_active)
                       VALUES (%s, %s, %s, %s, %s, %s, %s)
                       RETURNING id, tenant_id, email, full_name, roles, groups, is_active, created_at, updated_at""",
                    (p.tenant, email, body.full_name, pwd_hash, roles, groups, body.is_active),
                ).fetchone()
                audit(
                    conn,
                    p.subject,
                    p.tenant,
                    'admin_user_created',
                    {
                        'target_user_id': str(row['id']),
                        'email': email,
                        'roles': roles,
                        'is_active': body.is_active,
                    },
                )
    except psycopg.errors.UniqueViolation as exc:
        raise HTTPException(status_code=409, detail='Email is already registered') from exc

    return _serialize_admin_user(row)


@router.put('/{user_id}', response_model=AdminUserOut, summary='Update workspace user name, role, or status (admin only)')
def update_user(
    user_id: uuid.UUID,
    body: AdminUpdateUserRequest,
    p: Principal = Depends(require_admin),
):
    with connection() as conn:
        with conn.transaction():
            target = conn.execute(
                """SELECT id, tenant_id, email, full_name, roles, groups, is_active, created_at, updated_at
                   FROM users
                   WHERE id = %s AND tenant_id = %s
                   FOR UPDATE""",
                (user_id, p.tenant),
            ).fetchone()
            if not target:
                raise HTTPException(status_code=404, detail='User not found')

            current_roles = list(target['roles'] or ['user'])
            next_full_name = body.full_name if body.full_name is not None else target['full_name']
            next_roles = [body.role] if body.role is not None else current_roles
            next_is_active = body.is_active if body.is_active is not None else bool(target['is_active'])

            if str(user_id) == p.subject:
                if not next_is_active:
                    raise HTTPException(status_code=400, detail='You cannot deactivate your own account.')
                if 'admin' not in next_roles:
                    raise HTTPException(status_code=400, detail='You cannot remove your own admin role.')

            was_active_admin = bool(target['is_active']) and 'admin' in current_roles
            will_be_active_admin = bool(next_is_active) and 'admin' in next_roles
            if was_active_admin and not will_be_active_admin:
                active_admins = conn.execute(
                    """SELECT id
                       FROM users
                       WHERE tenant_id = %s AND is_active = true AND 'admin' = ANY(roles)
                       FOR UPDATE""",
                    (p.tenant,),
                ).fetchall()
                if len(active_admins) <= 1:
                    raise HTTPException(
                        status_code=409,
                        detail='Cannot remove or deactivate the last active administrator.',
                    )

            changes: dict[str, object] = {}
            if next_full_name != target['full_name']:
                changes['full_name'] = next_full_name
            if next_roles != current_roles:
                changes['roles'] = next_roles
            if next_is_active != bool(target['is_active']):
                changes['is_active'] = next_is_active

            if changes:
                conn.execute(
                    """UPDATE users
                       SET full_name = %s, roles = %s, is_active = %s, updated_at = now()
                       WHERE id = %s AND tenant_id = %s""",
                    (next_full_name, next_roles, next_is_active, user_id, p.tenant),
                )
                deactivated = bool(target['is_active']) and not next_is_active
                demoted = 'admin' in current_roles and 'admin' not in next_roles
                if deactivated or demoted:
                    conn.execute(
                        'UPDATE refresh_tokens SET revoked_at = now() WHERE user_id = %s AND revoked_at IS NULL',
                        (user_id,),
                    )
                audit(
                    conn,
                    p.subject,
                    p.tenant,
                    'admin_user_updated',
                    {'target_user_id': str(user_id), 'changes': changes},
                )

        row = _fetch_enriched_user(conn, p.tenant, user_id)

    return _serialize_admin_user(row)


@router.post('/{user_id}/revoke-sessions', summary='Revoke all active refresh sessions for a user (admin only)')
def revoke_user_sessions(user_id: uuid.UUID, p: Principal = Depends(require_admin)):
    with connection() as conn:
        with conn.transaction():
            exists = conn.execute(
                'SELECT 1 FROM users WHERE id = %s AND tenant_id = %s',
                (user_id, p.tenant),
            ).fetchone()
            if not exists:
                raise HTTPException(status_code=404, detail='User not found')

            revoked_rows = conn.execute(
                """UPDATE refresh_tokens
                   SET revoked_at = now()
                   WHERE user_id = %s AND revoked_at IS NULL
                   RETURNING id""",
                (user_id,),
            ).fetchall()
            revoked_count = len(revoked_rows)
            audit(
                conn,
                p.subject,
                p.tenant,
                'admin_user_sessions_revoked',
                {'target_user_id': str(user_id), 'revoked_sessions': revoked_count},
            )

    return {
        'revoked': True,
        'user_id': str(user_id),
        'revoked_sessions': revoked_count,
    }
