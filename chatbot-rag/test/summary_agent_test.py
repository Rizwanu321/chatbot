"""Unit and integration checks for Phase 2 Document Summary Agent & sequential chunk fetching."""
import sys
import uuid
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient

from app import aws as app_aws
from app import email_service
from app import main as app_main
from app import vector as app_vector
from app.agents import supervisor
from app.agents.summary_agent import extract_summary_topic
from app.auth import login_rate_limiter
from app.db import connection
from app.guardrails import OUTPUT_BLOCKED_MESSAGE

USER_EMAIL = 'summary.user.verify@example.com'
OTHER_EMAIL = 'summary.other.verify@example.com'
ALL_EMAILS = [USER_EMAIL, OTHER_EMAIL]


def cleanup(user_ids: list[str], doc_ids: list[str], conv_ids: list[str]) -> None:
    with connection() as conn:
        if conv_ids:
            conn.execute('DELETE FROM chat_messages WHERE conversation_id = ANY(%s::uuid[])', (conv_ids,))
            conn.execute('DELETE FROM conversations WHERE id = ANY(%s::uuid[])', (conv_ids,))
        if doc_ids:
            conn.execute('DELETE FROM documents WHERE id = ANY(%s::uuid[])', (doc_ids,))
        if user_ids:
            conn.execute('DELETE FROM approvals WHERE requester = ANY(%s) OR reviewer = ANY(%s)', (user_ids, user_ids))
            conn.execute('DELETE FROM chat_messages WHERE user_id = ANY(%s)', (user_ids,))
            conn.execute('DELETE FROM conversations WHERE user_id = ANY(%s)', (user_ids,))
            conn.execute('DELETE FROM documents WHERE owner_sub = ANY(%s)', (user_ids,))
        actors = [*ALL_EMAILS, *user_ids]
        conn.execute('DELETE FROM audit_events WHERE actor = ANY(%s)', (actors,))
        conn.execute('DELETE FROM users WHERE email = ANY(%s)', (ALL_EMAILS,))
    login_rate_limiter.clear_all()
    email_service.email_rate_limiter.clear_all()


def test_stratified_and_fetch_ordering() -> None:
    assert app_vector.select_stratified_indices(5, 12) == [0, 1, 2, 3, 4]
    long_indices = app_vector.select_stratified_indices(40, 12)
    assert len(long_indices) == 12
    assert long_indices[0] == 0 and long_indices[-1] == 39
    assert long_indices == sorted(set(long_indices))

    doc_id = str(uuid.uuid4())

    class _FakeIndex:
        def fetch(self, ids, namespace=None):
            vectors = {}
            for vid in ids:
                idx = int(vid.rsplit(':', 1)[-1])
                owner = 'user-owner' if idx != 1 else 'attacker-other'
                vectors[vid] = SimpleNamespace(
                    metadata={
                        'document_id': doc_id,
                        'title': 'Test.pdf',
                        'page': idx + 1,
                        'text': f'Chunk {idx} content',
                        'owner_sub': owner,
                    }
                )
            return SimpleNamespace(vectors=vectors)

    with patch.object(app_vector, 'index', return_value=_FakeIndex()):
        chunks = app_vector.fetch_document_chunks(
            'default-workspace',
            'user-owner',
            doc_id,
            current_version=1,
            chunk_count=4,
            max_chunks=12,
        )
    # Chunk 1 belonged to another user and must be filtered out; order 0, 2, 3 preserved.
    assert [c['chunk_index'] for c in chunks] == [0, 2, 3]


