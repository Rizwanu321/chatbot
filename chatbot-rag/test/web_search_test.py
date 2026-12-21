"""Integration checks for Tavily Web/Hybrid search, capabilities, guardrails, email preservation, and full-text chat search."""
import json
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
from app import config as app_config
from app import email_service
from app import main as app_main
from app import tavily_service
from app import vector as app_vector
from app.agents.email_agent import _verify_live_sources
from app.agents.supervisor import route_request
from app.auth import Principal, login_rate_limiter
from app.db import connection
from app.guardrails import OUTPUT_BLOCKED_MESSAGE

USER_EMAIL = 'websearch.user.verify@example.com'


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
        actors = [USER_EMAIL, *user_ids]
        conn.execute('DELETE FROM audit_events WHERE actor = ANY(%s)', (actors,))
        conn.execute('DELETE FROM users WHERE email = %s', (USER_EMAIL,))
    login_rate_limiter.clear_all()
    email_service.email_rate_limiter.clear_all()
    tavily_service.web_search_rate_limiter.clear_all()


def parse_sse_events(lines) -> list[tuple[str, dict]]:
    events: list[tuple[str, dict]] = []
    event_name = 'message'
    data_lines: list[str] = []
    for raw_line in lines:
        line = raw_line.decode('utf-8') if isinstance(raw_line, bytes) else raw_line
        if line == '':
            if data_lines:
                events.append((event_name, json.loads('\n'.join(data_lines))))
                event_name = 'message'
                data_lines = []
            continue
        if line.startswith('event:'):
            event_name = line[len('event:'):].strip()
        elif line.startswith('data:'):
            data_lines.append(line[len('data:'):].strip())
    if data_lines:
        events.append((event_name, json.loads('\n'.join(data_lines))))
    return events


class _FakeHttpResponse:
    def __init__(self, status_code: int, payload: dict) -> None:
        self.status_code = status_code
        self._payload = payload
        self.content = json.dumps(payload).encode('utf-8')
        self.text = json.dumps(payload)

    def json(self) -> dict:
        return self._payload


class _FakeStreamLLM:
    def __init__(self, chunks: list[str]) -> None:
        self._chunks = chunks
        self.chat = SimpleNamespace(completions=SimpleNamespace(create=self._create))

    def _create(self, **kwargs):
        if kwargs.get('stream'):
            return [
                SimpleNamespace(choices=[SimpleNamespace(delta=SimpleNamespace(content=part))])
                for part in self._chunks
            ]
        return SimpleNamespace(
            choices=[SimpleNamespace(message=SimpleNamespace(content=''.join(self._chunks)))]
        )


def _tavily_mock_response():
    return _FakeHttpResponse(
        200,
        {
            'results': [
                {
                    'title': 'Tavily Docs Overview',
                    'url': 'https://www.docs.tavily.com/overview',
                    'content': 'Tavily provides AI-ready web search results optimized for RAG agents.',
                    'score': 0.94,
                },
                {
                    'title': 'Bad Scheme Should Drop',
                    'url': 'javascript:alert(1)',
                    'content': 'Unsafe URL that must be filtered out.',
                    'score': 0.99,
                },
            ]
        },
    )


