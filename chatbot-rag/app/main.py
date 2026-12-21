import json
import logging
import re
from typing import Literal
import uuid
from pathlib import Path
from urllib.parse import quote
from botocore.exceptions import ClientError
from fastapi import FastAPI, Depends, HTTPException, Query, Request
from fastapi.middleware.cors import CORSMiddleware
from fastapi.responses import HTMLResponse, JSONResponse, RedirectResponse, StreamingResponse
from fastapi.staticfiles import StaticFiles
from fastapi.templating import Jinja2Templates
import psycopg_pool
from pydantic import BaseModel, ConfigDict, Field, field_validator
from starlette.exceptions import HTTPException as StarletteHTTPException
from app.observability import initialize
from app.auth import get_current_principal, require_admin, Principal
from app.admin_users_routes import router as admin_users_router
from app.auth_routes import router as auth_router
from app.approvals import approval_pending_message
from app.agents.email_agent import draft_email_action, send_approved_email
from app.agents.supervisor import route_request
from app.aws import client
from app.config import is_web_search_configured, settings
from app.db import connection, audit
from app.email_service import (
    EmailDeliveryError,
    RecipientValidationError,
    email_rate_limiter,
    send_email,
)
from app.rag import chat, stream_chat as rag_stream_chat
from app.guardrails import (
    OUTPUT_BLOCKED_MESSAGE,
    check_input,
    classify_input,
    input_blocked_message,
    sanitize_audit_prompt,
)
from app.memory import (
    delete_conversation,
    ensure_conversation,
    history,
    list_conversations,
    list_messages,
    rename_conversation,
    save_turn,
    update_approval_message,
)
from app.vector import delete_document
from worker.ingest import process_s3_key

initialize()
log = logging.getLogger(__name__)


BASE = Path(__file__).resolve().parent
app = FastAPI(
    title='Riz AI Enterprise RAG',
    description='Interactive Swagger API documentation for testing Riz AI Enterprise RAG backend endpoints.',
    version='1.0.0',
    docs_url='/docs',
    redoc_url='/redoc',
    openapi_url='/openapi.json',
    swagger_ui_parameters={'persistAuthorization': True},
)

_cors_origins = [origin.strip() for origin in settings().cors_origins.split(',') if origin.strip()]
if _cors_origins:
    app.add_middleware(
        CORSMiddleware,
        allow_origins=_cors_origins,
        allow_credentials=True,
        allow_methods=['*'],
        allow_headers=['*'],
    )


@app.exception_handler(StarletteHTTPException)
async def http_exception_handler(_request: Request, exc: StarletteHTTPException):
    message = exc.detail if isinstance(exc.detail, str) else 'Request failed'
    return JSONResponse(
        status_code=exc.status_code,
        content={'detail': exc.detail, 'message': message},
        headers=exc.headers,
    )


@app.exception_handler(psycopg_pool.PoolTimeout)
async def pool_timeout_handler(_request: Request, _exc: psycopg_pool.PoolTimeout):
    msg = 'Database connection pool busy or reconnecting. Please retry.'
    return JSONResponse(
        status_code=503,
        content={'detail': msg, 'message': msg},
    )


app.include_router(auth_router)
app.include_router(admin_users_router)
app.mount('/static', StaticFiles(directory=BASE/'static'), name='static')
templates = Jinja2Templates(directory=BASE/'templates')


def _clean_title(value: str, max_len: int) -> str:
    cleaned = ' '.join(value.strip().split())
    if not cleaned or len(cleaned) > max_len:
        raise ValueError(f'title must be between 1 and {max_len} characters')
    return cleaned


class Upload(BaseModel):
    filename: str = Field(min_length=1, max_length=180)


class UpdateDocument(BaseModel):
    model_config = ConfigDict(extra='forbid')

    title: str = Field(min_length=1, max_length=180)

    @field_validator('title')
    @classmethod
    def _clean_doc_title(cls, value: str) -> str:
        return _clean_title(value, 180)


class Ask(BaseModel):
    question: str = Field(min_length=3, max_length=2000)
    conversation_id: uuid.UUID | None = None
    document_id: uuid.UUID | None = None
    search_mode: Literal['docs', 'web', 'hybrid'] = 'docs'


class UpdateConversation(BaseModel):
    model_config = ConfigDict(extra='forbid')

    title: str = Field(min_length=1, max_length=120)

    @field_validator('title')
    @classmethod
    def _clean_conv_title(cls, value: str) -> str:
        return _clean_title(value, 120)


class Feedback(BaseModel):
    model_config = ConfigDict(extra='forbid')

    document_id: uuid.UUID | None = None
    conversation_id: uuid.UUID | None = None
    message_id: int | None = None
    rating: int = Field(ge=-1, le=1)
    note: str = Field(default='', max_length=500)


class UpdateFeedback(BaseModel):
    model_config = ConfigDict(extra='forbid')

    rating: int = Field(ge=-1, le=1)
    note: str = Field(default='', max_length=500)


@app.get('/', response_class=HTMLResponse, include_in_schema=False)
def home(request: Request):
    return templates.TemplateResponse('index.html', {'request': request, 'region': settings().aws_region,
                                                     'mode': 'single-workspace demo'})


@app.get('/api/docs', include_in_schema=False)
def legacy_docs_redirect():
    return RedirectResponse(url='/docs')


@app.get('/health/live', tags=['Health'], summary='Liveness check')
def live(): return {'status': 'alive'}


@app.get('/health/ready', tags=['Health'], summary='Readiness check (verifies database connectivity)')
def ready():
    try:
        with connection() as conn:
            conn.execute('SELECT 1').fetchone()
        return {'status': 'ready'}
    except Exception as exc:
        raise HTTPException(503, 'Database unavailable') from exc


@app.post('/api/documents/uploads', tags=['Documents'], summary='Request a presigned S3 upload URL')
def create_upload(body: Upload, p: Principal = Depends(get_current_principal)):
    suffix = Path(body.filename).suffix.lower()
    if suffix not in {'.pdf', '.docx', '.txt', '.md'}:
        raise HTTPException(400, 'Allowed types: PDF, DOCX, TXT, MD')
    doc_id = str(uuid.uuid4())
    key = f'tenants/{p.tenant}/users/{p.subject}/documents/{doc_id}/v1{suffix}'
    with connection() as conn:
        conn.execute('''INSERT INTO documents(id,tenant_id,title,owner_sub,allowed_groups,s3_key,status,current_version)
                        VALUES (%s,%s,%s,%s,%s,%s,'pending',1)''',
                     (doc_id, p.tenant, body.filename, p.subject, [], key))
        audit(conn, p.subject, p.tenant,
              'upload_requested', {'document_id': doc_id})
    # Browser PUTs to S3; a separate completion request triggers synchronous ingestion.
    url = client('s3').generate_presigned_url('put_object', Params={'Bucket': settings().s3_bucket,
                                                                    'Key': key, 'ContentType': 'application/octet-stream'}, ExpiresIn=300)
    return {'document_id': doc_id, 'upload_url': url, 'headers': {'Content-Type': 'application/octet-stream'}}


class CompleteUpload(BaseModel):
    document_id: uuid.UUID


@app.post('/api/documents/complete', tags=['Documents'], summary='Mark upload complete and ingest document')
def complete_upload(body: CompleteUpload, p: Principal = Depends(get_current_principal)):
    with connection() as conn:
        row = conn.execute("""SELECT s3_key,status FROM documents WHERE id=%s AND tenant_id=%s AND owner_sub=%s""",
                           (body.document_id, p.tenant, p.subject)).fetchone()
    if not row:
        raise HTTPException(404, 'Document not found')
    if row['status'] == 'ready':
        return {'status': 'ready'}
    if row['status'] == 'processing':
        raise HTTPException(409, 'Already processing')
    try:
        process_s3_key(row['s3_key'])
    except Exception as exc:
        raise HTTPException(
            502, 'Ingestion failed. Check server logs and document status.') from exc
    return {'status': 'ready'}


def _order_clause(sort_by: str, sort_dir: str, allowed: dict[str, str], default_col: str = 'created_at') -> str:
    col = allowed.get(sort_by, default_col)
    direction = 'ASC' if sort_dir.lower() == 'asc' else 'DESC'
    return f'{col} {direction}'


