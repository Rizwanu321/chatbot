"""End-to-end verification of backend authentication, RBAC, cookies, Bearer tokens, and cleanup."""
import sys
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from app.auth import login_rate_limiter
from app.db import connection
from app.main import app


ADMIN_EMAIL = 'test.first.admin.verify@example.com'
USER_EMAIL = 'test.second.user.verify@example.com'
RATE_LIMIT_EMAIL = 'test.ratelimit.verify@example.com'


def cleanup_test_records(user_ids: list[str]) -> None:
    with connection() as conn:
        conn.execute(
            'DELETE FROM users WHERE email = ANY(%s)',
            ([ADMIN_EMAIL, USER_EMAIL, RATE_LIMIT_EMAIL],),
        )
        actors = [ADMIN_EMAIL, USER_EMAIL, RATE_LIMIT_EMAIL, *user_ids]
        conn.execute(
            'DELETE FROM audit_events WHERE actor = ANY(%s)',
            (actors,),
        )
    login_rate_limiter.clear_all()


def main() -> None:
    created_user_ids: list[str] = []
    cleanup_test_records(created_user_ids)

    try:
        # 1. OpenAPI & Swagger docs checks
        anon = TestClient(app)
        assert anon.get('/docs').status_code == 200
        openapi = anon.get('/openapi.json').json()
        assert 'BearerAuth' in openapi.get('components', {}).get('securitySchemes', {})
        for route in (
            '/api/auth/register',
            '/api/auth/login',
            '/api/auth/refresh',
            '/api/auth/logout',
            '/api/auth/me',
        ):
            assert route in openapi['paths'], f'Missing {route} in OpenAPI'

        # 2. Public vs protected endpoints without token
        assert anon.get('/health/live').status_code == 200
        assert anon.get('/health/ready').status_code == 200
        unauth_docs = anon.get('/api/documents')
        assert unauth_docs.status_code == 401
        assert unauth_docs.json()['message'] == 'Not authenticated'
        assert anon.get('/api/auth/me').status_code == 401
        assert anon.get('/api/approvals').status_code == 401

        # 3. Validation & privilege-escalation prevention
        weak_pw = anon.post(
            '/api/auth/register',
            json={'full_name': 'Weak User', 'email': USER_EMAIL, 'password': 'weakpassword'},
        )
        assert weak_pw.status_code == 422

        forged_admin = anon.post(
            '/api/auth/register',
            json={
                'full_name': 'Forged Admin',
                'email': USER_EMAIL,
                'password': 'StrongPassword1',
                'roles': ['admin'],
            },
        )
        assert forged_admin.status_code == 422

        # 4. First (or configured admin) user registration -> becomes admin in default-workspace
        c_admin = TestClient(app)
        with patch('app.auth_routes._configured_admin_emails', return_value={ADMIN_EMAIL}):
            r_reg1 = c_admin.post(
                '/api/auth/register',
                json={
                    'full_name': '  First Admin  ',
                    'email': f'  {ADMIN_EMAIL.upper()}  ',
                    'password': 'StrongPassword1',
                },
            )
        assert r_reg1.status_code == 201, r_reg1.text
        data1 = r_reg1.json()
        created_user_ids.append(data1['user']['id'])
        assert data1['user']['email'] == ADMIN_EMAIL
        assert data1['user']['full_name'] == 'First Admin'
        assert data1['user']['tenant_id'] == 'default-workspace'
        assert data1['user']['groups'] == ['workspace']
        assert data1['user']['roles'] == ['admin']
        assert 'JWT_TOKEN' in r_reg1.cookies
        assert 'REFRESH_TOKEN' in r_reg1.cookies
        admin_token = data1['access_token']

        # 5. Duplicate email returns 409
        r_dup = anon.post(
            '/api/auth/register',
            json={
                'full_name': 'Duplicate User',
                'email': ADMIN_EMAIL,
                'password': 'StrongPassword1',
            },
        )
        assert r_dup.status_code == 409

        # 6. Second user registration -> gets 'user' role (not admin)
        c_user = TestClient(app)
        r_reg2 = c_user.post(
            '/api/auth/register',
            json={
                'full_name': 'Second Member',
                'email': USER_EMAIL,
                'password': 'StrongPassword2',
            },
        )
        assert r_reg2.status_code == 201, r_reg2.text
        data2 = r_reg2.json()
        created_user_ids.append(data2['user']['id'])
        assert data2['user']['roles'] == ['user']
        assert data2['user']['tenant_id'] == 'default-workspace'
        user_token = data2['access_token']

        # 7. Swagger Bearer header auth + RBAC checks
        bearer_client = TestClient(app)
        admin_headers = {'Authorization': f'Bearer {admin_token}'}
        user_headers = {'Authorization': f'Bearer {user_token}'}

        assert bearer_client.get('/api/auth/me', headers=admin_headers).status_code == 200
        assert bearer_client.get('/api/documents', headers=admin_headers).status_code == 200
        assert bearer_client.get('/api/approvals', headers=admin_headers).status_code == 200
        assert bearer_client.get('/api/admin/guardrails', headers=admin_headers).status_code == 200

        assert bearer_client.get('/api/auth/me', headers=user_headers).status_code == 200
        assert bearer_client.get('/api/documents', headers=user_headers).status_code == 200
        assert bearer_client.get('/api/approvals', headers=user_headers).status_code == 403
        assert bearer_client.get('/api/admin/guardrails', headers=user_headers).status_code == 403

        # 8. Login (wrong password -> 401; valid login -> cookie auth works; rate limit -> 429)
        bad_login = anon.post(
            '/api/auth/login',
            json={'email': USER_EMAIL, 'password': 'WrongPassword9'},
        )
        assert bad_login.status_code == 401
        assert bad_login.json()['detail'] == 'Invalid email or password'

        cookie_session = TestClient(app)
        ok_login = cookie_session.post(
            '/api/auth/login',
            json={'email': USER_EMAIL, 'password': 'StrongPassword2'},
        )
        assert ok_login.status_code == 200
        # Cookie-only request (no Authorization header)
        me_cookie = cookie_session.get('/api/auth/me')
        assert me_cookie.status_code == 200
        assert me_cookie.json()['email'] == USER_EMAIL
        assert me_cookie.json()['active_sessions'] >= 1

        # Password change rejects identical password and revokes other active sessions
        other_session = TestClient(app)
        r_other = other_session.post(
            '/api/auth/login',
            json={'email': USER_EMAIL, 'password': 'StrongPassword2'},
        )
        assert r_other.status_code == 200
        other_refresh = other_session.cookies.get('REFRESH_TOKEN')
        assert other_refresh

        same_pw = cookie_session.put(
            '/api/auth/me',
            json={'current_password': 'StrongPassword2', 'new_password': 'StrongPassword2'},
        )
        assert same_pw.status_code == 400

        changed_pw = cookie_session.put(
            '/api/auth/me',
            json={'current_password': 'StrongPassword2', 'new_password': 'StrongPassword3'},
        )
        assert changed_pw.status_code == 200, changed_pw.text
        assert changed_pw.json()['active_sessions'] == 1

        # POST /api/auth/logout-all revokes the remaining active session
        r_logout_all = cookie_session.post('/api/auth/logout-all')
        assert r_logout_all.status_code == 200
        assert r_logout_all.json()['logged_out_all'] is True
        assert r_logout_all.json()['revoked_sessions'] == 1
        assert anon.post('/api/auth/refresh', json={'refresh_token': other_refresh}).status_code == 401

        # Re-login with updated password for remaining refresh/logout checks
        cookie_session = TestClient(app)
        assert cookie_session.post(
            '/api/auth/login',
            json={'email': USER_EMAIL, 'password': 'StrongPassword3'},
        ).status_code == 200

        # Rate limiting check (5 failed attempts -> 6th returns 429)
        for _ in range(5):
            res = anon.post(
                '/api/auth/login',
                json={'email': RATE_LIMIT_EMAIL, 'password': 'WrongPassword1'},
            )
            assert res.status_code == 401
        res_429 = anon.post(
            '/api/auth/login',
            json={'email': RATE_LIMIT_EMAIL, 'password': 'WrongPassword1'},
        )
        assert res_429.status_code == 429

        # 9. Refresh token rotation & replay detection
        old_refresh = cookie_session.cookies.get('REFRESH_TOKEN')
        assert old_refresh
        r_refresh = cookie_session.post('/api/auth/refresh')
        assert r_refresh.status_code == 200, r_refresh.text
        new_refresh = cookie_session.cookies.get('REFRESH_TOKEN')
        assert new_refresh and new_refresh != old_refresh

        replay_res = anon.post('/api/auth/refresh', json={'refresh_token': old_refresh})
        assert replay_res.status_code == 401

        # Obtain a fresh session after replay revocation test and verify logout
        logout_session = TestClient(app)
        r_login2 = logout_session.post(
            '/api/auth/login',
            json={'email': USER_EMAIL, 'password': 'StrongPassword3'},
        )
        assert r_login2.status_code == 200
        logout_refresh = logout_session.cookies.get('REFRESH_TOKEN')

        # 10. Logout revokes refresh token and clears cookies
        r_logout = logout_session.post('/api/auth/logout')
        assert r_logout.status_code == 200
        assert r_logout.json() == {'logged_out': True}
        post_logout_refresh = anon.post(
            '/api/auth/refresh',
            json={'refresh_token': logout_refresh},
        )
        assert post_logout_refresh.status_code == 401

        print('ALL AUTH E2E CHECKS PASSED!')
    finally:
        cleanup_test_records(created_user_ids)
        with connection() as conn:
            remaining = conn.execute(
                'SELECT count(*) AS total FROM users WHERE email = ANY(%s)',
                ([ADMIN_EMAIL, USER_EMAIL, RATE_LIMIT_EMAIL],),
            ).fetchone()['total']
            assert remaining == 0, f'Expected 0 leftover test users, got {remaining}'
        print('CLEANUP VERIFIED: 0 test rows left in database.')


if __name__ == '__main__':
    main()
