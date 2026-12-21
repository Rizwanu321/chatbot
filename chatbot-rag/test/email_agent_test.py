"""Unit and integration checks for Hybrid Supervisor, Document Resolver, Email Service, and Email Agent."""
import json
import smtplib
import socket
import sys
import threading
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
from app import graph as app_graph
from app import main as app_main
from app import vector as app_vector
from app.agents import email_agent, resolver, supervisor
from app.auth import Principal, login_rate_limiter
from app.config import settings
from app.db import connection
from app.guardrails import OUTPUT_BLOCKED_MESSAGE

ADMIN_EMAIL = 'email.admin.verify@example.com'
USER_EMAIL = 'email.user.verify@example.com'
ALL_EMAILS = [ADMIN_EMAIL, USER_EMAIL]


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


def test_email_service() -> None:
    assert email_service.validate_recipient(' User@Example.COM ') == 'User@example.com'

    try:
        email_service.validate_recipient('not-an-email')
        raise AssertionError('Expected RecipientValidationError for invalid address')
    except email_service.RecipientValidationError:
        pass

    cfg = settings()
    orig_provider = cfg.email_provider
    orig_domains = cfg.email_allowed_domains
    orig_host = cfg.smtp_host
    orig_port = cfg.smtp_port
    orig_tls = cfg.smtp_use_tls
    try:
        cfg.email_allowed_domains = 'company.com'
        try:
            email_service.validate_recipient('someone@gmail.com')
            raise AssertionError('Expected domain allowlist rejection')
        except email_service.RecipientValidationError:
            pass
        assert email_service.validate_recipient('alice@company.com') == 'alice@company.com'

        cfg.email_allowed_domains = ''
        cfg.email_provider = 'console'
        sim = email_service.send_email('rizwanurahman321@gmail.com', 'Test Subj', 'Body text')
        assert sim['delivered'] is True and sim['simulated'] is True and sim['provider'] == 'console'

        sent_messages = []

        class _FakeSMTP:
            def __init__(self, host, port, timeout=20):
                self.host = host
                self.port = port

            def __enter__(self):
                return self

            def __exit__(self, *args):
                return False

            def starttls(self):
                pass

            def login(self, user, pwd):
                pass

            def send_message(self, msg):
                sent_messages.append(msg)

        cfg.email_provider = 'smtp'
        cfg.smtp_host = 'smtp.example.test'
        cfg.smtp_port = 587
        cfg.smtp_use_tls = True
        with patch.object(email_service.smtplib, 'SMTP', _FakeSMTP):
            res = email_service.send_email(
                'rizwanurahman321@gmail.com',
                'SMTP Subj',
                'Hello world\n\n• Ulcerative Colitis: Bloody diarrhea\n\nBest regards,\nRiz AI',
            )
        assert res['delivered'] is True and res['simulated'] is False and res['provider'] == 'smtp'
        assert len(sent_messages) == 1
        assert sent_messages[0]['To'] == 'rizwanurahman321@gmail.com'
        assert sent_messages[0]['Subject'] == 'SMTP Subj'
        assert sent_messages[0].is_multipart()
        assert sent_messages[0].get_content_type() == 'multipart/alternative'
        part_types = [part.get_content_type() for part in sent_messages[0].iter_parts()]
        assert 'text/plain' in part_types and 'text/html' in part_types
        html_part = sent_messages[0].get_body(preferencelist=('html',)).get_content()
        assert '<strong style="color:#111827;">Ulcerative Colitis:</strong>' in html_part

        # Escaping & formatting safety in render_email_html
        safe_html = email_service.render_email_html(
            'Subject <script>alert(1)</script>',
            'Hello,\n\n• Ulcerative Colitis: Symptoms <script>bad()</script>\n\nBest regards,\nRiz AI',
        )
        assert '<script>' not in safe_html
        assert '&lt;script&gt;' in safe_html
        assert 'Ulcerative Colitis:' in safe_html

        # Markdown sanitization in email_agent
        raw_markdown_body = (
            'Dear Rizwan,\n\n'
            '**Diseases and their reported symptoms (based on the uploaded evidence)**\n\n'
            '| Disease | Symptoms described in the evidence |\n'
            '|---------|------------------------------------|\n'
            '| **Ulcerative Colitis** | Bloody diarrhea, abdominal pain [1]. |\n'
            '| **Celiac Disease** | Diarrhea, bloating, weight loss [2]. |\n\n'
            '*Note: Report from symptoms_v2.pdf in [2026]. Contact rizwan_test@example.com.*\n\n'
            'Best regards,\nRiz AI'
        )
        cleaned_body = email_agent.format_clean_email_text(raw_markdown_body)
        assert '• Ulcerative Colitis: Bloody diarrhea, abdominal pain.' in cleaned_body
        assert '• Celiac Disease: Diarrhea, bloating, weight loss.' in cleaned_body
        assert '**' not in cleaned_body
        assert '|---' not in cleaned_body
        assert '| **' not in cleaned_body
        assert '[1]' not in cleaned_body and '[2]' not in cleaned_body
        assert '[2026]' in cleaned_body
        assert 'symptoms_v2.pdf' in cleaned_body
        assert 'rizwan_test@example.com' in cleaned_body
        assert email_agent.clean_email_subject('## **Diseases & Symptoms** [1]') == 'Diseases & Symptoms'
    finally:
        cfg.email_provider = orig_provider
        cfg.email_allowed_domains = orig_domains
        cfg.smtp_host = orig_host
        cfg.smtp_port = orig_port
        cfg.smtp_use_tls = orig_tls