@app.get('/api/documents', tags=['Documents'], summary='List current user documents')
def documents(
    page: int = Query(0, ge=0),
    size: int = Query(10, ge=1, le=100),
    search: str = Query(''),
    sort_by: str = Query('created_at'),
    sort_dir: str = Query('desc'),
    p: Principal = Depends(get_current_principal),
):
    allowed_sort = {
        'created_at': 'created_at',
        'title': 'title',
        'status': 'status',
        'chunk_count': 'chunk_count',
    }
    order = _order_clause(sort_by, sort_dir, allowed_sort)
    where = 'tenant_id=%s AND owner_sub=%s'
    params: list = [p.tenant, p.subject]
    term = search.strip()
    if term:
        where += ' AND title ILIKE %s'
        params.append(f'%{term}%')

    with connection() as conn:
        total = conn.execute(f'SELECT count(*) AS total FROM documents WHERE {where}', tuple(params)).fetchone()['total']
        rows = conn.execute(
            f'''SELECT id,title,status,current_version,chunk_count,created_at FROM documents
                WHERE {where}
                ORDER BY {order} LIMIT %s OFFSET %s''',
            (*params, size, page * size),
        ).fetchall()
    return {'documents': rows, 'total': total, 'page': page, 'size': size}


_DOC_MIME_TYPES: dict[str, str] = {
    '.pdf': 'application/pdf',
    '.txt': 'text/plain; charset=utf-8',
    '.md': 'text/plain; charset=utf-8',
    '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
}


def _document_content_type(s3_key: str, title: str = '') -> str:
    suffix = Path(s3_key or title).suffix.lower()
    return _DOC_MIME_TYPES.get(suffix, 'application/octet-stream')


def _content_disposition(disposition: str, title: str, s3_key: str = '') -> str:
    name = (title or Path(s3_key).name or 'document').strip()
    suffix = Path(s3_key).suffix.lower()
    if suffix and not name.lower().endswith(suffix):
        name = f'{name}{suffix}'
    ascii_name = re.sub(r'[^A-Za-z0-9._\- ]+', '_', name).strip() or f'document{suffix}'
    utf8_name = quote(name, safe='')
    return f"{disposition}; filename=\"{ascii_name}\"; filename*=UTF-8''{utf8_name}"


@app.get('/api/documents/{document_id}', tags=['Documents'], summary='Get a document owned by the current user')
def get_document(document_id: uuid.UUID, p: Principal = Depends(get_current_principal)):
    with connection() as conn:
        row = conn.execute('''SELECT id,title,status,current_version,chunk_count,s3_key,created_at FROM documents
            WHERE id=%s AND tenant_id=%s AND owner_sub=%s''', (document_id, p.tenant, p.subject)).fetchone()
    if not row:
        raise HTTPException(404, 'Document not found')
    s3_key = row.get('s3_key') or ''
    content_type = _document_content_type(s3_key, row.get('title') or '')
    view_url = None
    download_url = None
    bucket = settings().s3_bucket
    if bucket and s3_key:
        s3 = client('s3')
        view_url = s3.generate_presigned_url(
            'get_object',
            Params={
                'Bucket': bucket,
                'Key': s3_key,
                'ResponseContentType': content_type,
                'ResponseContentDisposition': _content_disposition('inline', row.get('title') or '', s3_key),
            },
            ExpiresIn=300,
        )
        download_url = s3.generate_presigned_url(
            'get_object',
            Params={
                'Bucket': bucket,
                'Key': s3_key,
                'ResponseContentType': content_type,
                'ResponseContentDisposition': _content_disposition('attachment', row.get('title') or '', s3_key),
            },
            ExpiresIn=300,
        )
    result = {k: v for k, v in row.items() if k != 's3_key'}
    result['view_url'] = view_url
    result['download_url'] = download_url
    result['content_type'] = content_type
    return result


@app.put('/api/documents/{document_id}', tags=['Documents'], summary='Rename a document owned by the current user')
def update_document(document_id: uuid.UUID, body: UpdateDocument, p: Principal = Depends(get_current_principal)):
    with connection() as conn:
        row = conn.execute('''UPDATE documents SET title=%s
            WHERE id=%s AND tenant_id=%s AND owner_sub=%s
            RETURNING id,title,status,current_version,chunk_count,created_at''',
                           (body.title, document_id, p.tenant, p.subject)).fetchone()
        if not row:
            raise HTTPException(404, 'Document not found')
        audit(conn, p.subject, p.tenant, 'document_updated', {
              'document_id': str(document_id), 'title': body.title})
    return row


@app.delete('/api/documents/{document_id}', tags=['Documents'], summary='Delete a document owned by the current user')
def remove_document(document_id: uuid.UUID, p: Principal = Depends(get_current_principal)):
    with connection() as conn:
        row = conn.execute('''SELECT id,s3_key,status,current_version,chunk_count FROM documents
            WHERE id=%s AND tenant_id=%s AND owner_sub=%s''', (document_id, p.tenant, p.subject)).fetchone()
    if not row:
        raise HTTPException(404, 'Document not found')

    chunk_count = row.get('chunk_count') or 0
    if row['status'] == 'ready' or chunk_count > 0:
        ids = [f"{row['id']}:{row['current_version']}:{i}" for i in range(chunk_count or 200)]
        delete_document(p.tenant, ids)

    bucket = settings().s3_bucket
    if bucket and row['s3_key']:
        try:
            client('s3').delete_object(Bucket=bucket, Key=row['s3_key'])
        except ClientError as exc:
            code = exc.response.get('Error', {}).get('Code', '')
            if row['status'] != 'pending' and code not in ('NoSuchKey', '404'):
                raise HTTPException(502, 'Failed to delete document from storage') from exc

    with connection() as conn:
        deleted = conn.execute(
            'DELETE FROM documents WHERE id=%s AND tenant_id=%s AND owner_sub=%s RETURNING id',
            (document_id, p.tenant, p.subject),
        ).fetchone()
        if not deleted:
            raise HTTPException(404, 'Document not found')
        audit(conn, p.subject, p.tenant, 'document_deleted', {'document_id': str(document_id)})
    return {'deleted': True, 'document_id': str(document_id)}


def _handle_input_guardrail(p: Principal, body: Ask, reason: str) -> dict:
    conversation_id = ensure_conversation(p.tenant, p.subject, body.conversation_id, body.question)
    refusal = input_blocked_message(reason)
    with connection() as conn:
        audit(
            conn,
            p.subject,
            p.tenant,
            'guardrail_input_blocked',
            {
                'reason': reason,
                'prompt': sanitize_audit_prompt(body.question),
                'conversation_id': str(conversation_id),
            },
        )
    assistant_msg_id = save_turn(
        p.tenant,
        p.subject,
        conversation_id,
        body.question,
        refusal,
        sources=[],
        status='guardrail_blocked',
    )
    return {
        'answer': refusal,
        'sources': [],
        'status': 'guardrail_blocked',
        'guardrail_reason': reason,
        'conversation_id': str(conversation_id),
        'message_id': assistant_msg_id,
    }


def _validate_selected_document(p: Principal, document_id: uuid.UUID | None) -> None:
    if document_id is None:
        return
    with connection() as conn:
        doc = conn.execute(
            'SELECT status FROM documents WHERE id=%s AND tenant_id=%s AND owner_sub=%s',
            (document_id, p.tenant, p.subject),
        ).fetchone()
    if not doc:
        raise HTTPException(404, 'Document not found')
    if doc['status'] != 'ready':
        raise HTTPException(400, f"Selected document is not ready yet (status: {doc['status']}).")


