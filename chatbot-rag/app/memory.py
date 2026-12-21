import json
import uuid
from fastapi import HTTPException
from app.config import settings
from app.db import connection


def _default_title(question: str) -> str:
    cleaned = ' '.join((question or '').strip().split())
    if not cleaned:
        return 'New conversation'
    return cleaned[:80]


def ensure_conversation(
    tenant: str,
    user_id: str,
    conversation_id: uuid.UUID | None,
    first_question: str,
) -> uuid.UUID:
    """Create a user-owned conversation or verify ownership of an existing one."""
    title = _default_title(first_question)
    if conversation_id is None:
        cid = uuid.uuid4()
        with connection() as conn:
            conn.execute(
                """INSERT INTO conversations (id, tenant_id, user_id, title)
                   VALUES (%s, %s, %s, %s)""",
                (cid, tenant, user_id, title),
            )
        return cid

    with connection() as conn:
        row = conn.execute(
            'SELECT user_id FROM conversations WHERE id=%s AND tenant_id=%s',
            (conversation_id, tenant),
        ).fetchone()
        if row:
            if row['user_id'] != user_id:
                raise HTTPException(404, 'Conversation not found')
            return conversation_id

        msg_row = conn.execute(
            'SELECT user_id FROM chat_messages WHERE tenant_id=%s AND conversation_id=%s LIMIT 1',
            (tenant, conversation_id),
        ).fetchone()
        if msg_row and msg_row['user_id'] != user_id:
            raise HTTPException(404, 'Conversation not found')

        conn.execute(
            """INSERT INTO conversations (id, tenant_id, user_id, title)
               VALUES (%s, %s, %s, %s)""",
            (conversation_id, tenant, user_id, title),
        )
    return conversation_id


def history(tenant: str, user_id: str, conversation_id: uuid.UUID) -> list[dict]:
    with connection() as conn:
        rows = conn.execute(
            """SELECT role, content,
                      COALESCE(sources, '[]'::jsonb) AS sources,
                      COALESCE(status, 'answered') AS status
               FROM (
                   SELECT id, role, content, sources, status, created_at FROM chat_messages
                   WHERE tenant_id=%s AND user_id=%s AND conversation_id=%s
                     AND status NOT IN ('guardrail_blocked', 'pending_approval', 'approval_rejected')
                   ORDER BY id DESC LIMIT %s
               ) recent ORDER BY id ASC""",
            (tenant, user_id, conversation_id, settings().memory_turns * 2),
        ).fetchall()
    return rows


def last_grounded_turn(history_rows: list[dict] | None) -> dict | None:
    """Return the most recent grounded assistant response with its user question and sources."""
    rows = history_rows or []
    for idx in range(len(rows) - 1, -1, -1):
        row = rows[idx]
        if row.get('role') != 'assistant':
            continue
        if (row.get('status') or 'answered') != 'answered':
            continue
        assistant_content = (row.get('content') or '').strip()
        if not assistant_content:
            continue

        user_question = None
        for prev_idx in range(idx - 1, -1, -1):
            prev = rows[prev_idx]
            if prev.get('role') == 'user':
                user_question = (prev.get('content') or '').strip() or None
                break

        return {
            'user_question': user_question,
            'assistant_answer': assistant_content,
            'sources': list(row.get('sources') or []),
        }
    return None


def save_turn(
    tenant: str,
    user_id: str,
    conversation_id: uuid.UUID,
    question: str,
    response: str,
    sources: list | None = None,
    status: str = 'answered',
) -> int:
    sources_json = json.dumps(sources or [])
    final_status = status or 'answered'
    user_status = (
        final_status
        if final_status in ('guardrail_blocked', 'pending_approval', 'approval_rejected')
        else 'answered'
    )
    with connection() as conn:
        with conn.transaction():
            conn.execute(
                """INSERT INTO chat_messages (tenant_id, user_id, conversation_id, role, content, sources, status)
                   VALUES (%s, %s, %s, 'user', %s, '[]'::jsonb, %s)""",
                (tenant, user_id, conversation_id, question, user_status),
            )
            assistant_row = conn.execute(
                """INSERT INTO chat_messages (tenant_id, user_id, conversation_id, role, content, sources, status)
                   VALUES (%s, %s, %s, 'assistant', %s, %s::jsonb, %s)
                   RETURNING id""",
                (tenant, user_id, conversation_id, response, sources_json, final_status),
            ).fetchone()
            conn.execute(
                """UPDATE conversations SET updated_at = now()
                   WHERE id=%s AND tenant_id=%s AND user_id=%s""",
                (conversation_id, tenant, user_id),
            )
    return int(assistant_row['id'])


