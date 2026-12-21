"""Unit and integration checks for Option A HITL Approvals."""
import sys
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from app import main as app_main
from app.approvals import classify_approval_action
from app.auth import login_rate_limiter
from app.db import connection
from app.memory import history


ADMIN_EMAIL = 'hitl.admin.verify@example.com'
USER_EMAIL = 'hitl.user.verify@example.com'
OTHER_EMAIL = 'hitl.other.verify@example.com'
ALL_EMAILS = [ADMIN_EMAIL, USER_EMAIL, OTHER_EMAIL]


def cleanup(user_ids: list[str], conv_ids: list[str]) -> None:
    with connection() as conn:
        if conv_ids:
            conn.execute('DELETE FROM chat_messages WHERE conversation_id = ANY(%s::uuid[])', (conv_ids,))
            conn.execute('DELETE FROM conversations WHERE id = ANY(%s::uuid[])', (conv_ids,))
        if user_ids:
            conn.execute('DELETE FROM approvals WHERE requester = ANY(%s) OR reviewer = ANY(%s)', (user_ids, user_ids))
            conn.execute('DELETE FROM chat_messages WHERE user_id = ANY(%s)', (user_ids,))
            conn.execute('DELETE FROM conversations WHERE user_id = ANY(%s)', (user_ids,))
        actors = [*ALL_EMAILS, *user_ids]
        conn.execute('DELETE FROM audit_events WHERE actor = ANY(%s)', (actors,))
        conn.execute('DELETE FROM users WHERE email = ANY(%s)', (ALL_EMAILS,))
    login_rate_limiter.clear_all()


def test_classifier() -> None:
    triggered = [
        ('Please export all records', 'export_action'),
        ('Export employee salaries to csv', 'export_action'),
        ('Delete all my uploaded documents', 'delete_action'),
        ('Please delete the compliance file', 'delete_action'),
        ('Send this summary to external@partner.com', 'external_send'),
        ('Update the leave policy to 30 days', 'policy_change'),
    ]
    for q, expected in triggered:
        actual = classify_approval_action(q)
        assert actual == expected, f'Expected {expected} for {q!r}, got {actual!r}'

    benign = [
        'What is the deletion policy in my uploaded PDF?',
        'Explain the export compliance rules in the handbook',
        'Summarize how policy updates are reviewed',
        'What does the document say about sending reports to finance?',
    ]
    for q in benign:
        actual = classify_approval_action(q)
        assert actual is None, f'Unexpected HITL trigger for informational question {q!r}: {actual}'