def _handle_email_route(p: Principal, body: Ask, route, prior: list[dict] | None = None) -> dict:
    email_rate_limiter.check_and_record(p.tenant, p.subject)
    draft_res = draft_email_action(p, body.question, route, history=prior)
    conversation_id = ensure_conversation(p.tenant, p.subject, body.conversation_id, body.question)
    draft_status = draft_res['status']

    if draft_status == 'guardrail_blocked':
        with connection() as conn:
            audit(
                conn,
                p.subject,
                p.tenant,
                'guardrail_output_blocked',
                {
                    'conversation_id': str(conversation_id),
                    'reason': 'sensitive_or_prompt_leak',
                    'prompt': sanitize_audit_prompt(body.question),
                },
            )
        assistant_msg_id = save_turn(
            p.tenant,
            p.subject,
            conversation_id,
            body.question,
            draft_res['answer'],
            sources=[],
            status='guardrail_blocked',
        )
        return {
            'answer': draft_res['answer'],
            'sources': [],
            'status': 'guardrail_blocked',
            'guardrail_reason': 'sensitive_or_prompt_leak',
            'conversation_id': str(conversation_id),
            'message_id': assistant_msg_id,
        }

    if draft_status in ('invalid_recipient', 'no_evidence'):
        assistant_msg_id = save_turn(
            p.tenant,
            p.subject,
            conversation_id,
            body.question,
            draft_res['answer'],
            sources=[],
            status='no_evidence',
        )
        return {
            'answer': draft_res['answer'],
            'sources': [],
            'status': 'no_evidence',
            'conversation_id': str(conversation_id),
            'message_id': assistant_msg_id,
        }

    action_payload = draft_res['action_payload']
    draft_sources = draft_res.get('sources', [])
    must_approve_email = settings().hitl_enabled or settings().email_require_approval

    if not must_approve_email:
        try:
            send_res = send_approved_email(action_payload)
            final_answer = send_res['answer']
            final_sources = draft_sources
            final_status = 'answered'
            with connection() as conn:
                audit(
                    conn,
                    p.subject,
                    p.tenant,
                    'email_sent',
                    {
                        'to': send_res['action_payload']['to'],
                        'provider': send_res['action_payload']['provider'],
                        'simulated': send_res['action_payload']['delivery_status'] == 'simulated',
                    },
                )
        except (EmailDeliveryError, RecipientValidationError) as exc:
            final_answer = f'Sending the email failed: {exc}'
            final_sources = []
            final_status = 'no_evidence'
        assistant_msg_id = save_turn(
            p.tenant,
            p.subject,
            conversation_id,
            body.question,
            final_answer,
            sources=final_sources,
            status=final_status,
        )
        return {
            'answer': final_answer,
            'sources': final_sources,
            'status': final_status,
            'conversation_id': str(conversation_id),
            'message_id': assistant_msg_id,
        }

    assistant_msg_id = save_turn(
        p.tenant,
        p.subject,
        conversation_id,
        body.question,
        draft_res['answer'],
        sources=[],
        status='pending_approval',
    )
    doc_uuid = uuid.UUID(route.document_id) if route.document_id else body.document_id
    with connection() as conn:
        row = conn.execute(
            """INSERT INTO approvals(
                   tenant_id, requester, question, status,
                   conversation_id, document_id, message_id, trigger_reason,
                   action_payload, result_sources
               )
               VALUES (%s, %s, %s, 'pending', %s, %s, %s, 'external_send', %s::jsonb, %s::jsonb)
               RETURNING id""",
            (
                p.tenant,
                p.subject,
                body.question,
                conversation_id,
                doc_uuid,
                assistant_msg_id,
                json.dumps(action_payload),
                json.dumps(draft_sources),
            ),
        ).fetchone()
        audit(
            conn,
            p.subject,
            p.tenant,
            'approval_requested',
            {
                'id': str(row['id']),
                'trigger_reason': 'external_send',
                'agent': 'email_agent',
                'to': action_payload.get('to'),
                'conversation_id': str(conversation_id),
            },
        )
    return {
        'answer': draft_res['answer'],
        'sources': [],
        'status': 'pending_approval',
        'approval_id': str(row['id']),
        'approval_status': 'pending',
        'approval_trigger_reason': 'external_send',
        'action_payload': action_payload,
        'conversation_id': str(conversation_id),
        'message_id': assistant_msg_id,
    }


def _handle_approval_route(p: Principal, body: Ask, route) -> dict:
    approval_reason = route.trigger_reason
    conversation_id = ensure_conversation(p.tenant, p.subject, body.conversation_id, body.question)
    pending_text = approval_pending_message(approval_reason)
    assistant_msg_id = save_turn(
        p.tenant,
        p.subject,
        conversation_id,
        body.question,
        pending_text,
        sources=[],
        status='pending_approval',
    )
    doc_uuid = uuid.UUID(route.document_id) if route.document_id else body.document_id
    other_payload = {'type': approval_reason, 'agent': route.agent}
    with connection() as conn:
        row = conn.execute(
            """INSERT INTO approvals(
                   tenant_id, requester, question, status,
                   conversation_id, document_id, message_id, trigger_reason,
                   action_payload
               )
               VALUES (%s, %s, %s, 'pending', %s, %s, %s, %s, %s::jsonb)
               RETURNING id""",
            (
                p.tenant,
                p.subject,
                body.question,
                conversation_id,
                doc_uuid,
                assistant_msg_id,
                approval_reason,
                json.dumps(other_payload),
            ),
        ).fetchone()
        audit(
            conn,
            p.subject,
            p.tenant,
            'approval_requested',
            {
                'id': str(row['id']),
                'trigger_reason': approval_reason,
                'agent': route.agent,
                'conversation_id': str(conversation_id),
            },
        )
    return {
        'answer': pending_text,
        'sources': [],
        'status': 'pending_approval',
        'approval_id': str(row['id']),
        'approval_status': 'pending',
        'approval_trigger_reason': approval_reason,
        'action_payload': other_payload,
        'conversation_id': str(conversation_id),
        'message_id': assistant_msg_id,
    }


def _finalize_and_save_chat_result(
    p: Principal,
    body: Ask,
    conversation_id: uuid.UUID,
    route_agent: str,
    result: dict,
) -> dict:
    if result.get('answer') == OUTPUT_BLOCKED_MESSAGE:
        with connection() as conn:
            audit(
                conn,
                p.subject,
                p.tenant,
                'guardrail_output_blocked',
                {
                    'conversation_id': str(conversation_id),
                    'reason': 'sensitive_or_prompt_leak',
                    'prompt': sanitize_audit_prompt(body.question),
                },
            )
        result['status'] = 'guardrail_blocked'
        result['guardrail_reason'] = 'sensitive_or_prompt_leak'
        result['sources'] = []
    elif result.get('status') == 'guardrail_blocked':
        with connection() as conn:
            audit(
                conn,
                p.subject,
                p.tenant,
                'guardrail_input_blocked',
                {
                    'reason': 'prompt_extraction',
                    'prompt': sanitize_audit_prompt(body.question),
                    'conversation_id': str(conversation_id),
                },
            )
        result['guardrail_reason'] = 'prompt_extraction'
        result['sources'] = []
    assistant_msg_id = save_turn(
        p.tenant,
        p.subject,
        conversation_id,
        body.question,
        result['answer'],
        sources=result.get('sources', []),
        status=result.get('status', 'answered'),
    )
    return {
        **result,
        'agent': result.get('agent', route_agent),
        'conversation_id': str(conversation_id),
        'message_id': assistant_msg_id,
    }


def _sse_event(event: str, payload: dict) -> str:
    return f'event: {event}\ndata: {json.dumps(payload, default=str)}\n\n'


@app.get('/api/chat/capabilities', tags=['Chat'], summary='Get available chat search modes and provider status')
def chat_capabilities(_p: Principal = Depends(get_current_principal)):
    return {
        'web_search_available': is_web_search_configured(),
        'web_search_enabled': bool(settings().web_search_enabled),
        'default_search_mode': 'docs',
        'modes': ['docs', 'web', 'hybrid'],
    }


@app.post('/api/chat', tags=['Chat'], summary='Ask a question against your indexed documents')
def ask(body: Ask, p: Principal = Depends(get_current_principal)):
    reason = classify_input(body.question)
    if reason == 'empty_input':
        raise HTTPException(400, 'Please enter a non-empty question.')
    if reason:
        return _handle_input_guardrail(p, body, reason)
    if body.search_mode != 'web':
        _validate_selected_document(p, body.document_id)

    prior = history(p.tenant, p.subject, body.conversation_id) if body.conversation_id else []
    route = route_request(
        p,
        body.question,
        explicit_document_id=body.document_id if body.search_mode != 'web' else None,
        hitl_enabled=settings().hitl_enabled,
        history=prior,
        search_mode=body.search_mode,
    )

    if route.agent == 'email_agent':
        return _handle_email_route(p, body, route, prior=prior)

    if route.requires_approval and route.trigger_reason:
        return _handle_approval_route(p, body, route)

    conversation_id = ensure_conversation(p.tenant, p.subject, body.conversation_id, body.question)
    if route.missing_requested_filename:
        missing_answer = (
            f"I could not find a ready document matching '{route.missing_requested_filename}' "
            'in your account.'
        )
        assistant_msg_id = save_turn(
            p.tenant,
            p.subject,
            conversation_id,
            body.question,
            missing_answer,
            sources=[],
            status='no_evidence',
        )
        return {
            'answer': missing_answer,
            'sources': [],
            'status': 'no_evidence',
            'agent': route.agent,
            'conversation_id': str(conversation_id),
            'message_id': assistant_msg_id,
        }

    effective_doc_id = (
        None
        if body.search_mode == 'web'
        else (body.document_id or (uuid.UUID(route.document_id) if route.document_id else None))
    )
    result = chat(p, body.question, prior, effective_doc_id, route=route)
    return _finalize_and_save_chat_result(p, body, conversation_id, route.agent, result)


