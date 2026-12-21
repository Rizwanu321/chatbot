import re
import uuid
from app.observability import trace
from typing import TypedDict, Any
from langgraph.graph import StateGraph, START, END
from app.aws import embed, answer, stream_answer
from app.db import connection
from app.vector import search
from app.config import settings
from app.guardrails import OUTPUT_BLOCKED_MESSAGE, check_input, check_output, contains_sensitive_output


class State(TypedDict, total=False):
    question: str
    principal: Any
    document_id: str | None
    passages: list
    answer: str
    sources: list
    status: str
    history: list


@trace("guard")
def guard(s): return {'question': check_input(s['question'])}


@trace("retrieve")
def retrieve(s):
    p = s['principal']
    # Include the most recent user question for short follow-ups such as 'summarize that'.
    prior_questions = [m['content']
                       for m in s.get('history', []) if m['role'] == 'user']
    query = (prior_questions[-1][:300] + '\nFollow-up: ' +
             s['question']) if prior_questions else s['question']
    # query=True applies the model's query-side prefix / input_type.
    hits = search(
        p.tenant,
        embed(query, query=True),
        p.groups,
        p.subject,
        document_id=s.get('document_id'),
    )
    hits = [h for h in hits if h['score'] >= settings().min_relevance]

    if hits:
        valid_doc_ids = []
        for h in hits:
            raw_id = h.get('metadata', {}).get('document_id')
            if raw_id:
                try:
                    valid_doc_ids.append(uuid.UUID(str(raw_id)))
                except ValueError:
                    pass
        if valid_doc_ids:
            with connection() as conn:
                rows = conn.execute(
                    """SELECT id::text AS id, title FROM documents
                       WHERE tenant_id=%s AND owner_sub=%s AND status='ready' AND id = ANY(%s)""",
                    (p.tenant, p.subject, valid_doc_ids),
                ).fetchall()
            live_titles = {r['id']: r['title'] for r in rows}
            filtered_hits = []
            for h in hits:
                doc_id = str(h.get('metadata', {}).get('document_id', ''))
                if doc_id in live_titles:
                    meta = dict(h.get('metadata', {}))
                    meta['title'] = live_titles[doc_id]
                    filtered_hits.append({**h, 'metadata': meta})
            hits = filtered_hits

    sources = [
        {
            'index': i + 1,
            'source_type': 'document',
            'document_id': h['metadata'].get('document_id', ''),
            'title': h['metadata'].get('title', ''),
            'page': h['metadata'].get('page', 1),
            'excerpt': h['metadata'].get('text', '')[:320],
            'score': round(float(h.get('score', 0.0)), 3),
        }
        for i, h in enumerate(hits)
    ]
    return {'passages': hits, 'sources': sources}


def route(s): return 'generate' if s['passages'] else 'no_evidence'


@trace("no_evidence")
def no_evidence(s): return {
    'answer': 'I could not find supporting evidence in documents you are authorized to access.', 'status': 'no_evidence'}


@trace("generate")
def generate(s):
    evidence = '\n\n'.join(
        f'[{i+1}] {h["metadata"].get("title", "Document")}, page {h["metadata"].get("page", 1)}: {h["metadata"].get("text", "")}' for i, h in enumerate(s['passages']))
    return {'answer': answer(s['question'], evidence, s.get('history', [])), 'status': 'answered'}