def list_conversations(tenant: str, user_id: str, search: str = '') -> list[dict]:
    term = search.strip()
    with connection() as conn:
        if term:
            like = f'%{term}%'
            return conn.execute(
                """SELECT c.id, c.title, c.created_at, c.updated_at, hit.matched_excerpt
                   FROM conversations c
                   LEFT JOIN LATERAL (
                       SELECT LEFT(REGEXP_REPLACE(m.content, '\\s+', ' ', 'g'), 140) AS matched_excerpt
                       FROM chat_messages m
                       WHERE m.tenant_id = c.tenant_id
                         AND m.user_id = c.user_id
                         AND m.conversation_id = c.id
                         AND m.status <> 'guardrail_blocked'
                         AND m.content ILIKE %s
                       ORDER BY m.id DESC
                       LIMIT 1
                   ) hit ON true
                   WHERE c.tenant_id=%s AND c.user_id=%s
                     AND (c.title ILIKE %s OR hit.matched_excerpt IS NOT NULL)
                   ORDER BY c.updated_at DESC LIMIT 100""",
                (like, tenant, user_id, like),
            ).fetchall()
        return conn.execute(
            """SELECT id, title, created_at, updated_at, NULL::text AS matched_excerpt
               FROM conversations
               WHERE tenant_id=%s AND user_id=%s
               ORDER BY updated_at DESC LIMIT 100""",
            (tenant, user_id),
        ).fetchall()


def list_messages(tenant: str, user_id: str, conversation_id: uuid.UUID) -> list[dict]:
    with connection() as conn:
        conv = conn.execute(
            'SELECT 1 FROM conversations WHERE id=%s AND tenant_id=%s AND user_id=%s',
            (conversation_id, tenant, user_id),
        ).fetchone()
        if not conv:
            raise HTTPException(404, 'Conversation not found')
        return conn.execute(
            """SELECT m.id, m.role, m.content,
                      COALESCE(m.sources, '[]'::jsonb) AS sources,
                      COALESCE(m.status, 'answered') AS status,
                      f.rating AS feedback_rating,
                      f.note AS feedback_note,
                      CASE WHEN m.role = 'assistant' THEN a.id ELSE NULL END AS approval_id,
                      CASE WHEN m.role = 'assistant' THEN a.status ELSE NULL END AS approval_status,
                      CASE WHEN m.role = 'assistant' THEN NULLIF(a.decision_note, '') ELSE NULL END AS approval_note,
                      CASE WHEN m.role = 'assistant' THEN a.trigger_reason ELSE NULL END AS approval_trigger_reason,
                      m.created_at
               FROM chat_messages m
               LEFT JOIN feedback f
                   ON f.message_id = m.id
                  AND f.tenant_id = m.tenant_id
                  AND f.actor = %s
               LEFT JOIN approvals a
                   ON a.message_id = m.id
                  AND a.tenant_id = m.tenant_id
               WHERE m.tenant_id=%s AND m.user_id=%s AND m.conversation_id=%s
               ORDER BY m.id ASC LIMIT 200""",
            (user_id, tenant, user_id, conversation_id),
        ).fetchall()


def update_approval_message(
    tenant: str,
    user_id: str,
    conversation_id: uuid.UUID | None,
    message_id: int | None,
    content: str,
    sources: list | None,
    status: str,
) -> None:
    """Update a linked HITL chat turn after an admin decision or user cancellation."""
    if message_id is None:
        return
    sources_json = json.dumps(sources or [])
    final_status = status or 'answered'
    user_status = 'answered' if final_status in ('answered', 'no_evidence') else final_status
    with connection() as conn:
        with conn.transaction():
            conn.execute(
                """UPDATE chat_messages
                   SET content=%s, sources=%s::jsonb, status=%s
                   WHERE id=%s AND tenant_id=%s AND user_id=%s AND role='assistant'""",
                (content, sources_json, final_status, message_id, tenant, user_id),
            )
            if conversation_id is not None:
                prev_user = conn.execute(
                    """SELECT id FROM chat_messages
                       WHERE tenant_id=%s AND user_id=%s AND conversation_id=%s
                         AND role='user' AND id < %s
                       ORDER BY id DESC LIMIT 1""",
                    (tenant, user_id, conversation_id, message_id),
                ).fetchone()
                if prev_user:
                    conn.execute(
                        """UPDATE chat_messages SET status=%s
                           WHERE id=%s AND tenant_id=%s AND user_id=%s""",
                        (user_status, prev_user['id'], tenant, user_id),
                    )
                conn.execute(
                    """UPDATE conversations SET updated_at = now()
                       WHERE id=%s AND tenant_id=%s AND user_id=%s""",
                    (conversation_id, tenant, user_id),
                )


def rename_conversation(
    tenant: str,
    user_id: str,
    conversation_id: uuid.UUID,
    title: str,
) -> dict:
    with connection() as conn:
        row = conn.execute(
            """UPDATE conversations
               SET title=%s, updated_at=now()
               WHERE id=%s AND tenant_id=%s AND user_id=%s
               RETURNING id, title, created_at, updated_at""",
            (title, conversation_id, tenant, user_id),
        ).fetchone()
    if not row:
        raise HTTPException(404, 'Conversation not found')
    return row


def delete_conversation(tenant: str, user_id: str, conversation_id: uuid.UUID) -> None:
    with connection() as conn:
        with conn.transaction():
            row = conn.execute(
                """DELETE FROM conversations
                   WHERE id=%s AND tenant_id=%s AND user_id=%s
                   RETURNING id""",
                (conversation_id, tenant, user_id),
            ).fetchone()
            if not row:
                raise HTTPException(404, 'Conversation not found')
            conn.execute(
                """DELETE FROM chat_messages
                   WHERE tenant_id=%s AND user_id=%s AND conversation_id=%s""",
                (tenant, user_id, conversation_id),
            )