@app.post('/api/chat/stream', tags=['Chat'], summary='Stream a chat response via SSE')
def ask_stream(body: Ask, p: Principal = Depends(get_current_principal)):
    reason = classify_input(body.question)
    if reason == 'empty_input':
        raise HTTPException(400, 'Please enter a non-empty question.')
    if not reason and body.search_mode != 'web':
        _validate_selected_document(p, body.document_id)

    def event_stream():
        try:
            if reason:
                yield _sse_event('done', _handle_input_guardrail(p, body, reason))
                return

            yield _sse_event('status', {'stage': 'routing', 'label': 'Analyzing your request...'})
            prior = history(p.tenant, p.subject, body.conversation_id) if body.conversation_id else []
            route = route_request(
                p,
                body.question,
                explicit_document_id=body.document_id if body.search_mode != 'web' else None,
                hitl_enabled=settings().hitl_enabled,
                history=prior,
                search_mode=body.search_mode,
            )

            if route.agent == 'email_agent':
                yield _sse_event('status', {'stage': 'drafting_email', 'label': 'Drafting email from your documents...'})
                yield _sse_event('done', _handle_email_route(p, body, route, prior=prior))
                return

            if route.requires_approval and route.trigger_reason:
                yield _sse_event('done', _handle_approval_route(p, body, route))
                return

            conversation_id = ensure_conversation(p.tenant, p.subject, body.conversation_id, body.question)
            yield _sse_event('meta', {'conversation_id': str(conversation_id), 'agent': route.agent})

            if route.missing_requested_filename:
                missing_answer = (
                    f"I could not find a ready document matching '{route.missing_requested_filename}' "
                    'in your account.'
                )
                assistant_msg_id = save_turn(
                    p.tenant,
                    p.subject,
                    conversation_id,
                    body.question,
                    missing_answer,
                    sources=[],
                    status='no_evidence',
                )
                yield _sse_event('done', {
                    'answer': missing_answer,
                    'sources': [],
                    'status': 'no_evidence',
                    'agent': route.agent,
                    'conversation_id': str(conversation_id),
                    'message_id': assistant_msg_id,
                })
                return

            effective_doc_id = (
                None
                if body.search_mode == 'web'
                else (body.document_id or (uuid.UUID(route.document_id) if route.document_id else None))
            )
            final_result: dict | None = None

            for ev in rag_stream_chat(p, body.question, prior, effective_doc_id, route=route):
                ev_type = ev.get('type')
                if ev_type == 'status':
                    yield _sse_event('status', {'stage': ev.get('stage', ''), 'label': ev.get('label', '')})
                elif ev_type == 'delta':
                    yield _sse_event('delta', {'text': ev.get('text', '')})
                elif ev_type == 'result':
                    final_result = ev.get('result')

            if final_result is None:
                final_result = {
                    'answer': 'I could not generate an answer. Please try again.',
                    'sources': [],
                    'status': 'answered',
                    'agent': route.agent,
                }

            done_payload = _finalize_and_save_chat_result(
                p,
                body,
                conversation_id,
                route.agent,
                final_result,
            )
            yield _sse_event('done', done_payload)
        except HTTPException as exc:
            yield _sse_event('error', {'message': str(exc.detail), 'status_code': exc.status_code})
        except Exception:
            log.exception('Streaming chat failed')
            yield _sse_event('error', {'message': 'Failed to generate response. Please retry.', 'status_code': 500})

    return StreamingResponse(
        event_stream(),
        media_type='text/event-stream',
        headers={
            'Cache-Control': 'no-cache, no-transform',
            'Connection': 'keep-alive',
            'X-Accel-Buffering': 'no',
        },
    )


@app.get('/api/conversations', tags=['Chat'], summary='List conversations owned by the current user')
def conversations(search: str = Query(''), p: Principal = Depends(get_current_principal)):
    rows = list_conversations(p.tenant, p.subject, search=search)
    return {'conversations': rows, 'total': len(rows)}


@app.get('/api/conversations/{conversation_id}/messages', tags=['Chat'], summary='List messages in a conversation owned by the current user')
def conversation_messages(conversation_id: uuid.UUID, p: Principal = Depends(get_current_principal)):
    return {'conversation_id': str(conversation_id), 'messages': list_messages(p.tenant, p.subject, conversation_id)}


@app.put('/api/conversations/{conversation_id}', tags=['Chat'], summary='Rename a conversation owned by the current user')
def update_conversation(conversation_id: uuid.UUID, body: UpdateConversation, p: Principal = Depends(get_current_principal)):
    return rename_conversation(p.tenant, p.subject, conversation_id, body.title)


@app.delete('/api/conversations/{conversation_id}', tags=['Chat'], summary='Delete a conversation owned by the current user')
def remove_conversation(conversation_id: uuid.UUID, p: Principal = Depends(get_current_principal)):
    delete_conversation(p.tenant, p.subject, conversation_id)
    with connection() as conn:
        audit(conn, p.subject, p.tenant, 'conversation_deleted', {'conversation_id': str(conversation_id)})
    return {'deleted': True, 'conversation_id': str(conversation_id)}


@app.post('/api/feedback', tags=['Feedback'], summary='Submit feedback rating and optional note')
def feedback(body: Feedback, p: Principal = Depends(get_current_principal)):
    with connection() as conn:
        if body.document_id is not None:
            doc = conn.execute(
                'SELECT 1 FROM documents WHERE id=%s AND tenant_id=%s AND owner_sub=%s',
                (body.document_id, p.tenant, p.subject),
            ).fetchone()
            if not doc:
                raise HTTPException(404, 'Document not found')

        conv_id = body.conversation_id
        if body.message_id is not None:
            msg = conn.execute(
                """SELECT conversation_id FROM chat_messages
                   WHERE id=%s AND tenant_id=%s AND user_id=%s AND role='assistant'""",
                (body.message_id, p.tenant, p.subject),
            ).fetchone()
            if not msg:
                raise HTTPException(404, 'Message not found')
            conv_id = conv_id or msg['conversation_id']

        if conv_id is not None:
            conv = conn.execute(
                'SELECT 1 FROM conversations WHERE id=%s AND tenant_id=%s AND user_id=%s',
                (conv_id, p.tenant, p.subject),
            ).fetchone()
            if not conv:
                raise HTTPException(404, 'Conversation not found')

        if body.message_id is not None:
            row = conn.execute(
                '''INSERT INTO feedback(tenant_id,actor,document_id,conversation_id,message_id,rating,note)
                   VALUES (%s,%s,%s,%s,%s,%s,%s)
                   ON CONFLICT (tenant_id, actor, message_id) WHERE message_id IS NOT NULL
                   DO UPDATE SET
                       rating = EXCLUDED.rating,
                       note = EXCLUDED.note,
                       document_id = COALESCE(EXCLUDED.document_id, feedback.document_id),
                       created_at = now()
                   RETURNING id,document_id,conversation_id,message_id,rating,note,created_at''',
                (p.tenant, p.subject, body.document_id, conv_id, body.message_id, body.rating, body.note),
            ).fetchone()
        else:
            row = conn.execute(
                '''INSERT INTO feedback(tenant_id,actor,document_id,conversation_id,message_id,rating,note)
                   VALUES (%s,%s,%s,%s,NULL,%s,%s)
                   RETURNING id,document_id,conversation_id,message_id,rating,note,created_at''',
                (p.tenant, p.subject, body.document_id, conv_id, body.rating, body.note),
            ).fetchone()
    return {'saved': True, 'feedback': row}