def main() -> None:
    test_classifier()

    user_ids: list[str] = []
    conv_ids: list[str] = []
    cleanup(user_ids, conv_ids)

    try:
        client = TestClient(app_main.app)

        r_admin = client.post('/api/auth/register', json={
            'full_name': 'HITL Admin',
            'email': ADMIN_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_admin.status_code == 201, r_admin.text
        admin_id = r_admin.json()['user']['id']
        user_ids.append(admin_id)
        if 'admin' not in r_admin.json()['user']['roles']:
            with connection() as conn:
                conn.execute(
                    "UPDATE users SET roles = ARRAY['admin', 'user']::text[] WHERE id = %s",
                    (admin_id,),
                )
        admin_login = client.post('/api/auth/login', json={'email': ADMIN_EMAIL, 'password': 'StrongPassword1'})
        assert admin_login.status_code == 200
        admin_headers = {'Authorization': f"Bearer {admin_login.json()['access_token']}"}

        r_user = client.post('/api/auth/register', json={
            'full_name': 'HITL Requester',
            'email': USER_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_user.status_code == 201, r_user.text
        user_id = r_user.json()['user']['id']
        user_ids.append(user_id)
        user_headers = {'Authorization': f"Bearer {r_user.json()['access_token']}"}

        r_other = client.post('/api/auth/register', json={
            'full_name': 'HITL Other',
            'email': OTHER_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_other.status_code == 201, r_other.text
        other_id = r_other.json()['user']['id']
        user_ids.append(other_id)
        other_headers = {'Authorization': f"Bearer {r_other.json()['access_token']}"}

        # 1. Request triggers HITL, persists conversation + pending message, excluded from LLM history
        res_pending = client.post('/api/chat', headers=user_headers, json={'question': 'Please export all records'})
        assert res_pending.status_code == 200, res_pending.text
        body = res_pending.json()
        assert body['status'] == 'pending_approval'
        assert body['approval_status'] == 'pending'
        assert body['approval_trigger_reason'] == 'export_action'
        conv_id = body['conversation_id']
        conv_ids.append(conv_id)
        approval_id = body['approval_id']
        msg_id = body['message_id']
        assert conv_id and approval_id and msg_id

        assert history('default-workspace', user_id, conv_id) == []

        msgs = client.get(f'/api/conversations/{conv_id}/messages', headers=user_headers).json()['messages']
        assert len(msgs) == 2
        assert msgs[1]['status'] == 'pending_approval'
        assert msgs[1]['approval_id'] == approval_id
        assert msgs[1]['approval_status'] == 'pending'

        # 2. Admin list returns requester identity, summary counts, and supports status filter
        admin_list = client.get('/api/approvals?status=pending', headers=admin_headers)
        assert admin_list.status_code == 200
        list_json = admin_list.json()
        assert list_json['summary']['pending'] >= 1
        item = next(a for a in list_json['approvals'] if a['id'] == approval_id)
        assert item['requester_name'] == 'HITL Requester'
        assert item['requester_email'] == USER_EMAIL
        assert item['trigger_reason'] == 'export_action'

        # 3. Admin approves with note -> Option A executes RAG using REQUESTER's Principal
        captured_principals = []

        def _fake_chat(principal, question, prior=None, document_id=None):
            captured_principals.append(principal)
            return {
                'answer': 'Export procedures are documented in Section 2 [1].',
                'sources': [{'index': 1, 'document_id': 'doc-1', 'title': 'Handbook.pdf', 'page': 2, 'excerpt': '...', 'score': 0.9}],
                'status': 'answered',
            }

        with patch.object(app_main, 'chat', side_effect=_fake_chat):
            dec = client.post(
                f'/api/approvals/{approval_id}/decision',
                headers=admin_headers,
                json={'approve': True, 'note': 'Verified business need'},
            )
        assert dec.status_code == 200, dec.text
        dec_json = dec.json()
        assert dec_json['status'] == 'approved'
        assert dec_json['executed'] is True
        assert dec_json['decision_note'] == 'Verified business need'
        assert dec_json['result_answer'] == 'Export procedures are documented in Section 2 [1].'
        assert len(captured_principals) == 1
        assert captured_principals[0].subject == user_id
        assert captured_principals[0].admin is False

        # Linked chat message is updated with approved answer, sources, and note
        msgs_after = client.get(f'/api/conversations/{conv_id}/messages', headers=user_headers).json()['messages']
        assert msgs_after[1]['status'] == 'answered'
        assert msgs_after[1]['content'] == 'Export procedures are documented in Section 2 [1].'
        assert msgs_after[1]['approval_status'] == 'approved'
        assert msgs_after[1]['approval_note'] == 'Verified business need'
        assert len(msgs_after[1]['sources']) == 1

        # Duplicate decision returns 409 Conflict
        dup = client.post(f'/api/approvals/{approval_id}/decision', headers=admin_headers, json={'approve': False})
        assert dup.status_code == 409

        # Requester cannot delete already-decided approval (409)
        assert client.delete(f'/api/approvals/{approval_id}', headers=user_headers).status_code == 409

        # 4. Rejection flow
        res_del = client.post('/api/chat', headers=user_headers, json={'question': 'Delete all my uploaded documents'})
        assert res_del.status_code == 200
        conv_ids.append(res_del.json()['conversation_id'])
        rej_id = res_del.json()['approval_id']

        rej = client.post(
            f'/api/approvals/{rej_id}/decision',
            headers=admin_headers,
            json={'approve': False, 'note': 'Not authorized'},
        )
        assert rej.status_code == 200 and rej.json()['status'] == 'rejected' and rej.json()['executed'] is False

        rej_msgs = client.get(f"/api/conversations/{res_del.json()['conversation_id']}/messages", headers=user_headers).json()['messages']
        assert rej_msgs[1]['status'] == 'approval_rejected'
        assert rej_msgs[1]['approval_status'] == 'rejected'
        assert rej_msgs[1]['approval_note'] == 'Not authorized'
        assert rej_msgs[1]['sources'] == []

        # 5. Requester cancel own pending + cross-user protection
        res_cancel = client.post('/api/chat', headers=user_headers, json={'question': 'Update the compliance policy'})
        assert res_cancel.status_code == 200
        cancel_conv = res_cancel.json()['conversation_id']
        conv_ids.append(cancel_conv)
        cancel_id = res_cancel.json()['approval_id']

        assert client.delete(f'/api/approvals/{cancel_id}', headers=other_headers).status_code == 404
        assert client.delete(f'/api/approvals/{cancel_id}', headers=user_headers).status_code == 200
        cancel_msgs = client.get(f'/api/conversations/{cancel_conv}/messages', headers=user_headers).json()['messages']
        assert cancel_msgs[1]['status'] == 'approval_rejected'

        print('ALL OPTION A APPROVAL CHECKS PASSED!')
    finally:
        cleanup(user_ids, conv_ids)


if __name__ == '__main__':
    main()