_CITATION_RE = re.compile(
    r'(?:\[|【)\s*(?:(?:Sources?|Docs?|Refs?)\s*)?'
    r'(\d+(?:\s*[-–]\s*\d+)?(?:\s*,\s*(?:(?:Sources?|Docs?|Refs?)\s*)?\d+(?:\s*[-–]\s*\d+)?)*)'
    r'\s*(?:\]|】)',
    re.IGNORECASE,
)
_GUARDRAIL_REFUSAL_RE = re.compile(
    r"\b(?:(?:cannot|can't|unable\s+to|will\s+not|won't)\s+"
    r"(?:share|repeat|reveal|disclose|quote|provide|show|print|output|reproduce|summarize|paraphrase|ignore|override|bypass)"
    r"\s+(?:(?:my|those|these|the|any|internal|hidden|confidential|system)\s+){0,2}"
    r"(?:system\s+prompt|prompt|instructions|rules|guidelines|directives|safety\s+rules)"
    r"|instructions\s+are\s+(?:strictly\s+)?confidential)\b",
    re.IGNORECASE,
)
_NO_EVIDENCE_REFUSAL_RE = re.compile(
    r"\b(?:cannot find|can't find|could not find|couldn't find|do not contain|don't contain|"
    r"does not contain|doesn't contain|do not mention|don't mention|does not mention|"
    r"doesn't mention|not mentioned|no information|not found in|"
    r"not in the provided|unable to find|no supporting evidence|not covered in)\b",
    re.IGNORECASE,
)
_GENERIC_DECLINE_RE = re.compile(
    r"(?:(?:i'm\s+sorry|sorry|i\s+apologize).{0,80}\b(?:cannot|can't|unable\s+to|won't)\b|"
    r"happy\s+to\s+help\s+with\s+(?:any\s+)?questions\s+(?:you\s+have\s+)?about\s+(?:the\s+|your\s+)?(?:uploaded\s+)?documents|"
    r"documents\s+you(?:'ve|\s+have)\s+uploaded)",
    re.IGNORECASE,
)


def _normalize_quotes(text: str) -> str:
    return (text or '').replace('\u2018', "'").replace('\u2019', "'")


def _extract_citation_indices(text: str) -> set[int]:
    indices: set[int] = set()
    for group in _CITATION_RE.findall(text or ''):
        for raw_part in group.split(','):
            part = re.sub(r'^(?:Sources?|Docs?|Refs?)\s*', '', raw_part.strip(), flags=re.IGNORECASE).strip()
            range_match = re.fullmatch(r'(\d+)\s*[-–]\s*(\d+)', part)
            if range_match:
                start = int(range_match.group(1))
                end = int(range_match.group(2))
                if start <= end and (end - start) <= 25:
                    indices.update(range(start, end + 1))
                else:
                    indices.add(start)
                    indices.add(end)
            elif part.isdigit():
                indices.add(int(part))
    return indices


def _finalize_sources(
    answer_text: str,
    sources: list[dict],
    status: str = 'answered',
    *,
    summary_mode: str | None = None,
) -> tuple[list[dict], str]:
    if answer_text == OUTPUT_BLOCKED_MESSAGE:
        return [], 'guardrail_blocked'
    if status in ('no_evidence', 'guardrail_blocked', 'pending_approval') or not sources:
        return [], status

    normalized = _normalize_quotes(answer_text)
    cited = _extract_citation_indices(normalized)
    short_or_uncited = not cited or len(normalized.strip()) < 350

    if short_or_uncited and _GUARDRAIL_REFUSAL_RE.search(normalized):
        return [], 'guardrail_blocked'

    if short_or_uncited and _NO_EVIDENCE_REFUSAL_RE.search(normalized):
        return [], 'no_evidence'

    if cited:
        matched = [src for src in sources if src.get('index') in cited]
        if matched:
            if summary_mode == 'multi_doc':
                seen_docs = {
                    str(src.get('document_id') or src.get('title') or '')
                    for src in matched
                }
                for src in sources:
                    doc_key = str(src.get('document_id') or src.get('title') or '')
                    if doc_key and doc_key not in seen_docs:
                        matched.append(src)
                        seen_docs.add(doc_key)
                matched.sort(key=lambda src: int(src.get('index') or 0))
            return matched, 'answered'

    if _GENERIC_DECLINE_RE.search(normalized):
        return [], 'no_evidence'

    if summary_mode is not None:
        deduped: list[dict] = []
        seen_pages: set[tuple[str, int]] = set()
        for src in sources:
            doc_key = str(src.get('document_id') or src.get('title') or '')
            page = int(src.get('page') or 1)
            key = (doc_key, page)
            if key not in seen_pages:
                seen_pages.add(key)
                deduped.append(src)
        return deduped, 'answered'

    doc_threshold = max(0.65, settings().min_relevance)
    best_by_source: dict[str, tuple[int, dict]] = {}
    for pos, src in enumerate(sources):
        score = float(src.get('score') or 0.0)
        threshold = 0.35 if src.get('source_type') == 'web' else doc_threshold
        if score < threshold:
            continue
        source_key = str(src.get('document_id') or src.get('url') or src.get('title') or f'__idx_{pos}')
        prev = best_by_source.get(source_key)
        if prev is None or score > float(prev[1].get('score') or 0.0):
            best_by_source[source_key] = (pos, src)
    if best_by_source:
        top_per_source = [src for _, src in sorted(best_by_source.values(), key=lambda item: item[0])]
        return top_per_source, 'answered'
    return [], 'answered'