@app.get('/api/feedback', tags=['Feedback'], summary='List feedback submitted by the current user')
def list_feedback(
    page: int = Query(0, ge=0),
    size: int = Query(10, ge=1, le=100),
    search: str = Query(''),
    rating: int | None = Query(default=None, ge=-1, le=1),
    sort_by: str = Query('created_at'),
    sort_dir: str = Query('desc'),
    p: Principal = Depends(get_current_principal),
):
    allowed_sort = {'created_at': 'f.created_at', 'rating': 'f.rating'}
    order = _order_clause(sort_by, sort_dir, allowed_sort, default_col='f.created_at')
    where = 'f.tenant_id=%s AND f.actor=%s'
    params: list = [p.tenant, p.subject]
    if rating is not None:
        where += ' AND f.rating=%s'
        params.append(rating)
    term = search.strip()
    if term:
        where += " AND (f.note ILIKE %s OR COALESCE(d.title, '') ILIKE %s OR COALESCE(c.title, '') ILIKE %s)"
        like = f'%{term}%'
        params.extend([like, like, like])

    joins = '''FROM feedback f
               LEFT JOIN documents d ON d.id = f.document_id AND d.tenant_id = f.tenant_id
               LEFT JOIN conversations c ON c.id = f.conversation_id AND c.tenant_id = f.tenant_id
               LEFT JOIN chat_messages m ON m.id = f.message_id AND m.tenant_id = f.tenant_id'''

    with connection() as conn:
        stats_row = conn.execute(
            '''SELECT count(*) AS total,
                      count(*) FILTER (WHERE rating = 1) AS positive,
                      count(*) FILTER (WHERE rating = 0) AS neutral,
                      count(*) FILTER (WHERE rating = -1) AS negative
               FROM feedback
               WHERE tenant_id=%s AND actor=%s''',
            (p.tenant, p.subject),
        ).fetchone()
        total = conn.execute(
            f'SELECT count(*) AS total {joins} WHERE {where}',
            tuple(params),
        ).fetchone()['total']
        rows = conn.execute(
            f'''SELECT f.id, f.document_id, f.conversation_id, f.message_id,
                       f.rating, f.note, f.created_at,
                       d.title AS document_title,
                       c.title AS conversation_title,
                       LEFT(m.content, 240) AS message_excerpt
                {joins}
                WHERE {where}
                ORDER BY {order} LIMIT %s OFFSET %s''',
            (*params, size, page * size),
        ).fetchall()

    positive = int(stats_row['positive'] or 0)
    neutral = int(stats_row['neutral'] or 0)
    negative = int(stats_row['negative'] or 0)
    rated = positive + negative
    satisfaction_rate = round((positive / rated) * 100, 1) if rated > 0 else None

    return {
        'feedback': rows,
        'total': total,
        'page': page,
        'size': size,
        'summary': {
            'total': int(stats_row['total'] or 0),
            'positive': positive,
            'neutral': neutral,
            'negative': negative,
            'satisfaction_rate': satisfaction_rate,
        },
    }


@app.put('/api/feedback/{feedback_id}', tags=['Feedback'], summary='Update feedback submitted by the current user')
def update_feedback(feedback_id: int, body: UpdateFeedback, p: Principal = Depends(get_current_principal)):
    with connection() as conn:
        row = conn.execute(
            '''UPDATE feedback SET rating=%s, note=%s
               WHERE id=%s AND tenant_id=%s AND actor=%s
               RETURNING id,document_id,conversation_id,message_id,rating,note,created_at''',
            (body.rating, body.note, feedback_id, p.tenant, p.subject),
        ).fetchone()
    if not row:
        raise HTTPException(404, 'Feedback not found')
    return row


@app.delete('/api/feedback/{feedback_id}', tags=['Feedback'], summary='Delete feedback submitted by the current user')
def delete_feedback(feedback_id: int, p: Principal = Depends(get_current_principal)):
    with connection() as conn:
        row = conn.execute(
            'DELETE FROM feedback WHERE id=%s AND tenant_id=%s AND actor=%s RETURNING id',
            (feedback_id, p.tenant, p.subject),
        ).fetchone()
    if not row:
        raise HTTPException(404, 'Feedback not found')
    return {'deleted': True, 'feedback_id': feedback_id}


@app.get('/api/admin/metrics', tags=['Admin'], summary='Get workspace document and feedback metrics (admin only)')
def metrics(p: Principal = Depends(require_admin)):
    with connection() as conn:
        docs = conn.execute(
            'SELECT status,count(*) AS total FROM documents WHERE tenant_id=%s GROUP BY status', (p.tenant,)).fetchall()
        fb = conn.execute(
            'SELECT rating,count(*) AS total FROM feedback WHERE tenant_id=%s GROUP BY rating', (p.tenant,)).fetchall()
        users_row = conn.execute(
            'SELECT count(*) AS total_users, count(*) FILTER (WHERE is_active) AS active_users FROM users WHERE tenant_id=%s',
            (p.tenant,),
        ).fetchone()
        conv_row = conn.execute(
            'SELECT count(*) AS total_conversations FROM conversations WHERE tenant_id=%s',
            (p.tenant,),
        ).fetchone()
        msg_row = conn.execute(
            "SELECT count(*) AS total_messages, count(*) FILTER (WHERE role='assistant') AS assistant_messages FROM chat_messages WHERE tenant_id=%s",
            (p.tenant,),
        ).fetchone()
        chunks_row = conn.execute(
            "SELECT COALESCE(SUM(chunk_count), 0) AS total_chunks FROM documents WHERE tenant_id=%s AND status='ready'",
            (p.tenant,),
        ).fetchone()
        approvals_row = conn.execute(
            """SELECT count(*) AS total,
                      count(*) FILTER (WHERE status='pending') AS pending,
                      count(*) FILTER (WHERE status='approved') AS approved,
                      count(*) FILTER (WHERE status='rejected') AS rejected
               FROM approvals WHERE tenant_id=%s""",
            (p.tenant,),
        ).fetchone()
        recent_audit = conn.execute(
            """SELECT a.id, a.actor, a.action, a.created_at,
                      u.full_name AS user_name, u.email AS user_email
               FROM audit_events a
               LEFT JOIN users u ON u.id::text = a.actor
               WHERE a.tenant_id=%s
               ORDER BY a.created_at DESC, a.id DESC
               LIMIT 10""",
            (p.tenant,),
        ).fetchall()

    pos = sum(int(r['total']) for r in fb if r['rating'] == 1)
    neg = sum(int(r['total']) for r in fb if r['rating'] == -1)
    satisfaction_rate = round((pos / (pos + neg)) * 100) if (pos + neg) > 0 else None

    cfg = settings()
    system_info = {
        'db_healthy': True,
        'chat_model': cfg.groq_chat_model,
        'embed_provider': cfg.embed_provider,
        'embed_model': cfg.pinecone_embed_model if cfg.embed_provider == 'pinecone' else cfg.embed_model,
        'email_provider': cfg.email_provider,
        'hitl_enabled': bool(cfg.hitl_enabled),
        'email_require_approval': bool(cfg.email_require_approval),
        'web_search_enabled': is_web_search_configured(),
    }

    return {
        'documents': docs,
        'feedback': fb,
        'summary': {
            'total_users': int(users_row['total_users']) if users_row else 0,
            'active_users': int(users_row['active_users']) if users_row else 0,
            'total_conversations': int(conv_row['total_conversations']) if conv_row else 0,
            'total_messages': int(msg_row['total_messages']) if msg_row else 0,
            'assistant_messages': int(msg_row['assistant_messages']) if msg_row else 0,
            'total_chunks': int(chunks_row['total_chunks']) if chunks_row else 0,
            'pending_approvals': int(approvals_row['pending']) if approvals_row else 0,
            'approved_approvals': int(approvals_row['approved']) if approvals_row else 0,
            'rejected_approvals': int(approvals_row['rejected']) if approvals_row else 0,
            'satisfaction_rate': satisfaction_rate,
        },
        'system': system_info,
        'recent_audit': recent_audit,
    }


class ApprovalDecision(BaseModel):
    model_config = ConfigDict(extra='forbid')

    approve: bool
    note: str = Field(default='', max_length=500)