def test_topic_extraction_and_supervisor_routing() -> None:
    assert extract_summary_topic('Summarize Rizwanu_Rahman.pdf', 'Rizwanu_Rahman.pdf') is None
    assert extract_summary_topic('Summarize the key takeaways from my uploaded documents') is None
    topic = extract_summary_topic('Summarize the leave approval rules in Handbook.pdf', 'Handbook.pdf')
    assert topic and 'leave' in topic.lower() and 'approval' in topic.lower()

    sample_docs = [
        {'id': 'doc-1', 'title': 'Rizwanu_Rahman.pdf', 'current_version': 1, 'chunk_count': 4},
        {'id': 'doc-2', 'title': 'Handbook.pdf', 'current_version': 1, 'chunk_count': 8},
    ]
    p = SimpleNamespace(tenant='default-workspace', subject='u-1', groups=('workspace',))
    with patch.object(supervisor, 'list_ready_documents', return_value=sample_docs):
        with patch.object(supervisor, '_llm_supervisor_classify') as llm_mock:
            r1 = supervisor.route_request(p, 'Summarize Rizwanu_Rahman.pdf')
            assert llm_mock.call_count == 0
            assert r1.agent == 'summary_agent'
            assert r1.document_id == 'doc-1'
            assert r1.requires_approval is False

            r2 = supervisor.route_request(p, 'Summarize the key takeaways from my uploaded documents')
            assert r2.agent == 'summary_agent'
            assert r2.document_id is None

            r3 = supervisor.route_request(p, 'Summarize Missing_File.pdf')
            assert r3.missing_requested_filename == 'Missing_File.pdf'


