"""End-to-end verification of strict per-user isolation, CRUD endpoints, RBAC, and cleanup."""
import sys
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from app import main as app_main
from app import vector as app_vector
from app.auth import login_rate_limiter
from app.db import connection


ADMIN_EMAIL = 'iso.admin.verify@example.com'
USER_B_EMAIL = 'iso.userb.verify@example.com'
USER_C_EMAIL = 'iso.userc.verify@example.com'
ALL_EMAILS = [ADMIN_EMAIL, USER_B_EMAIL, USER_C_EMAIL]


def cleanup(user_ids: list[str], doc_ids: list[str], conv_ids: list[str]) -> None:
    with connection() as conn:
        if conv_ids:
            conn.execute('DELETE FROM chat_messages WHERE conversation_id = ANY(%s::uuid[])', (conv_ids,))
            conn.execute('DELETE FROM conversations WHERE id = ANY(%s::uuid[])', (conv_ids,))
        if doc_ids:
            conn.execute('DELETE FROM documents WHERE id = ANY(%s::uuid[])', (doc_ids,))
        if user_ids:
            conn.execute('DELETE FROM feedback WHERE actor = ANY(%s)', (user_ids,))
            conn.execute('DELETE FROM approvals WHERE requester = ANY(%s)', (user_ids,))
            conn.execute('DELETE FROM chat_messages WHERE user_id = ANY(%s)', (user_ids,))
            conn.execute('DELETE FROM conversations WHERE user_id = ANY(%s)', (user_ids,))
            conn.execute('DELETE FROM documents WHERE owner_sub = ANY(%s)', (user_ids,))
        actors = [*ALL_EMAILS, *user_ids]
        conn.execute('DELETE FROM audit_events WHERE actor = ANY(%s)', (actors,))
        conn.execute('DELETE FROM users WHERE email = ANY(%s)', (ALL_EMAILS,))
    login_rate_limiter.clear_all()


class _FakeS3:
    def __init__(self) -> None:
        self.deleted_keys: list[str] = []
        self.presigned_calls: list[dict] = []

    def generate_presigned_url(self, op: str, Params: dict, ExpiresIn: int = 300) -> str:
        self.presigned_calls.append({'op': op, 'Params': dict(Params), 'ExpiresIn': ExpiresIn})
        return f'https://s3.example.test/{op}/{Params["Key"]}?exp={ExpiresIn}'

    def delete_object(self, Bucket: str, Key: str) -> dict:
        self.deleted_keys.append(Key)
        return {'DeleteMarker': True}