def _fetch_approvals(
    base_where: str,
    base_params: list,
    page: int,
    size: int,
    search: str,
    status_filter: str,
    sort_by: str,
    sort_dir: str,
) -> dict:
    allowed_sort = {
        'created_at': 'a.created_at',
        'status': 'a.status',
        'question': 'a.question',
        'trigger_reason': 'a.trigger_reason',
    }
    col = allowed_sort.get(sort_by, 'a.created_at')
    direction = 'ASC' if sort_dir.lower() == 'asc' else 'DESC'
    order = f'{col} {direction}, a.created_at DESC'

    joins = '''FROM approvals a
               LEFT JOIN users req_u ON req_u.id::text = a.requester
               LEFT JOIN users rev_u ON rev_u.id::text = a.reviewer'''

    conditions = [base_where]
    params: list = list(base_params)

    normalized_status = (status_filter or '').strip().lower()
    if normalized_status in ('pending', 'approved', 'rejected'):
        conditions.append('a.status=%s')
        params.append(normalized_status)

    term = search.strip()
    if term:
        like = f'%{term}%'
        conditions.append(
            "(a.question ILIKE %s "
            "OR a.status ILIKE %s "
            "OR COALESCE(a.trigger_reason, '') ILIKE %s "
            "OR COALESCE(a.decision_note, '') ILIKE %s "
            "OR COALESCE(req_u.full_name, '') ILIKE %s "
            "OR COALESCE(req_u.email, '') ILIKE %s "
            "OR COALESCE(rev_u.full_name, '') ILIKE %s "
            "OR COALESCE(rev_u.email, '') ILIKE %s)"
        )
        params.extend([like, like, like, like, like, like, like, like])

    where = ' AND '.join(conditions)

    with connection() as conn:
        summary_row = conn.execute(
            f"""SELECT
                count(*) AS total,
                count(*) FILTER (WHERE a.status = 'pending') AS pending,
                count(*) FILTER (WHERE a.status = 'approved') AS approved,
                count(*) FILTER (WHERE a.status = 'rejected') AS rejected
            FROM approvals a
            WHERE {base_where}""",
            tuple(base_params),
        ).fetchone()

        total = conn.execute(
            f'SELECT count(*) AS total {joins} WHERE {where}',
            tuple(params),
        ).fetchone()['total']

        rows = conn.execute(
            f'''SELECT
                    a.id,
                    a.requester,
                    req_u.full_name AS requester_name,
                    req_u.email AS requester_email,
                    a.question,
                    a.status,
                    COALESCE(a.trigger_reason, 'sensitive_action') AS trigger_reason,
                    COALESCE(a.decision_note, '') AS decision_note,
                    a.reviewer,
                    rev_u.full_name AS reviewer_name,
                    rev_u.email AS reviewer_email,
                    a.conversation_id,
                    a.document_id,
                    a.message_id,
                    COALESCE(a.executed, false) AS executed,
                    a.result_answer,
                    COALESCE(a.result_sources, '[]'::jsonb) AS result_sources,
                    a.action_payload,
                    a.created_at,
                    a.reviewed_at
                {joins}
                WHERE {where}
                ORDER BY {order} LIMIT %s OFFSET %s''',
            (*params, size, page * size),
        ).fetchall()

    return {
        'approvals': rows,
        'total': int(total),
        'page': page,
        'size': size,
        'summary': {
            'total': int(summary_row['total']) if summary_row else 0,
            'pending': int(summary_row['pending']) if summary_row else 0,
            'approved': int(summary_row['approved']) if summary_row else 0,
            'rejected': int(summary_row['rejected']) if summary_row else 0,
        },
    }


@app.get('/api/approvals/me', tags=['Approvals'], summary='List approval requests submitted by the current user')
def my_approvals(
    page: int = Query(0, ge=0),
    size: int = Query(10, ge=1, le=100),
    search: str = Query(''),
    status: str = Query('all'),
    sort_by: str = Query('created_at'),
    sort_dir: str = Query('desc'),
    p: Principal = Depends(get_current_principal),
):
    return _fetch_approvals(
        'a.tenant_id=%s AND a.requester=%s',
        [p.tenant, p.subject],
        page,
        size,
        search,
        status,
        sort_by,
        sort_dir,
    )


@app.get('/api/approvals', tags=['Approvals'], summary='List approval requests (admin only)')
def list_approvals(
    page: int = Query(0, ge=0),
    size: int = Query(10, ge=1, le=100),
    search: str = Query(''),
    status: str = Query('all'),
    sort_by: str = Query('created_at'),
    sort_dir: str = Query('desc'),
    p: Principal = Depends(require_admin),
):
    return _fetch_approvals(
        'a.tenant_id=%s',
        [p.tenant],
        page,
        size,
        search,
        status,
        sort_by,
        sort_dir,
    )


class EmailTestRequest(BaseModel):
    model_config = ConfigDict(extra='forbid')

    to: str = Field(min_length=3, max_length=254)


def _execute_approved_email_delivery(
    approval_id: uuid.UUID,
    tenant: str,
    actor_sub: str,
    is_retry: bool = False,
) -> dict:
    """Atomically claim an approved email payload ('sending') and deliver it."""
    with connection() as conn:
        claimed = conn.execute(
            """UPDATE approvals
               SET action_payload = jsonb_set(
                   COALESCE(action_payload, '{}'::jsonb),
                   '{delivery_status}',
                   '"sending"',
                   true
               )
               WHERE id=%s AND tenant_id=%s AND status='approved'
                 AND COALESCE(executed, false) = false
                 AND COALESCE(action_payload->>'delivery_status', '') NOT IN ('sending', 'sent', 'simulated')
               RETURNING requester, conversation_id, message_id, action_payload,
                         COALESCE(result_sources, '[]'::jsonb) AS result_sources,
                         COALESCE(decision_note, '') AS decision_note""",
            (approval_id, tenant),
        ).fetchone()
        if not claimed:
            current = conn.execute(
                """SELECT status, COALESCE(executed, false) AS executed,
                          COALESCE(action_payload->>'delivery_status', '') AS delivery_status
                   FROM approvals
                   WHERE id=%s AND tenant_id=%s""",
                (approval_id, tenant),
            ).fetchone()
            if not current:
                raise HTTPException(404, 'Approval not found')
            if current['status'] != 'approved':
                raise HTTPException(409, f"Cannot send email while approval status is '{current['status']}'.")
            if current['delivery_status'] == 'sending':
                raise HTTPException(409, 'Email delivery is already in progress.')
            raise HTTPException(409, 'Email has already been delivered.')

    action_payload = dict(claimed.get('action_payload') or {})
    saved_sources = list(claimed.get('result_sources') or [])
    conv_id = claimed['conversation_id']
    msg_id = claimed['message_id']
    note = claimed.get('decision_note') or ''

    try:
        send_res = send_approved_email(action_payload)
        updated_payload = send_res['action_payload']
        final_answer = send_res['answer']
        with connection() as conn:
            conn.execute(
                """UPDATE approvals
                   SET executed=true, action_payload=%s::jsonb, result_answer=%s, result_sources=%s::jsonb
                   WHERE id=%s AND tenant_id=%s""",
                (
                    json.dumps(updated_payload),
                    final_answer,
                    json.dumps(saved_sources),
                    approval_id,
                    tenant,
                ),
            )
            audit(
                conn,
                actor_sub,
                tenant,
                'email_sent',
                {
                    'approval_id': str(approval_id),
                    'to': updated_payload.get('to'),
                    'provider': updated_payload.get('provider'),
                    'simulated': updated_payload.get('delivery_status') == 'simulated',
                    'retried': is_retry,
                },
            )
        update_approval_message(
            tenant,
            claimed['requester'],
            conv_id,
            msg_id,
            final_answer,
            saved_sources,
            'answered',
        )
        return {
            'id': str(approval_id),
            'status': 'approved',
            'executed': True,
            'decision_note': note,
            'action_payload': updated_payload,
            'result_answer': final_answer,
            'result_sources': saved_sources,
            'conversation_id': str(conv_id) if conv_id else None,
            'message_id': msg_id,
        }
    except RecipientValidationError as exc:
        raw_err = str(exc)
        admin_err = raw_err
        safe_chat_msg = (
            'This request was approved by an administrator, but the recipient email address could not be validated.'
        )
    except (EmailDeliveryError, Exception) as exc:
        raw_err = str(exc)
        log.exception('Approved email delivery failed for approval_id=%s', approval_id)
        admin_err = 'Email provider could not deliver the message. Check server logs or SMTP/SES/Resend settings.'
        safe_chat_msg = (
            'This request was approved by an administrator, but email delivery failed. '
            'An administrator can retry sending from the Approvals page.'
        )

    failed_payload = {
        **action_payload,
        'delivery_status': 'failed',
        'error': admin_err,
    }
    with connection() as conn:
        conn.execute(
            """UPDATE approvals
               SET executed=false, action_payload=%s::jsonb, result_answer=%s
               WHERE id=%s AND tenant_id=%s""",
            (json.dumps(failed_payload), safe_chat_msg, approval_id, tenant),
        )
        audit(
            conn,
            actor_sub,
            tenant,
            'email_failed',
            {
                'approval_id': str(approval_id),
                'to': action_payload.get('to'),
                'error': raw_err,
                'retried': is_retry,
            },
        )
    update_approval_message(
        tenant,
        claimed['requester'],
        conv_id,
        msg_id,
        safe_chat_msg,
        [],
        'no_evidence',
    )
    return {
        'id': str(approval_id),
        'status': 'approved',
        'executed': False,
        'decision_note': note,
        'action_payload': failed_payload,
        'result_answer': safe_chat_msg,
        'result_sources': [],
        'conversation_id': str(conv_id) if conv_id else None,
        'message_id': msg_id,
        'execution_error': admin_err,
    }