def main() -> None:
    user_ids: list[str] = []
    doc_ids: list[str] = []
    conv_ids: list[str] = []
    cleanup(user_ids, doc_ids, conv_ids)

    try:
        # Unit checks for query sanitizer and domain validator
        assert tavily_service.extract_domain('javascript:alert(1)') == ''
        assert tavily_service.extract_domain('https://www.example.com:8443/path?a=1') == 'example.com'
        scrubbed = tavily_service.sanitize_web_query('test AKIAIOSFODNN7EXAMPLE ' + 'word ' * 120)
        assert 'AKIAIOSFODNN7EXAMPLE' not in scrubbed
        assert len(scrubbed) <= 380

        client = TestClient(app_main.app)

        r_user = client.post('/api/auth/register', json={
            'full_name': 'Web Search User',
            'email': USER_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_user.status_code == 201, r_user.text
        user_id = r_user.json()['user']['id']
        user_ids.append(user_id)
        user_headers = {'Authorization': f"Bearer {r_user.json()['access_token']}"}

        doc_a = str(uuid.uuid4())
        doc_ids.append(doc_a)
        with connection() as conn:
            conn.execute(
                """INSERT INTO documents(id, tenant_id, title, owner_sub, allowed_groups, s3_key, status, current_version, chunk_count)
                   VALUES (%s, 'default-workspace', 'Leave_Policy.pdf', %s, ARRAY['workspace']::text[], %s, 'ready', 1, 1)""",
                (
                    doc_a,
                    user_id,
                    f'tenants/default-workspace/users/{user_id}/documents/{doc_a}/v1.pdf',
                ),
            )

        class _FakePineconeIndex:
            def query(self, vector=None, top_k=5, include_metadata=True, namespace=None, filter=None):
                return SimpleNamespace(
                    matches=[
                        SimpleNamespace(
                            id=f'{doc_a}:1:0',
                            score=0.92,
                            metadata={
                                'document_id': doc_a,
                                'title': 'Leave_Policy.pdf',
                                'page': 2,
                                'text': 'Employees receive 20 days of annual leave.',
                                'owner_sub': user_id,
                            },
                        )
                    ]
                )

        def _make_settings(**overrides):
            base = app_config.settings().model_copy(update=overrides)
            return base

        # 1. GET /api/chat/capabilities reflects TAVILY_API_KEY availability
        with patch.object(app_config, 'settings', return_value=_make_settings(tavily_api_key='')):
            cap_off = client.get('/api/chat/capabilities', headers=user_headers)
            assert cap_off.status_code == 200
            assert cap_off.json()['web_search_available'] is False

        with patch.object(app_config, 'settings', return_value=_make_settings(tavily_api_key='tvly-test-key')):
            cap_on = client.get('/api/chat/capabilities', headers=user_headers)
            assert cap_on.status_code == 200
            assert cap_on.json()['web_search_available'] is True

        # 2. Web search streaming emits web_searching -> generating -> deltas -> done and audits
        configured = _make_settings(tavily_api_key='tvly-test-key')
        with (
            patch.object(app_config, 'settings', return_value=configured),
            patch.object(tavily_service, 'settings', return_value=configured),
            patch('app.agents.web_search_agent.settings', return_value=configured),
            patch('app.agents.web_search_agent.is_web_search_configured', return_value=True),
            patch.object(tavily_service.httpx, 'post', return_value=_tavily_mock_response()),
            patch.object(
                app_aws,
                '_llm',
                return_value=_FakeStreamLLM(['Tavily is built ', 'for RAG agents [1].']),
            ),
        ):
            with client.stream(
                'POST',
                '/api/chat/stream',
                headers=user_headers,
                json={
                    'question': 'What is Tavily unique_searchable_token_xyz?',
                    'search_mode': 'web',
                },
            ) as resp:
                assert resp.status_code == 200
                web_events = parse_sse_events(resp.iter_lines())

        stages = [payload.get('stage') for name, payload in web_events if name == 'status']
        assert 'web_searching' in stages and 'generating' in stages
        done_web = web_events[-1][1]
        assert web_events[-1][0] == 'done'
        assert done_web['agent'] == 'web_search_agent'
        assert done_web['status'] == 'answered'
        assert len(done_web['sources']) == 1
        web_src = done_web['sources'][0]
        assert web_src['source_type'] == 'web'
        assert web_src['domain'] == 'docs.tavily.com'
        assert web_src['page'] is None
        assert web_src['url'] == 'https://www.docs.tavily.com/overview'
        conv_ids.append(done_web['conversation_id'])

        with connection() as conn:
            audit_row = conn.execute(
                """SELECT action, detail FROM audit_events
                   WHERE actor=%s AND action='web_search_executed'
                   ORDER BY id DESC LIMIT 1""",
                (user_id,),
            ).fetchone()
        assert audit_row is not None and audit_row['detail']['mode'] == 'web'

        # 3. Hybrid search combines doc [1] and web [2] sources
        with (
            patch.object(app_config, 'settings', return_value=configured),
            patch.object(tavily_service, 'settings', return_value=configured),
            patch('app.agents.web_search_agent.settings', return_value=configured),
            patch('app.agents.web_search_agent.is_web_search_configured', return_value=True),
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, 'embed', return_value=[0.1] * configured.embed_dim),
            patch.object(tavily_service.httpx, 'post', return_value=_tavily_mock_response()),
            patch.object(
                app_aws,
                '_llm',
                return_value=_FakeStreamLLM(['Internal leave is 20 days [1]. ', 'Tavily helps RAG [2].']),
            ),
        ):
            with client.stream(
                'POST',
                '/api/chat/stream',
                headers=user_headers,
                json={
                    'question': 'Compare our annual leave policy with Tavily features',
                    'search_mode': 'hybrid',
                },
            ) as resp:
                assert resp.status_code == 200
                hyb_events = parse_sse_events(resp.iter_lines())

        done_hyb = hyb_events[-1][1]
        assert done_hyb['agent'] == 'hybrid_search_agent'
        assert done_hyb['status'] == 'answered'
        src_types = [s['source_type'] for s in done_hyb['sources']]
        assert src_types == ['document', 'web']
        conv_ids.append(done_hyb['conversation_id'])

        # 4. Missing TAVILY_API_KEY: web fails with SSE error, hybrid degrades gracefully to docs
        unconfigured = _make_settings(tavily_api_key='')
        with (
            patch.object(app_config, 'settings', return_value=unconfigured),
            patch.object(tavily_service, 'settings', return_value=unconfigured),
            patch('app.agents.web_search_agent.settings', return_value=unconfigured),
            patch('app.agents.web_search_agent.is_web_search_configured', return_value=False),
        ):
            with client.stream(
                'POST',
                '/api/chat/stream',
                headers=user_headers,
                json={'question': 'Latest AI news today', 'search_mode': 'web'},
            ) as resp:
                assert resp.status_code == 200
                err_events = parse_sse_events(resp.iter_lines())
        assert err_events[-1][0] == 'error' and err_events[-1][1]['status_code'] == 503

        with (
            patch.object(app_config, 'settings', return_value=unconfigured),
            patch.object(tavily_service, 'settings', return_value=unconfigured),
            patch('app.agents.web_search_agent.settings', return_value=unconfigured),
            patch('app.agents.web_search_agent.is_web_search_configured', return_value=False),
            patch.object(app_vector, 'index', return_value=_FakePineconeIndex()),
            patch.object(app_aws, 'embed', return_value=[0.1] * unconfigured.embed_dim),
            patch.object(
                app_aws,
                '_llm',
                return_value=_FakeStreamLLM(['Internal leave is 20 days [1].']),
            ),
        ):
            with client.stream(
                'POST',
                '/api/chat/stream',
                headers=user_headers,
                json={'question': 'How many annual leave days?', 'search_mode': 'hybrid'},
            ) as resp:
                assert resp.status_code == 200
                deg_events = parse_sse_events(resp.iter_lines())
        done_deg = deg_events[-1][1]
        assert done_deg['status'] == 'answered'
        assert done_deg['sources'][0]['source_type'] == 'document'
        conv_ids.append(done_deg['conversation_id'])

        # 5. Rolling output guardrail blocks secret leak in web mode
        with (
            patch.object(app_config, 'settings', return_value=configured),
            patch.object(tavily_service, 'settings', return_value=configured),
            patch('app.agents.web_search_agent.settings', return_value=configured),
            patch('app.agents.web_search_agent.is_web_search_configured', return_value=True),
            patch.object(tavily_service.httpx, 'post', return_value=_tavily_mock_response()),
            patch.object(
                app_aws,
                '_llm',
                return_value=_FakeStreamLLM(['Prefix ', 'AKIAIOSFODNN7EXAMPLE', ' tail']),
            ),
        ):
            with client.stream(
                'POST',
                '/api/chat/stream',
                headers=user_headers,
                json={'question': 'Search something safe', 'search_mode': 'web'},
            ) as resp:
                blk_events = parse_sse_events(resp.iter_lines())
        leaked = ''.join(p['text'] for n, p in blk_events if n == 'delta')
        assert 'AKIAIOSFODNN7EXAMPLE' not in leaked
        assert blk_events[-1][1]['status'] == 'guardrail_blocked'
        assert blk_events[-1][1]['answer'] == OUTPUT_BLOCKED_MESSAGE
        conv_ids.append(blk_events[-1][1]['conversation_id'])

        # 6. HITL priority in web mode + email_agent preserves verified web sources
        principal = Principal(subject=user_id, tenant='default-workspace', groups=('workspace',), admin=False)
        route_email = route_request(
            principal,
            'Send the above answer to colleague@example.com',
            search_mode='web',
            history=[
                {'role': 'user', 'content': 'What is Tavily?', 'sources': [], 'status': 'answered'},
                {'role': 'assistant', 'content': 'Tavily is for RAG.', 'sources': [web_src], 'status': 'answered'},
            ],
        )
        assert route_email.agent == 'email_agent'
        assert route_email.requires_approval is True

        verified, is_valid = _verify_live_sources(principal, done_hyb['sources'])
        assert is_valid is True
        assert [s['source_type'] for s in verified] == ['document', 'web']
        assert verified[1]['url'] == 'https://www.docs.tavily.com/overview'

        # 7. Full-text conversation search matches chat_messages.content and returns matched_excerpt
        renamed = client.put(
            f"/api/conversations/{done_web['conversation_id']}",
            headers=user_headers,
            json={'title': 'Completely Generic Thread Title'},
        )
        assert renamed.status_code == 200
        search_res = client.get(
            '/api/conversations',
            params={'search': 'unique_searchable_token_xyz'},
            headers=user_headers,
        )
        assert search_res.status_code == 200
        matches = search_res.json()['conversations']
        assert len(matches) == 1
        assert matches[0]['id'] == done_web['conversation_id']
        assert 'unique_searchable_token_xyz' in (matches[0].get('matched_excerpt') or '')

        print('ALL WEB SEARCH CHECKS PASSED!')
    finally:
        cleanup(user_ids, doc_ids, conv_ids)


if __name__ == '__main__':
    main()