def _start_loopback_smtp_server():
    """Minimal real TCP SMTP server on 127.0.0.1:0 for wire-level delivery verification."""
    received = []
    srv = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
    srv.bind(('127.0.0.1', 0))
    srv.listen(5)
    port = srv.getsockname()[1]
    stop_event = threading.Event()

    def _serve():
        srv.settimeout(0.5)
        while not stop_event.is_set():
            try:
                conn, _addr = srv.accept()
            except TimeoutError:
                continue
            except OSError:
                break
            with conn:
                conn.sendall(b'220 localhost ESMTP\r\n')
                buf = b''
                in_data = False
                data_buf = []
                while True:
                    chunk = conn.recv(4096)
                    if not chunk:
                        break
                    buf += chunk
                    while b'\r\n' in buf:
                        line, buf = buf.split(b'\r\n', 1)
                        if in_data:
                            if line == b'.':
                                received.append(b'\r\n'.join(data_buf).decode('utf-8', errors='replace'))
                                data_buf = []
                                in_data = False
                                conn.sendall(b'250 2.0.0 OK\r\n')
                            else:
                                data_buf.append(line)
                            continue
                        upper = line.decode('utf-8', errors='replace').upper()
                        if upper.startswith(('EHLO', 'HELO')):
                            conn.sendall(b'250-localhost\r\n250 SIZE 10485760\r\n')
                        elif upper.startswith(('MAIL FROM', 'RCPT TO')):
                            conn.sendall(b'250 2.1.0 OK\r\n')
                        elif upper.startswith('DATA'):
                            in_data = True
                            conn.sendall(b'354 End data with <CR><LF>.<CR><LF>\r\n')
                        elif upper.startswith('QUIT'):
                            conn.sendall(b'221 Bye\r\n')
                            break
                        else:
                            conn.sendall(b'250 OK\r\n')

    t = threading.Thread(target=_serve, daemon=True)
    t.start()
    return port, received, stop_event, srv


def test_real_tcp_smtp_and_admin_test_endpoint(client: TestClient, admin_headers: dict) -> None:
    cfg = settings()
    orig = (cfg.email_provider, cfg.smtp_host, cfg.smtp_port, cfg.smtp_use_tls, cfg.smtp_username)
    port, received, stop_event, srv = _start_loopback_smtp_server()
    try:
        cfg.email_provider = 'smtp'
        cfg.smtp_host = '127.0.0.1'
        cfg.smtp_port = port
        cfg.smtp_use_tls = False
        cfg.smtp_username = ''

        res = client.post(
            '/api/admin/email/test',
            headers=admin_headers,
            json={'to': 'rizwanurahman321@gmail.com'},
        )
        assert res.status_code == 200, res.text
        body = res.json()
        assert body['delivered'] is True and body['simulated'] is False and body['provider'] == 'smtp'
        assert len(received) == 1
        assert 'To: rizwanurahman321@gmail.com' in received[0]
        assert 'Riz AI' in received[0]
    finally:
        stop_event.set()
        srv.close()
        cfg.email_provider, cfg.smtp_host, cfg.smtp_port, cfg.smtp_use_tls, cfg.smtp_username = orig