@app.post('/api/approvals/{approval_id}/decision', tags=['Approvals'], summary='Approve or reject a pending approval (admin only)')
def decide(approval_id: uuid.UUID, body: ApprovalDecision, p: Principal = Depends(require_admin)):
    note = body.note.strip()
    next_status = 'approved' if body.approve else 'rejected'

    with connection() as conn:
        row = conn.execute(
            """SELECT id, requester, question, status, conversation_id, document_id, message_id,
                      action_payload, COALESCE(result_sources, '[]'::jsonb) AS result_sources
               FROM approvals
               WHERE id=%s AND tenant_id=%s""",
            (approval_id, p.tenant),
        ).fetchone()
        if not row:
            raise HTTPException(404, 'Approval not found')
        if row['status'] != 'pending':
            raise HTTPException(409, 'This approval request has already been decided.')

        action_payload = row.get('action_payload')
        is_email_action = isinstance(action_payload, dict) and action_payload.get('type') == 'send_email'
        if is_email_action:
            if body.approve and not settings().email_allow_self_approval and row['requester'] == p.subject:
                raise HTTPException(
                    403,
                    'Self-approval is disabled for outbound emails. Another administrator must review this request.',
                )
        elif not settings().hitl_allow_self_approval and row['requester'] == p.subject:
            raise HTTPException(403, 'Administrators cannot decide their own approval requests.')

        updated = conn.execute(
            """UPDATE approvals
               SET status=%s, reviewer=%s, decision_note=%s, reviewed_at=now()
               WHERE id=%s AND tenant_id=%s AND status='pending'
               RETURNING id""",
            (next_status, p.subject, note, approval_id, p.tenant),
        ).fetchone()
        if not updated:
            raise HTTPException(409, 'This approval request has already been decided.')

        audit(
            conn,
            p.subject,
            p.tenant,
            'approval_decided',
            {'id': str(approval_id), 'approved': body.approve, 'note': note},
        )

        req_user = None
        if body.approve and not is_email_action:
            req_user = conn.execute(
                'SELECT groups, roles FROM users WHERE id::text=%s AND tenant_id=%s',
                (row['requester'], p.tenant),
            ).fetchone()

    conv_id = row['conversation_id']
    msg_id = row['message_id']

    if not body.approve:
        rejection_text = 'This request was rejected by an administrator.'
        if note:
            rejection_text += f'\n\nReviewer note: {note}'
        update_approval_message(
            p.tenant,
            row['requester'],
            conv_id,
            msg_id,
            rejection_text,
            [],
            'approval_rejected',
        )
        return {
            'id': str(approval_id),
            'status': 'rejected',
            'executed': False,
            'decision_note': note,
            'action_payload': action_payload,
            'result_answer': None,
            'result_sources': [],
            'conversation_id': str(conv_id) if conv_id else None,
            'message_id': msg_id,
        }

    # Dedicated Email Agent execution when approved
    if is_email_action:
        return _execute_approved_email_delivery(approval_id, p.tenant, p.subject, is_retry=False)

    # Option A: Execute safe read-only RAG using the requester's own Principal (never the admin's).
    req_groups = tuple(req_user['groups']) if req_user and req_user.get('groups') else ('workspace',)
    req_roles = req_user['roles'] if req_user and req_user.get('roles') else []
    requester_principal = Principal(
        subject=row['requester'],
        tenant=p.tenant,
        groups=req_groups,
        admin='admin' in req_roles,
    )

    doc_id = row['document_id']
    if doc_id is not None:
        with connection() as conn:
            doc = conn.execute(
                'SELECT status FROM documents WHERE id=%s AND tenant_id=%s AND owner_sub=%s',
                (doc_id, p.tenant, row['requester']),
            ).fetchone()
        if not doc or doc['status'] != 'ready':
            unavailable_msg = 'Request approved, but the selected document is no longer available or ready.'
            update_approval_message(
                p.tenant,
                row['requester'],
                conv_id,
                msg_id,
                unavailable_msg,
                [],
                'no_evidence',
            )
            return {
                'id': str(approval_id),
                'status': 'approved',
                'executed': False,
                'decision_note': note,
                'result_answer': unavailable_msg,
                'result_sources': [],
                'conversation_id': str(conv_id) if conv_id else None,
                'message_id': msg_id,
            }

    prior = history(p.tenant, row['requester'], conv_id) if conv_id else []
    executed = False
    result_answer: str | None = None
    result_sources: list[dict] = []
    final_status = 'answered'
    execution_error: str | None = None

    try:
        rag_result = (
            chat(requester_principal, row['question'], prior, doc_id)
            if doc_id is not None
            else chat(requester_principal, row['question'], prior)
        )
        if rag_result.get('answer') == OUTPUT_BLOCKED_MESSAGE:
            with connection() as conn:
                audit(
                    conn,
                    row['requester'],
                    p.tenant,
                    'guardrail_output_blocked',
                    {
                        'conversation_id': str(conv_id) if conv_id else None,
                        'reason': 'sensitive_or_prompt_leak',
                        'prompt': sanitize_audit_prompt(row['question']),
                    },
                )
            final_status = 'guardrail_blocked'
            result_answer = rag_result['answer']
            result_sources = []
        elif rag_result.get('status') == 'guardrail_blocked':
            final_status = 'guardrail_blocked'
            result_answer = rag_result['answer']
            result_sources = []
        else:
            final_status = rag_result.get('status', 'answered')
            result_answer = rag_result['answer']
            result_sources = rag_result.get('sources', [])
        executed = True
    except HTTPException as exc:
        execution_error = str(exc.detail)
        result_answer = (
            'This request was approved by an administrator, but generating the answer failed temporarily. '
            'Please ask again in chat.'
        )
        final_status = 'no_evidence'
    except Exception:
        execution_error = 'Answer generation failed temporarily.'
        result_answer = (
            'This request was approved by an administrator, but generating the answer failed temporarily. '
            'Please ask again in chat.'
        )
        final_status = 'no_evidence'

    if executed:
        with connection() as conn:
            conn.execute(
                """UPDATE approvals
                   SET executed=true, result_answer=%s, result_sources=%s::jsonb
                   WHERE id=%s AND tenant_id=%s""",
                (result_answer, json.dumps(result_sources), approval_id, p.tenant),
            )

    update_approval_message(
        p.tenant,
        row['requester'],
        conv_id,
        msg_id,
        result_answer or 'Approved by administrator.',
        result_sources,
        final_status,
    )

    response_payload = {
        'id': str(approval_id),
        'status': 'approved',
        'executed': executed,
        'decision_note': note,
        'result_answer': result_answer,
        'result_sources': result_sources,
        'conversation_id': str(conv_id) if conv_id else None,
        'message_id': msg_id,
    }
    if execution_error:
        response_payload['execution_error'] = execution_error
    return response_payload


