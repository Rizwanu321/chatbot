"""End-to-end verification of admin user management APIs, RBAC, and session revocation."""
import sys
from pathlib import Path
from unittest.mock import patch
import uuid

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from app.auth import create_access_token, login_rate_limiter
from app.db import connection
from app.main import app


ADMIN_EMAIL = 'test.admin.users.admin@example.com'
MEMBER_EMAIL = 'test.admin.users.member@example.com'
CREATED_EMAIL = 'test.admin.users.created@example.com'
ISOLATED_ADMIN_EMAIL = 'test.admin.users.isolated.admin@example.com'
ALL_TEST_EMAILS = [ADMIN_EMAIL, MEMBER_EMAIL, CREATED_EMAIL, ISOLATED_ADMIN_EMAIL]


def cleanup_test_records(user_ids: list[str]) -> None:
    with connection() as conn:
        conn.execute(
            'DELETE FROM users WHERE email = ANY(%s)',
            (ALL_TEST_EMAILS,),
        )
        actors = [*ALL_TEST_EMAILS, *user_ids]
        conn.execute(
            'DELETE FROM audit_events WHERE actor = ANY(%s)',
            (actors,),
        )
    login_rate_limiter.clear_all()


def main() -> None:
    created_user_ids: list[str] = []
    cleanup_test_records(created_user_ids)

    try:
        anon = TestClient(app)

        # 1. OpenAPI routes exist
        openapi = anon.get('/openapi.json').json()
        for route in (
            '/api/admin/users',
            '/api/admin/users/{user_id}',
            '/api/admin/users/{user_id}/revoke-sessions',
        ):
            assert route in openapi['paths'], f'Missing {route} in OpenAPI'

        # 2. Unauthenticated requests return 401
        assert anon.get('/api/admin/users').status_code == 401
        assert anon.post('/api/admin/users', json={}).status_code == 401
        fake_id = str(uuid.uuid4())
        assert anon.get(f'/api/admin/users/{fake_id}').status_code == 401
        assert anon.put(f'/api/admin/users/{fake_id}', json={}).status_code == 401
        assert anon.post(f'/api/admin/users/{fake_id}/revoke-sessions').status_code == 401

        # 3. Register an admin user and a regular member user
        c_admin = TestClient(app)
        with patch('app.auth_routes._configured_admin_emails', return_value={ADMIN_EMAIL}):
            r_admin = c_admin.post(
                '/api/auth/register',
                json={
                    'full_name': 'Users Test Admin',
                    'email': ADMIN_EMAIL,
                    'password': 'StrongPassword1',
                },
            )
        assert r_admin.status_code == 201, r_admin.text
        admin_user = r_admin.json()['user']
        admin_id = admin_user['id']
        created_user_ids.append(admin_id)
        assert 'admin' in admin_user['roles']

        c_member = TestClient(app)
        with patch('app.auth_routes._configured_admin_emails', return_value=set()):
            r_member = c_member.post(
                '/api/auth/register',
                json={
                    'full_name': 'Users Test Member',
                    'email': MEMBER_EMAIL,
                    'password': 'StrongPassword1',
                },
            )
        assert r_member.status_code == 201, r_member.text
        member_id = r_member.json()['user']['id']
        created_user_ids.append(member_id)

        # 4. Non-admin gets 403 on all /api/admin/users endpoints
        assert c_member.get('/api/admin/users').status_code == 403
        assert c_member.get(f'/api/admin/users/{admin_id}').status_code == 403
        assert c_member.post(
            '/api/admin/users',
            json={
                'full_name': 'Forbidden Create',
                'email': CREATED_EMAIL,
                'password': 'StrongPassword1',
                'role': 'user',
            },
        ).status_code == 403
        assert c_member.put(f'/api/admin/users/{member_id}', json={'full_name': 'Hack'}).status_code == 403
        assert c_member.post(f'/api/admin/users/{member_id}/revoke-sessions').status_code == 403

        # 5. Admin creates a new user without overwriting admin's own cookies
        r_weak = c_admin.post(
            '/api/admin/users',
            json={
                'full_name': 'Weak User',
                'email': CREATED_EMAIL,
                'password': 'weak',
                'role': 'user',
            },
        )
        assert r_weak.status_code == 422

        r_create = c_admin.post(
            '/api/admin/users',
            json={
                'full_name': '  Created   Workspace User  ',
                'email': f'  {CREATED_EMAIL.upper()}  ',
                'password': 'StrongPassword1',
                'role': 'user',
                'is_active': True,
            },
        )
        assert r_create.status_code == 201, r_create.text
        created_data = r_create.json()
        created_id = created_data['id']
        created_user_ids.append(created_id)
        assert created_data['full_name'] == 'Created Workspace User'
        assert created_data['email'] == CREATED_EMAIL
        assert created_data['roles'] == ['user']
        assert created_data['is_active'] is True
        assert 'password_hash' not in created_data

        # Verify admin session cookie was NOT overwritten
        r_me = c_admin.get('/api/auth/me')
        assert r_me.status_code == 200
        assert r_me.json()['id'] == admin_id

        # Duplicate email returns 409
        r_dup = c_admin.post(
            '/api/admin/users',
            json={
                'full_name': 'Duplicate User',
                'email': CREATED_EMAIL,
                'password': 'StrongPassword1',
                'role': 'user',
            },
        )
        assert r_dup.status_code == 409

        # 6. List users with search, filters, sorting, and pagination
        r_list = c_admin.get('/api/admin/users?page=0&size=10&sort_by=created_at&sort_dir=desc')
        assert r_list.status_code == 200, r_list.text
        list_body = r_list.json()
        assert 'users' in list_body and 'total' in list_body and 'summary' in list_body
        assert list_body['total'] >= 3
        assert list_body['summary']['total'] >= 3
        for item in list_body['users']:
            assert 'password_hash' not in item

        r_search = c_admin.get(f'/api/admin/users?search={CREATED_EMAIL}&role=user&status=active')
        assert r_search.status_code == 200
        search_body = r_search.json()
        assert search_body['total'] == 1
        assert search_body['users'][0]['id'] == created_id

        r_sorted = c_admin.get('/api/admin/users?page=0&size=5&sort_by=email&sort_dir=asc')
        assert r_sorted.status_code == 200

        # 7. Get single user & 404 on unknown
        r_get = c_admin.get(f'/api/admin/users/{created_id}')
        assert r_get.status_code == 200
        assert r_get.json()['email'] == CREATED_EMAIL
        assert c_admin.get(f'/api/admin/users/{uuid.uuid4()}').status_code == 404

        # 8. Self-protection rules
        r_self_deactivate = c_admin.put(f'/api/admin/users/{admin_id}', json={'is_active': False})
        assert r_self_deactivate.status_code == 400
        r_self_demote = c_admin.put(f'/api/admin/users/{admin_id}', json={'role': 'user'})
        assert r_self_demote.status_code == 400

        # 9. Update member: login first so member has active refresh session, then deactivate
        r_login_created = TestClient(app)
        r_login_res = r_login_created.post(
            '/api/auth/login',
            json={'email': CREATED_EMAIL, 'password': 'StrongPassword1'},
        )
        assert r_login_res.status_code == 200
        assert c_admin.get(f'/api/admin/users/{created_id}').json()['active_sessions'] >= 1

        r_update = c_admin.put(
            f'/api/admin/users/{created_id}',
            json={'full_name': 'Updated Workspace User', 'role': 'admin', 'is_active': False},
        )
        assert r_update.status_code == 200, r_update.text
        updated = r_update.json()
        assert updated['full_name'] == 'Updated Workspace User'
        assert updated['roles'] == ['admin']
        assert updated['is_active'] is False
        assert updated['active_sessions'] == 0

        # Refresh token was revoked on deactivation -> /api/auth/refresh must fail with 401
        r_refresh_after = r_login_created.post('/api/auth/refresh')
        assert r_refresh_after.status_code == 401

        # Reactivate and demote back to user
        r_reactivate = c_admin.put(
            f'/api/admin/users/{created_id}',
            json={'role': 'user', 'is_active': True},
        )
        assert r_reactivate.status_code == 200
        assert r_reactivate.json()['is_active'] is True
        assert r_reactivate.json()['roles'] == ['user']

        # 10. Revoke sessions endpoint
        r_login_2 = TestClient(app)
        assert r_login_2.post(
            '/api/auth/login',
            json={'email': CREATED_EMAIL, 'password': 'StrongPassword1'},
        ).status_code == 200
        r_revoke = c_admin.post(f'/api/admin/users/{created_id}/revoke-sessions')
        assert r_revoke.status_code == 200
        assert r_revoke.json()['revoked'] is True
        assert r_revoke.json()['revoked_sessions'] >= 1
        assert r_login_2.post('/api/auth/refresh').status_code == 401

        # 11. Last-active-admin protection in an isolated tenant
        isolated_tenant = f'isolated-tenant-{uuid.uuid4().hex[:8]}'
        with connection() as conn:
            iso_row = conn.execute(
                """INSERT INTO users (tenant_id, email, full_name, password_hash, roles, groups, is_active)
                   VALUES (%s, %s, 'Isolated Admin', 'dummy-hash', ARRAY['admin']::text[], ARRAY['workspace']::text[], true)
                   RETURNING id""",
                (isolated_tenant, ISOLATED_ADMIN_EMAIL),
            ).fetchone()
            iso_admin_id = str(iso_row['id'])
        created_user_ids.append(iso_admin_id)

        other_actor_token, _ = create_access_token(
            user_id=admin_id,
            tenant=isolated_tenant,
            roles=['admin'],
            groups=['workspace'],
        )
        headers = {'Authorization': f'Bearer {other_actor_token}'}
        r_last_demote = anon.put(
            f'/api/admin/users/{iso_admin_id}',
            json={'role': 'user'},
            headers=headers,
        )
        assert r_last_demote.status_code == 409, r_last_demote.text
        r_last_deactivate = anon.put(
            f'/api/admin/users/{iso_admin_id}',
            json={'is_active': False},
            headers=headers,
        )
        assert r_last_deactivate.status_code == 409, r_last_deactivate.text

        print('admin_users_test.py PASSED')
    finally:
        cleanup_test_records(created_user_ids)


if __name__ == '__main__':
    main()