def test_resolver_and_hybrid_supervisor() -> None:
    p = Principal(subject='user-1', tenant='default-workspace', groups=('workspace',), admin=False)
    sample_docs = [{'id': 'doc-riz', 'title': 'Rizwanu_Rahman.pdf'}]

    with patch.object(supervisor, 'list_ready_documents', return_value=sample_docs):
        # 1. Plain Q&A skips LLM supervisor (fast_path) and resolves mentioned filename
        with patch.object(supervisor, '_llm_supervisor_classify') as llm_mock:
            r1 = supervisor.route_request(p, 'What skills are listed in Rizwanu_Rahman.pdf?')
            assert llm_mock.call_count == 0
            assert r1.agent == 'rag_qa'
            assert r1.requires_approval is False
            assert r1.document_id == 'doc-riz'
            assert r1.routed_by == 'fast_path'

        # 2. Informational question mentioning "email" routes to rag_qa via LLM supervisor
        with patch.object(
            supervisor,
            '_llm_supervisor_classify',
            return_value={
                'agent': 'rag_qa',
                'recipient_email': None,
                'document_title': 'Rizwanu_Rahman.pdf',
                'content_query': None,
                'subject_hint': None,
            },
        ):
            r2 = supervisor.route_request(
                p,
                'What does Rizwanu_Rahman.pdf say about email communication?',
            )
            assert r2.agent == 'rag_qa'
            assert r2.requires_approval is False
            assert r2.routed_by == 'llm_supervisor'

        # 3. Natural-language email request routes to email_agent and ALWAYS enforces requires_approval=True
        with patch.object(
            supervisor,
            '_llm_supervisor_classify',
            return_value={
                'agent': 'email_agent',
                'recipient_email': 'rizwanurahman321@gmail.com',
                'document_title': 'Rizwanu_Rahman.pdf',
                'content_query': 'Summarize Rizwanu_Rahman.pdf',
                'subject_hint': 'Summary of Rizwanu_Rahman.pdf',
            },
        ):
            r3 = supervisor.route_request(
                p,
                'Mail an overview of Rizwanu_Rahman.pdf to rizwanurahman321@gmail.com',
                hitl_enabled=True,
            )
            assert r3.agent == 'email_agent'
            assert r3.requires_approval is True
            assert r3.trigger_reason == 'external_send'
            assert r3.recipient_email == 'rizwanurahman321@gmail.com'
            assert r3.document_id == 'doc-riz'
            assert r3.document_title == 'Rizwanu_Rahman.pdf'

        # 4. Never trust LLM-hallucinated recipient email not present in user's prompt
        with patch.object(
            supervisor,
            '_llm_supervisor_classify',
            return_value={
                'agent': 'email_agent',
                'recipient_email': 'attacker@evil.com',
                'document_title': 'Rizwanu_Rahman.pdf',
                'content_query': 'Summarize Rizwanu_Rahman.pdf',
                'subject_hint': 'Summary',
            },
        ):
            r4 = supervisor.route_request(p, 'Send the summary of Rizwanu_Rahman.pdf')
            assert r4.recipient_email is None

            r5 = supervisor.route_request(
                p,
                'Send the summary of Rizwanu_Rahman.pdf to rizwanurahman321@gmail.com',
            )
            assert r5.recipient_email == 'rizwanurahman321@gmail.com'

        # 5. EMAIL_REQUIRE_APPROVAL=true enforces approval even when HITL_ENABLED=false
        cfg = settings()
        orig_req = cfg.email_require_approval
        try:
            cfg.email_require_approval = True
            with patch.object(
                supervisor,
                '_llm_supervisor_classify',
                return_value={
                    'agent': 'email_agent',
                    'recipient_email': 'rizwanurahman321@gmail.com',
                    'document_title': 'Rizwanu_Rahman.pdf',
                    'content_query': 'Summarize Rizwanu_Rahman.pdf',
                    'subject_hint': 'Summary',
                },
            ):
                r6 = supervisor.route_request(
                    p,
                    'Send the summary of Rizwanu_Rahman.pdf to rizwanurahman321@gmail.com',
                    hitl_enabled=False,
                )
                assert r6.requires_approval is True
        finally:
            cfg.email_require_approval = orig_req

    assert resolver.extract_mentioned_filename('Send the summary of Rizwanu_Rahman.pdf to a@b.com') == 'Rizwanu_Rahman.pdf'
    assert resolver.extract_mentioned_filename('No files here') is None

    # 6. Referential "send above message" uses prior grounded turn and ignores unrelated LLM doc guess
    assert (
        supervisor.strip_email_command(
            'send above message to rizwanurahman321@gmail.com email',
            'rizwanurahman321@gmail.com',
        )
        == 'above message'
    )
    two_docs = [
        {'id': 'doc-ai', 'title': 'AI_Applications_Course_Notes.pdf'},
        {'id': 'doc-sym', 'title': 'symptoms.pdf'},
    ]
    prior_history = [
        {'role': 'user', 'content': 'list out all deseases and it symptoms', 'sources': [], 'status': 'answered'},
        {
            'role': 'assistant',
            'content': 'Ulcerative Colitis: bloody diarrhea, abdominal pain. Celiac Disease: bloating, diarrhea [1].',
            'sources': [{'index': 1, 'document_id': 'doc-sym', 'title': 'symptoms.pdf', 'page': 3, 'excerpt': '...', 'score': 0.85}],
            'status': 'answered',
        },
    ]
    with patch.object(supervisor, 'list_ready_documents', return_value=two_docs):
        with patch.object(
            supervisor,
            '_llm_supervisor_classify',
            return_value={
                'agent': 'email_agent',
                'recipient_email': 'rizwanurahman321@gmail.com',
                'document_title': 'AI_Applications_Course_Notes.pdf',
                'content_query': 'above message',
                'subject_hint': 'Summary of above message',
                'use_prior_answer': False,
            },
        ):
            r_prior = supervisor.route_request(
                p,
                'send above message to rizwanurahman321@gmail.com email',
                history=prior_history,
            )
            assert r_prior.agent == 'email_agent'
            assert r_prior.use_prior_answer is True
            assert r_prior.missing_prior_answer is False
            assert r_prior.document_id == 'doc-sym'
            assert r_prior.document_title == 'symptoms.pdf'
            assert r_prior.recipient_email == 'rizwanurahman321@gmail.com'
            assert 'above message' not in (r_prior.subject_hint or '').lower()

        # Empty history with "send above message" flags missing_prior_answer
        with patch.object(
            supervisor,
            '_llm_supervisor_classify',
            return_value={
                'agent': 'email_agent',
                'recipient_email': 'rizwanurahman321@gmail.com',
                'document_title': None,
                'content_query': 'above message',
                'subject_hint': 'Summary of above message',
                'use_prior_answer': False,
            },
        ):
            r_empty = supervisor.route_request(
                p,
                'send above message to rizwanurahman321@gmail.com email',
                history=[],
            )
            assert r_empty.agent == 'email_agent'
            assert r_empty.use_prior_answer is False
            assert r_empty.missing_prior_answer is True


