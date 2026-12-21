"""User-scoped document resolution for filenames or titles mentioned in chat."""
from pathlib import Path
import re
import uuid

from app.db import connection

_FILENAME_RE = re.compile(
    r'(?:"([^"\n]+\.(?:pdf|docx|txt|md))"|(?<![\w@])([A-Za-z0-9_.\-]+\.(?:pdf|docx|txt|md))\b)',
    re.I,
)


def extract_mentioned_filename(text: str) -> str | None:
    """Return the first explicit document filename mentioned in text, if any."""
    match = _FILENAME_RE.search(text or '')
    if not match:
        return None
    return (match.group(1) or match.group(2) or '').strip() or None


def list_ready_documents(tenant: str, user_id: str) -> list[dict]:
    """List ready documents owned by the user in the tenant."""
    with connection() as conn:
        rows = conn.execute(
            """SELECT id::text AS id,
                      title,
                      COALESCE(current_version, 1) AS current_version,
                      COALESCE(chunk_count, 0) AS chunk_count
               FROM documents
               WHERE tenant_id=%s AND owner_sub=%s AND status='ready'
               ORDER BY created_at DESC
               LIMIT 100""",
            (tenant, user_id),
        ).fetchall()
    return [
        {
            'id': str(r['id']),
            'title': r['title'],
            'current_version': int(r['current_version'] or 1),
            'chunk_count': int(r['chunk_count'] or 0),
        }
        for r in rows
    ]


def _normalize_stem(title: str) -> str:
    stem = Path(title or '').stem
    return ' '.join(re.sub(r'[_\-]+', ' ', stem).split()).lower()


def _match_hint(hint: str, ready_docs: list[dict]) -> dict | None:
    clean = (hint or '').strip().lower()
    if not clean:
        return None
    for doc in ready_docs:
        if doc['title'].strip().lower() == clean:
            return doc
    clean_stem = _normalize_stem(clean)
    if clean_stem:
        for doc in ready_docs:
            if _normalize_stem(doc['title']) == clean_stem:
                return doc
    matches = [doc for doc in ready_docs if clean in doc['title'].lower()]
    if len(matches) == 1:
        return matches[0]
    return None


def resolve_document_for_user(
    tenant: str,
    user_id: str,
    question: str,
    explicit_document_id: uuid.UUID | str | None = None,
    hinted_title: str | None = None,
    ready_docs: list[dict] | None = None,
) -> dict | None:
    """Resolve a target ready document from explicit ID, LLM title hint, or prompt text."""
    docs = ready_docs if ready_docs is not None else list_ready_documents(tenant, user_id)
    if not docs:
        return None

    if explicit_document_id is not None:
        target_id = str(explicit_document_id)
        for doc in docs:
            if doc['id'] == target_id:
                return doc
        return None

    if hinted_title:
        hinted = _match_hint(hinted_title, docs)
        if hinted:
            return hinted

    q_lower = (question or '').lower()
    # Prefer longest exact filename/title match first.
    for doc in sorted(docs, key=lambda d: len(d['title']), reverse=True):
        title_lower = doc['title'].strip().lower()
        if title_lower and title_lower in q_lower:
            return doc

    q_norm = ' '.join(re.sub(r'[_\-]+', ' ', q_lower).split())
    stem_matches: list[dict] = []
    for doc in docs:
        norm_stem = _normalize_stem(doc['title'])
        if len(norm_stem) >= 4 and re.search(rf'\b{re.escape(norm_stem)}\b', q_norm, re.I):
            stem_matches.append(doc)
    if len(stem_matches) == 1:
        return stem_matches[0]

    return None