def main() -> None:
    test_stratified_and_fetch_ordering()
    test_topic_extraction_and_supervisor_routing()

    user_ids: list[str] = []
    doc_ids: list[str] = []
    conv_ids: list[str] = []
    cleanup(user_ids, doc_ids, conv_ids)

    try:
        client = TestClient(app_main.app)

        r_user = client.post('/api/auth/register', json={
            'full_name': 'Summary User',
            'email': USER_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_user.status_code == 201, r_user.text
        user_id = r_user.json()['user']['id']
        user_ids.append(user_id)
        user_headers = {'Authorization': f"Bearer {r_user.json()['access_token']}"}

        # Seed two ready documents for the user: one short (3 chunks), one long (30 chunks)
        doc_a = str(uuid.uuid4())
        doc_b = str(uuid.uuid4())
        doc_ids.extend([doc_a, doc_b])
        with connection() as conn:
            conn.execute(
                """INSERT INTO documents(id, tenant_id, title, owner_sub, allowed_groups, s3_key, status, current_version, chunk_count)
                   VALUES (%s, 'default-workspace', 'Doc_A.pdf', %s, ARRAY['workspace']::text[], %s, 'ready', 1, 3),
                          (%s, 'default-workspace', 'Long_Doc_B.pdf', %s, ARRAY['workspace']::text[], %s, 'ready', 1, 30)""",
                (
                    doc_a,
                    user_id,
                    f'tenants/default-workspace/users/{user_id}/documents/{doc_a}/v1.pdf',
                    doc_b,
                    user_id,
                    f'tenants/default-workspace/users/{user_id}/documents/{doc_b}/v1.pdf',
                ),
            )

        fetched_calls: list[dict] = []

        class _FakePineconeIndex:
            def fetch(self, ids, namespace=None):
                fetched_calls.append({'ids': list(ids), 'namespace': namespace})
                vectors = {}
                for vid in ids:
                    did, _ver, idx_str = vid.split(':')
                    idx = int(idx_str)
                    title = 'Doc_A.pdf' if did == doc_a else 'Long_Doc_B.pdf'
                    vectors[vid] = SimpleNamespace(
                        metadata={
                            'document_id': did,
                            'title': title,
                            'page': idx + 1,
                            'text': f'{title} section {idx} details.',
                            'owner_sub': user_id,
                        }
                    )
                return SimpleNamespace(vectors=vectors)

            def query(self, vector=None, top_k=5, include_metadata=True, namespace=None, filter=None):
                return SimpleNamespace(
                    matches=[
                        SimpleNamespace(
                            id=f'{doc_a}:1:1',
                            score=0.82,
                            metadata={
                                'document_id': doc_a,
                                'title': 'Doc_A.pdf',
                                'page': 2,
                                'text': 'Doc_A.pdf section 1 details.',
                                'owner_sub': user_id,
                            },
                        )
                    ]
                )

        class _FakeLLM:
            def __init__(self, reply_text: str) -> None:
                self._reply = reply_text
                self.calls: list[dict] = []
                self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

            def _create(self, **kwargs):
                self.calls.append(kwargs)
                return SimpleNamespace(
                    choices=[SimpleNamespace(message=SimpleNamespace(content=self._reply))]
                )

        # 1. Single-document summary (short) -> sequential fetch, 0 embed calls
        with (
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, 'embed') as embed_mock,
            patch.object(app_aws, '_llm', return_value=_FakeLLM('**Overview**\nDoc_A covers section 0 [1] through section 2 [3].')),
        ):
            res_a = client.post('/api/chat', headers=user_headers, json={'question': 'Summarize Doc_A.pdf'})
            assert embed_mock.call_count == 0
        assert res_a.status_code == 200, res_a.text
        body_a = res_a.json()
        assert body_a['status'] == 'answered'
        assert body_a['agent'] == 'summary_agent'
        assert [s['page'] for s in body_a['sources']] == [1, 3]
        assert body_a['sources'][0]['title'] == 'Doc_A.pdf'
        conv_ids.append(body_a['conversation_id'])

        # 2. Long-document summary (30 chunks) -> stratified start/middle/end fetch
        fetched_calls.clear()
        with (
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, '_llm', return_value=_FakeLLM('Summary spans beginning [1] to end [12].')),
        ):
            res_b = client.post('/api/chat', headers=user_headers, json={'question': 'Give me an executive summary of Long_Doc_B.pdf'})
        assert res_b.status_code == 200, res_b.text
        body_b = res_b.json()
        assert body_b['status'] == 'answered'
        assert body_b['agent'] == 'summary_agent'
        assert len(fetched_calls) == 1
        assert f'{doc_b}:1:0' in fetched_calls[0]['ids']
        assert f'{doc_b}:1:29' in fetched_calls[0]['ids']
        conv_ids.append(body_b['conversation_id'])

        # 3. Multi-document workspace summary -> fetches chunks from BOTH Doc_A.pdf and Long_Doc_B.pdf
        fetched_calls.clear()
        multi_llm = _FakeLLM('Both Doc_A [1] and Long_Doc_B [7] contain key insights.')
        with (
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, '_llm', return_value=multi_llm),
        ):
            res_multi = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'Summarize the key takeaways from my uploaded documents'},
            )
        assert res_multi.status_code == 200, res_multi.text
        body_multi = res_multi.json()
        assert body_multi['status'] == 'answered'
        assert body_multi['agent'] == 'summary_agent'
        cited_titles = {s['title'] for s in body_multi['sources']}
        assert cited_titles == {'Doc_A.pdf', 'Long_Doc_B.pdf'}
        assert len(multi_llm.calls) == 1
        assert multi_llm.calls[0]['max_completion_tokens'] >= 2400
        sys_msg = multi_llm.calls[0]['messages'][0]['content']
        assert 'do NOT use tables' in sys_msg and 'bullet points' in sys_msg
        conv_ids.append(body_multi['conversation_id'])

        # 3b. Multi-doc summary when LLM omits inline [1]/[2] citations -> both docs still attributed
        with (
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(
                app_aws,
                '_llm',
                return_value=_FakeLLM(
                    'Overall synthesis across both uploaded documents without explicit bracket citations.\n'
                    '1. Doc_A covers section details.\n2. Long_Doc_B covers extended sections.'
                ),
            ),
        ):
            res_uncited = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'Summarize the key takeaways from my uploaded documents'},
            )
        assert res_uncited.status_code == 200, res_uncited.text
        body_uncited = res_uncited.json()
        assert body_uncited['status'] == 'answered'
        assert {s['title'] for s in body_uncited['sources']} == {'Doc_A.pdf', 'Long_Doc_B.pdf'}
        assert all(s['score'] is None and s['retrieval_mode'] == 'sequential' for s in body_uncited['sources'])
        conv_ids.append(body_uncited['conversation_id'])

        # 3c. Multi-doc summary when LLM cites only [1] -> second doc is not silently dropped
        with (
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, '_llm', return_value=_FakeLLM('Doc_A has key details [1], and Long_Doc_B also contributes.')),
        ):
            res_partial = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'Summarize the key takeaways from my uploaded documents'},
            )
        assert res_partial.status_code == 200, res_partial.text
        body_partial = res_partial.json()
        assert body_partial['status'] == 'answered'
        assert {s['title'] for s in body_partial['sources']} == {'Doc_A.pdf', 'Long_Doc_B.pdf'}
        conv_ids.append(body_partial['conversation_id'])

        # 3d. Single-doc topic_doc summary -> verifies p.tenant fix without TypeError
        with (
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, 'embed', return_value=[0.1] * 384),
            patch.object(app_aws, '_llm', return_value=_FakeLLM('Section details in Doc_A are covered on page 2 [2].')),
        ):
            res_topic = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'Summarize section details in Doc_A.pdf'},
            )
        assert res_topic.status_code == 200, res_topic.text
        body_topic = res_topic.json()
        assert body_topic['status'] == 'answered'
        assert body_topic['agent'] == 'summary_agent'
        assert any(s['title'] == 'Doc_A.pdf' for s in body_topic['sources'])
        conv_ids.append(body_topic['conversation_id'])

        # 4. Missing filename returns clean no_evidence without pulling unrelated docs
        res_missing = client.post(
            '/api/chat',
            headers=user_headers,
            json={'question': 'Summarize NonExistent_File.pdf'},
        )
        assert res_missing.status_code == 200
        missing_body = res_missing.json()
        assert missing_body['status'] == 'no_evidence'
        assert missing_body['sources'] == []
        assert 'NonExistent_File.pdf' in missing_body['answer']
        conv_ids.append(missing_body['conversation_id'])

        # 5. Output guardrail blocks secret leaks inside summary output
        with (
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, '_llm', return_value=_FakeLLM('AWS key is AKIAIOSFODNN7EXAMPLE [1].')),
        ):
            res_blk = client.post('/api/chat', headers=user_headers, json={'question': 'Summarize Doc_A.pdf'})
        assert res_blk.status_code == 200
        blk_body = res_blk.json()
        assert blk_body['status'] == 'guardrail_blocked'
        assert blk_body['answer'] == OUTPUT_BLOCKED_MESSAGE
        assert blk_body['sources'] == []
        conv_ids.append(blk_body['conversation_id'])

        # 6. Email Agent summary uses sequential chunk fetch instead of embedding search
        fetched_calls.clear()
        with (
            patch.object(
                supervisor,
                '_llm_supervisor_classify',
                return_value={
                    'agent': 'email_agent',
                    'recipient_email': 'rizwanurahman321@gmail.com',
                    'document_title': 'Doc_A.pdf',
                    'content_query': 'Summarize Doc_A.pdf',
                    'subject_hint': 'Summary of Doc_A.pdf',
                },
            ),
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, 'embed') as email_embed_mock,
            patch.object(app_aws, '_llm', return_value=_FakeLLM('{"subject": "Doc_A Summary", "body": "Summary [1]."}')),
        ):
            res_email = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'Send the summary of Doc_A.pdf to rizwanurahman321@gmail.com'},
            )
            assert email_embed_mock.call_count == 0
        assert res_email.status_code == 200, res_email.text
        assert res_email.json()['status'] == 'pending_approval'
        assert any(f'{doc_a}:1:0' in call['ids'] for call in fetched_calls)
        conv_ids.append(res_email.json()['conversation_id'])

        print('ALL PHASE 2 SUMMARY AGENT CHECKS PASSED!')
    finally:
        cleanup(user_ids, doc_ids, conv_ids)


if __name__ == '__main__':
    main()