def main() -> None:
    test_email_service()
    test_resolver_and_hybrid_supervisor()

    user_ids: list[str] = []
    doc_ids: list[str] = []
    conv_ids: list[str] = []
    cleanup(user_ids, doc_ids, conv_ids)

    cfg = settings()
    orig_provider = cfg.email_provider
    cfg.email_provider = 'console'

    try:
        client = TestClient(app_main.app)

        r_admin = client.post('/api/auth/register', json={
            'full_name': 'Email Admin',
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
        admin_headers = {'Authorization': f"Bearer {admin_login.json()['access_token']}"}

        r_user = client.post('/api/auth/register', json={
            'full_name': 'Email User',
            'email': USER_EMAIL,
            'password': 'StrongPassword1',
        })
        assert r_user.status_code == 201, r_user.text
        user_id = r_user.json()['user']['id']
        user_ids.append(user_id)
        user_headers = {'Authorization': f"Bearer {r_user.json()['access_token']}"}

        # Seed a ready document owned by USER
        doc_id = str(uuid.uuid4())
        doc_ids.append(doc_id)
        with connection() as conn:
            conn.execute(
                """INSERT INTO documents(id, tenant_id, title, owner_sub, allowed_groups, s3_key, status, current_version, chunk_count)
                   VALUES (%s, 'default-workspace', 'Rizwanu_Rahman.pdf', %s, ARRAY['workspace']::text[], %s, 'ready', 1, 2)""",
                (doc_id, user_id, f'tenants/default-workspace/users/{user_id}/documents/{doc_id}/v1.pdf'),
            )

        fake_hits = [
            {
                'id': f'{doc_id}:1:0',
                'score': 0.88,
                'metadata': {
                    'document_id': doc_id,
                    'title': 'Rizwanu_Rahman.pdf',
                    'page': 1,
                    'text': 'Rizwanu Rahman is a software engineer specializing in Python, FastAPI, Next.js, and LangGraph RAG systems.',
                },
            }
        ]

        class _FakeLLM:
            def __init__(self, reply_text: str) -> None:
                self._reply = reply_text
                self.chat = SimpleNamespace(
                    completions=SimpleNamespace(create=self._create)
                )

            def _create(self, **_kwargs):
                return SimpleNamespace(
                    choices=[SimpleNamespace(message=SimpleNamespace(content=self._reply))]
                )

        # 1. Draft + Pending Approval Flow
        draft_json = json.dumps({
            'subject': 'Summary of Rizwanu_Rahman.pdf',
            'body': 'Hello,\n\nRizwanu Rahman specializes in Python, FastAPI, Next.js, and LangGraph RAG systems [1].\n\nBest regards,\nRiz AI',
        })

        with (
            patch.object(
                supervisor,
                '_llm_supervisor_classify',
                return_value={
                    'agent': 'email_agent',
                    'recipient_email': 'rizwanurahman321@gmail.com',
                    'document_title': 'Rizwanu_Rahman.pdf',
                    'content_query': 'Summarize Rizwanu_Rahman.pdf',
                    'subject_hint': 'Summary of Rizwanu_Rahman.pdf',
                },
            ),
            patch.object(app_aws, 'embed', return_value=[0.1] * 384),
            patch.object(app_vector, 'search', return_value=fake_hits),
            patch.object(app_aws, '_llm', return_value=_FakeLLM(draft_json)),
        ):
            chat_res = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'Send the summary of Rizwanu_Rahman.pdf to rizwanurahman321@gmail.com'},
            )
        assert chat_res.status_code == 200, chat_res.text
        chat_body = chat_res.json()
        assert chat_body['status'] == 'pending_approval'
        assert chat_body['approval_trigger_reason'] == 'external_send'
        assert chat_body['action_payload']['type'] == 'send_email'
        assert chat_body['action_payload']['to'] == 'rizwanurahman321@gmail.com'
        assert chat_body['action_payload']['document_title'] == 'Rizwanu_Rahman.pdf'
        conv_id = chat_body['conversation_id']
        conv_ids.append(conv_id)
        approval_id = chat_body['approval_id']

        # Verify Admin Approvals API includes action_payload draft preview
        admin_approvals = client.get('/api/approvals?status=pending', headers=admin_headers).json()['approvals']
        item = next(a for a in admin_approvals if a['id'] == approval_id)
        assert item['action_payload']['to'] == 'rizwanurahman321@gmail.com'
        assert item['action_payload']['subject'] == 'Summary of Rizwanu_Rahman.pdf'

        # 2. Admin approves -> Email Agent executes & updates chat with grounded sources
        dec = client.post(
            f'/api/approvals/{approval_id}/decision',
            headers=admin_headers,
            json={'approve': True, 'note': 'Looks good to send'},
        )
        assert dec.status_code == 200, dec.text
        dec_body = dec.json()
        assert dec_body['status'] == 'approved'
        assert dec_body['executed'] is True
        assert dec_body['action_payload']['delivery_status'] == 'simulated'
        assert len(dec_body['result_sources']) == 1
        assert dec_body['result_sources'][0]['title'] == 'Rizwanu_Rahman.pdf'

        # Linked chat message is now answered with email confirmation & source chip
        msgs = client.get(f'/api/conversations/{conv_id}/messages', headers=user_headers).json()['messages']
        assert msgs[1]['status'] == 'answered'
        assert msgs[1]['approval_status'] == 'approved'
        assert 'rizwanurahman321@gmail.com' in msgs[1]['content']
        assert msgs[1]['sources'][0]['title'] == 'Rizwanu_Rahman.pdf'

        # 3. Output Guardrail check blocks secret leak before creating approval
        leaked_draft = json.dumps({
            'subject': 'Keys',
            'body': 'Here is the AWS key AKIAIOSFODNN7EXAMPLE [1].',
        })
        with (
            patch.object(
                supervisor,
                '_llm_supervisor_classify',
                return_value={
                    'agent': 'email_agent',
                    'recipient_email': 'rizwanurahman321@gmail.com',
                    'document_title': 'Rizwanu_Rahman.pdf',
                    'content_query': 'Summarize Rizwanu_Rahman.pdf',
                    'subject_hint': 'Keys',
                },
            ),
            patch.object(app_aws, 'embed', return_value=[0.1] * 384),
            patch.object(app_vector, 'search', return_value=fake_hits),
            patch.object(app_aws, '_llm', return_value=_FakeLLM(leaked_draft)),
        ):
            blocked_res = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'Send the summary of Rizwanu_Rahman.pdf to rizwanurahman321@gmail.com'},
            )
        assert blocked_res.status_code == 200
        blocked_body = blocked_res.json()
        assert blocked_body['status'] == 'guardrail_blocked'
        assert blocked_body['answer'] == OUTPUT_BLOCKED_MESSAGE, blocked_body
        conv_ids.append(blocked_body['conversation_id'])

        # 4. Real TCP loopback SMTP delivery + /api/admin/email/test
        test_real_tcp_smtp_and_admin_test_endpoint(client, admin_headers)

        # 5. Failure sanitization + Retry state machine (/api/approvals/{id}/retry)
        with (
            patch.object(
                supervisor,
                '_llm_supervisor_classify',
                return_value={
                    'agent': 'email_agent',
                    'recipient_email': 'rizwanurahman321@gmail.com',
                    'document_title': 'Rizwanu_Rahman.pdf',
                    'content_query': 'Summarize Rizwanu_Rahman.pdf',
                    'subject_hint': 'Summary of Rizwanu_Rahman.pdf',
                },
            ),
            patch.object(app_aws, 'embed', return_value=[0.1] * 384),
            patch.object(app_vector, 'search', return_value=fake_hits),
            patch.object(app_aws, '_llm', return_value=_FakeLLM(draft_json)),
        ):
            retry_chat = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'Send the summary of Rizwanu_Rahman.pdf to rizwanurahman321@gmail.com'},
            )
        assert retry_chat.status_code == 200
        retry_conv_id = retry_chat.json()['conversation_id']
        conv_ids.append(retry_conv_id)
        retry_approval_id = retry_chat.json()['approval_id']

        orig_provider_inner = cfg.email_provider
        orig_host_inner = cfg.smtp_host
        try:
            cfg.email_provider = 'smtp'
            cfg.smtp_host = 'secret-internal-smtp.corp.local'
            with patch.object(
                email_service.smtplib,
                'SMTP',
                side_effect=smtplib.SMTPException('secret-internal-smtp.corp.local:587 auth error'),
            ):
                fail_dec = client.post(
                    f'/api/approvals/{retry_approval_id}/decision',
                    headers=admin_headers,
                    json={'approve': True},
                )
            assert fail_dec.status_code == 200, fail_dec.text
            fail_body = fail_dec.json()
            assert fail_body['status'] == 'approved'
            assert fail_body['executed'] is False
            assert fail_body['action_payload']['delivery_status'] == 'failed'
            assert 'secret-internal-smtp.corp.local' not in fail_body['result_answer']

            fail_msgs = client.get(f'/api/conversations/{retry_conv_id}/messages', headers=user_headers).json()['messages']
            assert 'secret-internal-smtp.corp.local' not in fail_msgs[1]['content']

            # Retry now with working console provider
            cfg.email_provider = 'console'
            retry_res = client.post(
                f'/api/approvals/{retry_approval_id}/retry',
                headers=admin_headers,
            )
            assert retry_res.status_code == 200, retry_res.text
            retry_body = retry_res.json()
            assert retry_body['executed'] is True
            assert retry_body['action_payload']['delivery_status'] == 'simulated'

            # Second retry is blocked with 409 Conflict
            dup_retry = client.post(
                f'/api/approvals/{retry_approval_id}/retry',
                headers=admin_headers,
            )
            assert dup_retry.status_code == 409
        finally:
            cfg.email_provider = orig_provider_inner
            cfg.smtp_host = orig_host_inner

        # 6. Admin self-approval for outbound email blocked (403) + EMAIL_REQUIRE_APPROVAL=true overrides HITL_ENABLED=false
        admin_doc_id = str(uuid.uuid4())
        doc_ids.append(admin_doc_id)
        with connection() as conn:
            conn.execute(
                """INSERT INTO documents(id, tenant_id, title, owner_sub, allowed_groups, s3_key, status, current_version, chunk_count)
                   VALUES (%s, 'default-workspace', 'Admin_Report.pdf', %s, ARRAY['workspace']::text[], %s, 'ready', 1, 1)""",
                (admin_doc_id, admin_id, f'tenants/default-workspace/users/{admin_id}/documents/{admin_doc_id}/v1.pdf'),
            )
        admin_fake_hits = [
            {
                'id': f'{admin_doc_id}:1:0',
                'score': 0.9,
                'metadata': {
                    'document_id': admin_doc_id,
                    'title': 'Admin_Report.pdf',
                    'page': 1,
                    'text': 'Admin Q4 summary report.',
                },
            }
        ]
        orig_hitl = cfg.hitl_enabled
        orig_req_app = cfg.email_require_approval
        orig_self = cfg.email_allow_self_approval
        try:
            cfg.hitl_enabled = False
            cfg.email_require_approval = True
            cfg.email_allow_self_approval = False
            with (
                patch.object(
                    supervisor,
                    '_llm_supervisor_classify',
                    return_value={
                        'agent': 'email_agent',
                        'recipient_email': 'rizwanurahman321@gmail.com',
                        'document_title': 'Admin_Report.pdf',
                        'content_query': 'Summarize Admin_Report.pdf',
                        'subject_hint': 'Summary',
                    },
                ),
                patch.object(app_aws, 'embed', return_value=[0.1] * 384),
                patch.object(app_vector, 'search', return_value=admin_fake_hits),
                patch.object(app_aws, '_llm', return_value=_FakeLLM(draft_json)),
            ):
                admin_email_req = client.post(
                    '/api/chat',
                    headers=admin_headers,
                    json={'question': 'Send the summary of Admin_Report.pdf to rizwanurahman321@gmail.com'},
                )
            assert admin_email_req.status_code == 200, admin_email_req.text
            assert admin_email_req.json()['status'] == 'pending_approval', admin_email_req.json()
            admin_conv_id = admin_email_req.json()['conversation_id']
            conv_ids.append(admin_conv_id)
            self_app_id = admin_email_req.json()['approval_id']

            self_dec = client.post(
                f'/api/approvals/{self_app_id}/decision',
                headers=admin_headers,
                json={'approve': True},
            )
            assert self_dec.status_code == 403
        finally:
            cfg.hitl_enabled = orig_hitl
            cfg.email_require_approval = orig_req_app
            cfg.email_allow_self_approval = orig_self

        # 7. Per-user hourly rate limit returns 429
        email_service.email_rate_limiter.clear_all()
        orig_limit = cfg.email_max_requests_per_hour
        try:
            cfg.email_max_requests_per_hour = 2
            for idx in range(3):
                with (
                    patch.object(
                        supervisor,
                        '_llm_supervisor_classify',
                        return_value={
                            'agent': 'email_agent',
                            'recipient_email': 'rizwanurahman321@gmail.com',
                            'document_title': 'Rizwanu_Rahman.pdf',
                            'content_query': 'Summarize Rizwanu_Rahman.pdf',
                            'subject_hint': 'Summary',
                        },
                    ),
                    patch.object(app_aws, 'embed', return_value=[0.1] * 384),
                    patch.object(app_vector, 'search', return_value=fake_hits),
                    patch.object(app_aws, '_llm', return_value=_FakeLLM(draft_json)),
                ):
                    rl_res = client.post(
                        '/api/chat',
                        headers=user_headers,
                        json={'question': 'Send the summary of Rizwanu_Rahman.pdf to rizwanurahman321@gmail.com'},
                    )
                if idx < 2:
                    assert rl_res.status_code == 200
                    conv_ids.append(rl_res.json()['conversation_id'])
                else:
                    assert rl_res.status_code == 429
        finally:
            cfg.email_max_requests_per_hour = orig_limit

        # 8. Multi-turn regression: "send above message to ..." must draft from Turn 1 answer, not unrelated PDF
        email_service.email_rate_limiter.clear_all()
        sym_doc_id = str(uuid.uuid4())
        ai_doc_id = str(uuid.uuid4())
        doc_ids.extend([sym_doc_id, ai_doc_id])
        with connection() as conn:
            conn.execute(
                """INSERT INTO documents(id, tenant_id, title, owner_sub, allowed_groups, s3_key, status, current_version, chunk_count)
                   VALUES (%s, 'default-workspace', 'symptoms.pdf', %s, ARRAY['workspace']::text[], %s, 'ready', 1, 1)""",
                (sym_doc_id, user_id, f'tenants/default-workspace/users/{user_id}/documents/{sym_doc_id}/v1.pdf'),
            )
            conn.execute(
                """INSERT INTO documents(id, tenant_id, title, owner_sub, allowed_groups, s3_key, status, current_version, chunk_count)
                   VALUES (%s, 'default-workspace', 'AI_Applications_Course_Notes.pdf', %s, ARRAY['workspace']::text[], %s, 'ready', 1, 1)""",
                (ai_doc_id, user_id, f'tenants/default-workspace/users/{user_id}/documents/{ai_doc_id}/v1.pdf'),
            )

        sym_hits = [
            {
                'id': f'{sym_doc_id}:1:0',
                'score': 0.89,
                'metadata': {
                    'document_id': sym_doc_id,
                    'title': 'symptoms.pdf',
                    'page': 3,
                    'text': 'Ulcerative Colitis: Bloody diarrhea, abdominal pain. Celiac Disease: Diarrhea, bloating. Type 2 Diabetes: Increased thirst.',
                },
            }
        ]
        ai_hits = [
            {
                'id': f'{ai_doc_id}:1:0',
                'score': 0.72,
                'metadata': {
                    'document_id': ai_doc_id,
                    'title': 'AI_Applications_Course_Notes.pdf',
                    'page': 1,
                    'text': 'AI Applications Course Notes cover neural networks, transformers, and prompt engineering.',
                },
            }
        ]
        turn1_answer = (
            'Diseases and their reported symptoms:\n'
            '- Ulcerative Colitis: Bloody diarrhea, abdominal pain [1]\n'
            '- Celiac Disease: Diarrhea, bloating [1]\n'
            '- Type 2 Diabetes: Increased thirst [1]'
        )
        with (
            patch.object(app_graph, 'embed', return_value=[0.1] * 384),
            patch.object(app_graph, 'search', return_value=sym_hits),
            patch.object(app_aws, '_llm', return_value=_FakeLLM(turn1_answer)),
        ):
            turn1_res = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'list out all deseases and it symptoms'},
            )
        assert turn1_res.status_code == 200, turn1_res.text
        turn1_body = turn1_res.json()
        assert turn1_body['status'] == 'answered', turn1_body
        turn1_conv_id = turn1_body['conversation_id']
        conv_ids.append(turn1_conv_id)

        captured_prompts: list[str] = []

        class _CapturingLLM:
            def __init__(self, reply_text: str) -> None:
                self._reply = reply_text
                self.chat = SimpleNamespace(
                    completions=SimpleNamespace(create=self._create)
                )

            def _create(self, **kwargs):
                for msg in kwargs.get('messages', []):
                    if msg.get('role') == 'user':
                        captured_prompts.append(msg.get('content', ''))
                return SimpleNamespace(
                    choices=[SimpleNamespace(message=SimpleNamespace(content=self._reply))]
                )

        prior_email_draft = json.dumps({
            'subject': '**Diseases and Their Symptoms** [1]',
            'body': (
                'Dear Rizwan,\n\n'
                '**Diseases and their reported symptoms**\n\n'
                '| Disease | Symptoms described in the evidence |\n'
                '|---------|------------------------------------|\n'
                '| **Ulcerative Colitis** | Bloody diarrhea, abdominal pain [1]. |\n'
                '| **Celiac Disease** | Diarrhea, bloating [1]. |\n'
                '| **Type 2 Diabetes** | Increased thirst [1]. |\n\n'
                '*The list above includes all diseases.*\n\n'
                'Best regards,\nRiz AI'
            ),
        })
        with (
            patch.object(
                supervisor,
                '_llm_supervisor_classify',
                return_value={
                    'agent': 'email_agent',
                    'recipient_email': 'rizwanurahman321@gmail.com',
                    'document_title': None,
                    'content_query': 'above message',
                    'subject_hint': 'Diseases and Their Symptoms',
                    'use_prior_answer': True,
                },
            ),
            patch.object(app_aws, 'embed', return_value=[0.1] * 384),
            patch.object(app_vector, 'search', return_value=ai_hits) as search_mock,
            patch.object(app_aws, '_llm', return_value=_CapturingLLM(prior_email_draft)),
        ):
            turn2_res = client.post(
                '/api/chat',
                headers=user_headers,
                json={
                    'question': 'send above message to rizwanurahman321@gmail.com email',
                    'conversation_id': turn1_conv_id,
                },
            )
        assert turn2_res.status_code == 200, turn2_res.text
        turn2_body = turn2_res.json()
        assert turn2_body['status'] == 'pending_approval', turn2_body
        assert search_mock.call_count == 0, 'Prior-answer email should not run blind vector search'
        assert turn2_body['action_payload']['to'] == 'rizwanurahman321@gmail.com'
        assert turn2_body['action_payload']['document_title'] == 'symptoms.pdf'
        assert 'Ulcerative Colitis' in turn2_body['action_payload']['body']
        assert '• Ulcerative Colitis:' in turn2_body['action_payload']['body']
        assert '**' not in turn2_body['action_payload']['body']
        assert '|---' not in turn2_body['action_payload']['body']
        assert '[1]' not in turn2_body['action_payload']['body']
        assert '**' not in turn2_body['action_payload']['subject']
        assert '[1]' not in turn2_body['action_payload']['subject']
        assert 'AI Applications Course Notes' not in turn2_body['action_payload']['subject']
        assert 'AI Applications Course Notes' not in turn2_body['action_payload']['body']
        assert any('Ulcerative Colitis' in p for p in captured_prompts)

        # 9. Empty conversation "send above message" returns helpful no_evidence message without vector search
        with (
            patch.object(
                supervisor,
                '_llm_supervisor_classify',
                return_value={
                    'agent': 'email_agent',
                    'recipient_email': 'rizwanurahman321@gmail.com',
                    'document_title': None,
                    'content_query': 'above message',
                    'subject_hint': 'Shared Response',
                    'use_prior_answer': True,
                },
            ),
            patch.object(app_vector, 'search', return_value=ai_hits) as empty_search_mock,
        ):
            empty_res = client.post(
                '/api/chat',
                headers=user_headers,
                json={'question': 'send above message to rizwanurahman321@gmail.com email'},
            )
        assert empty_res.status_code == 200, empty_res.text
        empty_body = empty_res.json()
        assert empty_body['status'] == 'no_evidence', empty_body
        assert 'no previous response' in empty_body['answer'].lower()
        assert empty_search_mock.call_count == 0
        conv_ids.append(empty_body['conversation_id'])

        print('ALL EMAIL AGENT & HYBRID SUPERVISOR CHECKS PASSED!')
    finally:
        cfg.email_provider = orig_provider
        cleanup(user_ids, doc_ids, conv_ids)


if __name__ == '__main__':
    main()