def main() -> None:
    user_ids: list[str] = []
    doc_ids: list[str] = []
    conv_ids: list[str] = []
    cleanup(user_ids, doc_ids, conv_ids)

    try:
        # 1. Verify Pinecone vector search filter strictly enforces owner_sub
        captured_queries: list[dict] = []

        class _FakeIndex:
            def query(self, **kwargs):
                captured_queries.append(kwargs)
                return SimpleNamespace(matches=[])

        with patch.object(app_vector, 'index', return_value=_FakeIndex()):
            app_vector.search('default-workspace', [0.1, 0.2], ('workspace',), 'user-123')
        assert len(captured_queries) == 1
        assert captured_queries[0]['filter'] == {'owner_sub': {'$eq': 'user-123'}}

        client = TestClient(app_main.app)

        # 2. Register Admin, User B, and User C
        r_a = client.post('/api/auth/register', json={
            'full_name': 'Isolation Admin',
            'email': ADMIN_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_a.status_code == 201, r_a.text
        admin_id = r_a.json()['user']['id']
        user_ids.append(admin_id)
        admin_token = r_a.json()['access_token']
        if 'admin' not in r_a.json()['user']['roles']:
            with connection() as conn:
                conn.execute(
                    "UPDATE users SET roles = ARRAY['admin']::text[] WHERE id = %s",
                    (admin_id,),
                )
            r_a_login = client.post('/api/auth/login', json={
                'email': ADMIN_EMAIL,
                'password': 'StrongPassword1',
            })
            assert r_a_login.status_code == 200
            admin_token = r_a_login.json()['access_token']
        admin_headers = {'Authorization': f'Bearer {admin_token}'}

        r_b = client.post('/api/auth/register', json={
            'full_name': 'User Beta',
            'email': USER_B_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_b.status_code == 201, r_b.text
        user_b_id = r_b.json()['user']['id']
        b_headers = {'Authorization': f"Bearer {r_b.json()['access_token']}"}
        user_ids.append(user_b_id)

        r_c = client.post('/api/auth/register', json={
            'full_name': 'User Gamma',
            'email': USER_C_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_c.status_code == 201, r_c.text
        user_c_id = r_c.json()['user']['id']
        c_headers = {'Authorization': f"Bearer {r_c.json()['access_token']}"}
        user_ids.append(user_c_id)

        # 3. PUT /api/auth/me profile & password update
        bad_pw = client.put('/api/auth/me', headers=b_headers, json={
            'current_password': 'WrongPassword1',
            'new_password': 'NewStrongPassword2',
        })
        assert bad_pw.status_code == 400

        r_upd = client.put('/api/auth/me', headers=b_headers, json={
            'full_name': 'User Beta Updated',
            'current_password': 'StrongPassword1',
            'new_password': 'NewStrongPassword2',
        })
        assert r_upd.status_code == 200, r_upd.text
        assert r_upd.json()['full_name'] == 'User Beta Updated'

        r_relogin = client.post('/api/auth/login', json={
            'email': USER_B_EMAIL,
            'password': 'NewStrongPassword2',
        })
        assert r_relogin.status_code == 200
        b_headers = {'Authorization': f"Bearer {r_relogin.json()['access_token']}"}

        # 4. Strict per-user Document CRUD (User B vs User C)
        fake_s3 = _FakeS3()
        deleted_vector_calls: list[tuple[str, list[str]]] = []

        with patch.object(app_main, 'client', return_value=fake_s3), \
             patch.object(app_main, 'delete_document', side_effect=lambda t, ids: deleted_vector_calls.append((t, ids))):

            up_b = client.post('/api/documents/uploads', headers=b_headers, json={'filename': 'b_secret.pdf'})
            assert up_b.status_code == 200, up_b.text
            doc_b_id = up_b.json()['document_id']
            doc_ids.append(doc_b_id)
            assert f'/users/{user_b_id}/documents/{doc_b_id}/' in up_b.json()['upload_url']

            # User B sees doc_b; User C does NOT
            assert [d['id'] for d in client.get('/api/documents', headers=b_headers).json()['documents']] == [doc_b_id]
            assert client.get('/api/documents', headers=c_headers).json()['documents'] == []

            # Cross-user GET, PUT, complete, DELETE all return 404 for User C
            assert client.get(f'/api/documents/{doc_b_id}', headers=c_headers).status_code == 404
            assert client.put(f'/api/documents/{doc_b_id}', headers=c_headers, json={'title': 'hijack'}).status_code == 404
            assert client.post('/api/documents/complete', headers=c_headers, json={'document_id': doc_b_id}).status_code == 404
            assert client.delete(f'/api/documents/{doc_b_id}', headers=c_headers).status_code == 404

            # User B can GET (with view_url, download_url, content_type) and PUT (rename)
            g_b = client.get(f'/api/documents/{doc_b_id}', headers=b_headers)
            assert g_b.status_code == 200 and g_b.json()['download_url']
            doc_detail = g_b.json()
            assert doc_detail['view_url']
            assert doc_detail['content_type'] == 'application/pdf'
            get_calls = [c for c in fake_s3.presigned_calls if c['op'] == 'get_object']
            assert any(
                c['Params'].get('ResponseContentType') == 'application/pdf'
                and str(c['Params'].get('ResponseContentDisposition', '')).startswith('inline;')
                for c in get_calls
            )
            assert any(
                c['Params'].get('ResponseContentType') == 'application/pdf'
                and str(c['Params'].get('ResponseContentDisposition', '')).startswith('attachment;')
                for c in get_calls
            )
            p_b = client.put(f'/api/documents/{doc_b_id}', headers=b_headers, json={'title': 'b_renamed.pdf'})
            assert p_b.status_code == 200 and p_b.json()['title'] == 'b_renamed.pdf'

            # 5. Strict per-user Conversations & Chat CRUD (including persisted sources & document_id guard)
            sample_sources = [{
                'index': 1,
                'document_id': doc_b_id,
                'title': 'b_renamed.pdf',
                'page': 2,
                'excerpt': 'Secret policy summary excerpt',
                'score': 0.912,
            }]
            with patch.object(app_main, 'chat', return_value={'answer': 'Private answer for B [1]', 'sources': sample_sources, 'status': 'answered'}):
                chat_b = client.post('/api/chat', headers=b_headers, json={'question': 'Summarize my secret document'})
                assert chat_b.status_code == 200, chat_b.text
                conv_b_id = chat_b.json()['conversation_id']
                msg_b_id = chat_b.json()['message_id']
                assert isinstance(msg_b_id, int)
                conv_ids.append(conv_b_id)

                # Cross-user document_id filter on /api/chat is rejected with 404
                assert client.post('/api/chat', headers=c_headers, json={
                    'question': 'Query B document',
                    'document_id': doc_b_id,
                }).status_code == 404

                # User C cannot list, read, append to, rename, or delete User B's conversation
                assert client.get('/api/conversations', headers=c_headers).json()['conversations'] == []
                assert client.get(f'/api/conversations/{conv_b_id}/messages', headers=c_headers).status_code == 404
                assert client.post('/api/chat', headers=c_headers, json={
                    'question': 'Read B history',
                    'conversation_id': conv_b_id,
                }).status_code == 404
                assert client.put(f'/api/conversations/{conv_b_id}', headers=c_headers, json={'title': 'hijack'}).status_code == 404
                assert client.delete(f'/api/conversations/{conv_b_id}', headers=c_headers).status_code == 404

            # User B can list, read messages (with persisted sources & status), and rename their conversation
            convs_b = client.get('/api/conversations', headers=b_headers).json()['conversations']
            assert [c['id'] for c in convs_b] == [conv_b_id]
            msgs_b = client.get(f'/api/conversations/{conv_b_id}/messages', headers=b_headers).json()['messages']
            assert len(msgs_b) == 2
            assert msgs_b[1]['sources'][0]['title'] == 'b_renamed.pdf'
            assert msgs_b[1]['sources'][0]['page'] == 2
            assert msgs_b[1]['status'] == 'answered'
            ren_c = client.put(f'/api/conversations/{conv_b_id}', headers=b_headers, json={'title': 'Secret Doc Summary'})
            assert ren_c.status_code == 200 and ren_c.json()['title'] == 'Secret Doc Summary'

            # 6. Strict per-user Feedback CRUD, message_id upsert, & cross-user protection
            assert client.post('/api/feedback', headers=c_headers, json={
                'document_id': doc_b_id, 'rating': 1, 'note': 'cross user doc',
            }).status_code == 404
            assert client.post('/api/feedback', headers=c_headers, json={
                'conversation_id': conv_b_id, 'rating': 1, 'note': 'cross user conv',
            }).status_code == 404
            assert client.post('/api/feedback', headers=c_headers, json={
                'message_id': msg_b_id, 'rating': 1, 'note': 'cross user msg',
            }).status_code == 404

            fb_b = client.post('/api/feedback', headers=b_headers, json={
                'document_id': doc_b_id,
                'conversation_id': conv_b_id,
                'message_id': msg_b_id,
                'rating': 1,
                'note': 'Helpful answer',
            })
            assert fb_b.status_code == 200, fb_b.text
            fb_b_id = fb_b.json()['feedback']['id']

            # Switching vote from thumbs-up to thumbs-down updates the same row (no duplicates)
            fb_b_down = client.post('/api/feedback', headers=b_headers, json={
                'document_id': doc_b_id,
                'conversation_id': conv_b_id,
                'message_id': msg_b_id,
                'rating': -1,
                'note': 'Wrong document',
            })
            assert fb_b_down.status_code == 200, fb_b_down.text
            assert fb_b_down.json()['feedback']['id'] == fb_b_id
            assert fb_b_down.json()['feedback']['rating'] == -1

            # Verify persisted feedback_rating & feedback_note on conversation messages
            msgs_after_fb = client.get(f'/api/conversations/{conv_b_id}/messages', headers=b_headers).json()['messages']
            assert msgs_after_fb[1]['feedback_rating'] == -1
            assert msgs_after_fb[1]['feedback_note'] == 'Wrong document'

            fb_list_b = client.get('/api/feedback', headers=b_headers).json()
            assert len(fb_list_b['feedback']) == 1
            assert fb_list_b['summary']['total'] == 1
            assert fb_list_b['summary']['negative'] == 1
            assert fb_list_b['summary']['satisfaction_rate'] == 0.0
            fb_item = fb_list_b['feedback'][0]
            assert fb_item['document_title'] == 'b_renamed.pdf'
            assert fb_item['conversation_title'] == 'Secret Doc Summary'
            assert fb_item['message_excerpt']

            assert len(client.get('/api/feedback?rating=-1', headers=b_headers).json()['feedback']) == 1
            assert len(client.get('/api/feedback?rating=1', headers=b_headers).json()['feedback']) == 0

            # PUT /api/feedback/{id}: cross-user 404, owner 200
            assert client.put(f'/api/feedback/{fb_b_id}', headers=c_headers, json={'rating': 1, 'note': 'hijack'}).status_code == 404
            fb_put = client.put(f'/api/feedback/{fb_b_id}', headers=b_headers, json={'rating': 1, 'note': 'Updated note'})
            assert fb_put.status_code == 200 and fb_put.json()['rating'] == 1 and fb_put.json()['note'] == 'Updated note'

            assert client.get('/api/feedback', headers=c_headers).json()['feedback'] == []
            assert client.delete(f'/api/feedback/{fb_b_id}', headers=c_headers).status_code == 404
            assert client.delete(f'/api/feedback/{fb_b_id}', headers=b_headers).status_code == 200

            # 7. Approvals /me & Admin guard on /api/admin/metrics
            hitl_b = client.post('/api/chat', headers=b_headers, json={
                'question': 'Please export all records',
                'conversation_id': conv_b_id,
            })
            assert hitl_b.status_code == 200 and hitl_b.json()['status'] == 'pending_approval'
            assert hitl_b.json()['conversation_id'] == conv_b_id
            assert len(client.get('/api/approvals/me', headers=b_headers).json()['approvals']) == 1
            assert client.get('/api/approvals/me', headers=c_headers).json()['approvals'] == []

            assert client.get('/api/admin/metrics', headers=b_headers).status_code == 403
            admin_metrics = client.get('/api/admin/metrics', headers=admin_headers)
            assert admin_metrics.status_code == 200
            metrics_body = admin_metrics.json()
            assert 'documents' in metrics_body and 'feedback' in metrics_body
            assert 'summary' in metrics_body and 'total_users' in metrics_body['summary']
            assert 'system' in metrics_body and metrics_body['system']['db_healthy'] is True
            assert 'recent_audit' in metrics_body and isinstance(metrics_body['recent_audit'], list)

            # 8. User B deletes own conversation and own document
            del_conv = client.delete(f'/api/conversations/{conv_b_id}', headers=b_headers)
            assert del_conv.status_code == 200 and del_conv.json()['deleted'] is True
            assert client.get('/api/conversations', headers=b_headers).json()['conversations'] == []

            del_doc = client.delete(f'/api/documents/{doc_b_id}', headers=b_headers)
            assert del_doc.status_code == 200 and del_doc.json()['deleted'] is True
            assert client.get('/api/documents', headers=b_headers).json()['documents'] == []
            assert len(fake_s3.deleted_keys) == 1

        print('ALL USER ISOLATION & CRUD CHECKS PASSED!')
    finally:
        cleanup(user_ids, doc_ids, conv_ids)
        with connection() as conn:
            rem_users = conn.execute('SELECT count(*) AS c FROM users WHERE email = ANY(%s)', (ALL_EMAILS,)).fetchone()['c']
            assert rem_users == 0, f'Leftover test users: {rem_users}'
        print('CLEANUP VERIFIED: 0 leftover test records.')


if __name__ == '__main__':
    main()