@app.post('/api/approvals/{approval_id}/retry', tags=['Approvals'], summary='Retry failed delivery of an approved email (admin only)')
def retry_approval_delivery(approval_id: uuid.UUID, p: Principal = Depends(require_admin)):
    with connection() as conn:
        row = conn.execute(
            """SELECT id, requester, status, action_payload
               FROM approvals
               WHERE id=%s AND tenant_id=%s""",
            (approval_id, p.tenant),
        ).fetchone()
    if not row:
        raise HTTPException(404, 'Approval not found')

    payload = row.get('action_payload')
    if not isinstance(payload, dict) or payload.get('type') != 'send_email':
        raise HTTPException(400, 'Retry is only supported for email approval requests.')
    if row['status'] == 'pending':
        raise HTTPException(409, 'Approve the request first before retrying delivery.')
    if row['status'] == 'rejected':
        raise HTTPException(409, 'Rejected requests cannot be retried.')
    if not settings().email_allow_self_approval and row['requester'] == p.subject:
        raise HTTPException(
            403,
            'Self-approval is disabled for outbound emails. Another administrator must retry delivery.',
        )
    return _execute_approved_email_delivery(approval_id, p.tenant, p.subject, is_retry=True)


@app.post('/api/admin/email/test', tags=['Admin'], summary='Send a test email to verify delivery configuration (admin only)')
def test_email_delivery(body: EmailTestRequest, p: Principal = Depends(require_admin)):
    try:
        res = send_email(
            body.to,
            'Riz AI — Email Configuration Test',
            'Your Riz AI email delivery configuration is working.',
        )
    except RecipientValidationError as exc:
        raise HTTPException(400, str(exc)) from exc
    except EmailDeliveryError as exc:
        log.exception('Admin test email failed')
        with connection() as conn:
            audit(conn, p.subject, p.tenant, 'email_test_failed', {'to': body.to, 'error': str(exc)})
        raise HTTPException(502, f'Email test failed: {exc}') from exc

    with connection() as conn:
        audit(
            conn,
            p.subject,
            p.tenant,
            'email_test_sent',
            {'to': body.to, 'provider': res['provider'], 'simulated': res['simulated']},
        )
    return {**res, 'to': body.to}


@app.delete('/api/approvals/{approval_id}', tags=['Approvals'], summary='Cancel a pending approval or delete an approval record')
def delete_approval(approval_id: uuid.UUID, p: Principal = Depends(get_current_principal)):
    with connection() as conn:
        row = conn.execute(
            """SELECT id, requester, status, conversation_id, message_id
               FROM approvals
               WHERE id=%s AND tenant_id=%s""",
            (approval_id, p.tenant),
        ).fetchone()
        if not row:
            raise HTTPException(404, 'Approval not found')

        if not p.admin:
            if row['requester'] != p.subject:
                raise HTTPException(404, 'Approval not found')
            if row['status'] != 'pending':
                raise HTTPException(409, 'Only pending approval requests can be cancelled.')

        conn.execute(
            'DELETE FROM approvals WHERE id=%s AND tenant_id=%s',
            (approval_id, p.tenant),
        )
        audit(
            conn,
            p.subject,
            p.tenant,
            'approval_deleted',
            {'id': str(approval_id), 'previous_status': row['status']},
        )

    if row['status'] == 'pending' and row['message_id'] is not None:
        update_approval_message(
            p.tenant,
            row['requester'],
            row['conversation_id'],
            row['message_id'],
            'This approval request was cancelled.',
            [],
            'approval_rejected',
        )

    return {'deleted': True, 'id': str(approval_id)}


@app.get('/api/admin/guardrails', tags=['Admin'], summary='Get guardrail block event metrics (admin only)')
def guardrail_metrics(p: Principal = Depends(require_admin)):
    with connection() as conn:
        rows = conn.execute("""SELECT action,count(*) AS total FROM audit_events
            WHERE tenant_id=%s AND action IN ('guardrail_input_blocked','guardrail_output_blocked')
            GROUP BY action ORDER BY action""", (p.tenant,)).fetchall()
    return {'events': rows, 'mode': 'deterministic_demo', 'managed_bedrock_guardrails': False}


@app.get('/api/admin/guardrails/events', tags=['Admin'], summary='List guardrail block events across all users (admin only)')
def guardrail_events(
    page: int = Query(0, ge=0),
    size: int = Query(10, ge=1, le=100),
    search: str = Query(''),
    action: str = Query('all'),
    reason: str = Query('all'),
    sort_by: str = Query('created_at'),
    sort_dir: str = Query('desc'),
    p: Principal = Depends(require_admin),
):
    sort_cols = {
        'created_at': 'a.created_at',
        'action': 'a.action',
        'reason': "COALESCE(a.detail->>'reason', '')",
        'user_name': 'COALESCE(u.full_name, u.email, a.actor)',
    }
    order = f"{sort_cols.get(sort_by, 'a.created_at')} {'ASC' if sort_dir.lower() == 'asc' else 'DESC'}, a.id DESC"

    conditions = [
        'a.tenant_id=%s',
        "a.action IN ('guardrail_input_blocked', 'guardrail_output_blocked')",
    ]
    params: list = [p.tenant]

    if action in ('guardrail_input_blocked', 'guardrail_output_blocked'):
        conditions.append('a.action=%s')
        params.append(action)

    if reason and reason != 'all':
        conditions.append("COALESCE(a.detail->>'reason', '')=%s")
        params.append(reason)

    q = search.strip()
    if q:
        like = f'%{q}%'
        conditions.append(
            "(COALESCE(a.detail->>'prompt', '') ILIKE %s "
            "OR COALESCE(a.detail->>'reason', '') ILIKE %s "
            "OR COALESCE(u.full_name, '') ILIKE %s "
            "OR COALESCE(u.email, '') ILIKE %s "
            'OR a.actor ILIKE %s)'
        )
        params.extend([like, like, like, like, like])

    where = ' AND '.join(conditions)

    with connection() as conn:
        summary_row = conn.execute(
            """SELECT
                count(*) AS total,
                count(*) FILTER (WHERE action='guardrail_input_blocked') AS input_blocked,
                count(*) FILTER (WHERE action='guardrail_output_blocked') AS output_blocked
            FROM audit_events
            WHERE tenant_id=%s AND action IN ('guardrail_input_blocked', 'guardrail_output_blocked')""",
            (p.tenant,),
        ).fetchone()

        top_reason_row = conn.execute(
            """SELECT COALESCE(detail->>'reason', '') AS reason, count(*) AS cnt
            FROM audit_events
            WHERE tenant_id=%s
              AND action IN ('guardrail_input_blocked', 'guardrail_output_blocked')
              AND COALESCE(detail->>'reason', '') <> ''
            GROUP BY detail->>'reason'
            ORDER BY cnt DESC, reason ASC
            LIMIT 1""",
            (p.tenant,),
        ).fetchone()

        total_row = conn.execute(
            f'SELECT count(*) AS cnt FROM audit_events a LEFT JOIN users u ON u.id::text = a.actor WHERE {where}',
            params,
        ).fetchone()
        total = int(total_row['cnt']) if total_row else 0

        rows = conn.execute(
            f"""SELECT
                a.id,
                a.actor,
                u.full_name AS user_name,
                u.email AS user_email,
                a.action,
                COALESCE(a.detail->>'reason', '') AS reason,
                COALESCE(a.detail->>'prompt', '') AS prompt,
                a.created_at
            FROM audit_events a
            LEFT JOIN users u ON u.id::text = a.actor
            WHERE {where}
            ORDER BY {order}
            LIMIT %s OFFSET %s""",
            (*params, size, page * size),
        ).fetchall()

    return {
        'events': rows,
        'total': total,
        'page': page,
        'size': size,
        'summary': {
            'total': int(summary_row['total']) if summary_row else 0,
            'input_blocked': int(summary_row['input_blocked']) if summary_row else 0,
            'output_blocked': int(summary_row['output_blocked']) if summary_row else 0,
            'top_reason': top_reason_row['reason'] if top_reason_row else None,
        },
    }


@app.delete('/api/admin/guardrails/events/{event_id}', tags=['Admin'], summary='Delete a guardrail audit event (admin only)')
def delete_guardrail_event(event_id: int, p: Principal = Depends(require_admin)):
    with connection() as conn:
        deleted = conn.execute(
            """DELETE FROM audit_events
               WHERE id=%s AND tenant_id=%s
                 AND action IN ('guardrail_input_blocked', 'guardrail_output_blocked')
               RETURNING id""",
            (event_id, p.tenant),
        ).fetchone()
        if not deleted:
            raise HTTPException(404, 'Guardrail event not found')
    return {'deleted': True, 'id': event_id}