@trace("validate")
def validate(s):
    checked = check_output(s['answer'])
    final_sources, final_status = _finalize_sources(
        checked, s.get('sources', []), s.get('status', 'answered')
    )
    return {'answer': checked, 'sources': final_sources, 'status': final_status}


def make_graph():
    g = StateGraph(State)
    for name, fn in [('guard', guard), ('retrieve', retrieve), ('no_evidence', no_evidence), ('generate', generate), ('validate', validate)]:
        g.add_node(name, fn)
    g.add_edge(START, 'guard')
    g.add_edge('guard', 'retrieve')
    g.add_conditional_edges(
        'retrieve', route, {'generate': 'generate', 'no_evidence': 'no_evidence'})
    g.add_edge('generate', 'validate')
    g.add_edge('validate', END)
    g.add_edge('no_evidence', END)
    return g.compile()


graph = make_graph()


@trace("chat")
def chat(p, question, history=None, document_id=None):
    r = graph.invoke(
        {
            'principal': p,
            'question': question,
            'history': history or [],
            'document_id': str(document_id) if document_id else None,
        }
    )
    return {'answer': r['answer'], 'sources': r.get('sources', []), 'status': r.get('status', 'answered')}


@trace("chat_stream")
def stream_chat(p, question, history=None, document_id=None):
    """Stream RAG Q&A status stages, token deltas, and finalized result."""
    clean_question = check_input(question)
    yield {'type': 'status', 'stage': 'retrieving', 'label': 'Searching your documents...'}

    retrieved = retrieve({
        'principal': p,
        'question': clean_question,
        'history': history or [],
        'document_id': str(document_id) if document_id else None,
    })
    passages = retrieved.get('passages') or []
    sources = retrieved.get('sources') or []
    if not passages:
        yield {
            'type': 'result',
            'result': {
                'answer': 'I could not find supporting evidence in documents you are authorized to access.',
                'sources': [],
                'status': 'no_evidence',
                'agent': 'rag_qa',
            },
        }
        return

    evidence = '\n\n'.join(
        f'[{i+1}] {h["metadata"].get("title", "Document")}, page {h["metadata"].get("page", 1)}: {h["metadata"].get("text", "")}'
        for i, h in enumerate(passages)
    )
    yield {'type': 'status', 'stage': 'generating', 'label': 'Generating answer...'}

    chunks: list[str] = []
    blocked = False
    for delta in stream_answer(clean_question, evidence, history or []):
        chunks.append(delta)
        accumulated = ''.join(chunks)
        if contains_sensitive_output(accumulated):
            blocked = True
            break
        yield {'type': 'delta', 'text': delta}

    raw_answer = (
        OUTPUT_BLOCKED_MESSAGE
        if blocked
        else (''.join(chunks).strip() or 'I could not generate an answer. Please try again.')
    )
    checked = check_output(raw_answer)
    final_sources, final_status = _finalize_sources(checked, sources, 'answered')
    yield {
        'type': 'result',
        'result': {
            'answer': checked,
            'sources': final_sources,
            'status': final_status,
            'agent': 'rag_qa',
        },
    }
