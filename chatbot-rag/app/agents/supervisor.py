"""Hybrid Supervisor Router: deterministic policy gate + LLM structured intent routing."""
from dataclasses import dataclass
import json
import logging
import re
from typing import Literal
import uuid

from app import aws as app_aws
from app.agents.resolver import (
    extract_mentioned_filename,
    list_ready_documents,
    resolve_document_for_user,
)
from app.approvals import classify_approval_action
from app.config import settings
from app.memory import last_grounded_turn

log = logging.getLogger(__name__)

AgentName = Literal[
    'rag_qa',
    'summary_agent',
    'web_search_agent',
    'hybrid_search_agent',
    'email_agent',
    'export_agent',
    'delete_agent',
    'policy_agent',
]

AGENT_TO_TRIGGER: dict[str, str] = {
    'email_agent': 'external_send',
    'export_agent': 'export_action',
    'delete_agent': 'delete_action',
    'policy_agent': 'policy_change',
}

TRIGGER_TO_AGENT: dict[str, AgentName] = {
    'external_send': 'email_agent',
    'export_action': 'export_agent',
    'delete_action': 'delete_agent',
    'policy_change': 'policy_agent',
}

_EMAIL_RE = re.compile(r'\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b')
_EMAIL_OR_SHARE_CUE_RE = re.compile(
    r'\b(?:send|email|e-mail|mail|forward|share|dispatch|transmit)\b',
    re.I,
)
_QUESTION_RE = re.compile(
    r'^\s*(?:what|which|who|where|when|why|how|does|do|is|are|explain|summarize|summarise|describe)\b',
    re.I,
)
_SUMMARY_INTENT_RE = re.compile(
    r'\b(?:summarize|summarise|summary\s+of|executive\s+summary|key\s+takeaways|'
    r'main\s+takeaways|tl;?dr|brief\s+overview|full\s+overview|overview\s+of|'
    r'give\s+(?:me\s+)?an?\s+(?:summary|overview)|what\s+is\s+this\s+(?:document|pdf|file)\s+about)\b',
    re.I,
)
_PRIOR_ANSWER_REF_RE = re.compile(
    r'\b(?:(?:the\s+)?(?:above|previous|prior|last|earlier)\s+'
    r'(?:message|msg|answer|response|reply|output|result|list|table|summary|details|info|information|content|text)'
    r'|(?:this|that)\s+(?:message|msg|answer|response|reply|list|table|result))\b',
    re.I,
)
_BARE_PRONOUN_REF_RE = re.compile(
    r'^(?:the\s+)?(?:it|that|this|above|previous|prior|last|same)(?:\s+one)?$',
    re.I,
)
_PURE_PRIOR_MESSAGE_QUERY_RE = re.compile(
    r'^(?:the\s+)?(?:(?:above|previous|prior|last|earlier|this|that)\s+'
    r'(?:message|msg|answer|response|reply|output|result|list|table|summary|details|content|text)'
    r'|it|that|this|above|previous|same)$',
    re.I,
)
_DEICTIC_SUBJECT_RE = re.compile(
    r'\b(?:above|previous|prior|last|this|that)\s+(?:message|msg|answer|response|reply|output|result)\b',
    re.I,
)


@dataclass(frozen=True)
class RouteDecision:
    agent: AgentName
    requires_approval: bool
    trigger_reason: str | None = None
    recipient_email: str | None = None
    document_id: str | None = None
    document_title: str | None = None
    missing_requested_filename: str | None = None
    content_query: str | None = None
    subject_hint: str | None = None
    use_prior_answer: bool = False
    missing_prior_answer: bool = False
    routed_by: Literal['fast_path', 'deterministic_policy', 'llm_supervisor'] = 'fast_path'


def strip_email_command(
    question: str,
    recipient_email: str | None = None,
    doc_title: str | None = None,
) -> str:
    """Convert an email command into a clean content instruction for retrieval/drafting."""
    text = (question or '').strip()
    if recipient_email:
        text = re.sub(rf'\bto\s+{re.escape(recipient_email)}\b', '', text, flags=re.I)
        text = text.replace(recipient_email, '')
    text = re.sub(
        r'^\s*(?:please\s+)?(?:send|email|e-mail|mail|forward|share|dispatch|transmit)\s+(?:an?\s+)?',
        '',
        text,
        flags=re.I,
    )
    text = re.sub(r'\s*(?:(?:via|by|on|in|through|over)\s+)?(?:e-?mail|mail)\s*$', '', text, flags=re.I)
    text = ' '.join(text.split()).strip(' .,:;')
    if text:
        return text
    if doc_title:
        return f'Summarize {doc_title}'
    return 'Summarize the relevant uploaded document'


def is_referential_email_command(question: str, recipient_email: str | None = None) -> bool:
    """Return True if an email command refers to the previous assistant response."""
    if _PRIOR_ANSWER_REF_RE.search(question or ''):
        return True
    stripped = strip_email_command(question, recipient_email=recipient_email)
    return bool(_BARE_PRONOUN_REF_RE.fullmatch(stripped))


def _format_history_for_supervisor(history: list[dict] | None) -> str:
    if not history:
        return '(none)'
    lines: list[str] = []
    for row in history[-4:]:
        role = str(row.get('role') or 'user').upper()
        content = (row.get('content') or '').strip()[:500]
        src_suffix = ''
        if row.get('role') == 'assistant':
            titles: list[str] = []
            for src in (row.get('sources') or []):
                title = str(src.get('title') or '').strip()
                if title and title not in titles:
                    titles.append(title)
            if titles:
                src_suffix = f" [Sources: {', '.join(titles)}]"
        lines.append(f'{role}: {content}{src_suffix}')
    return '\n'.join(lines) or '(none)'


def _resolve_doc_from_prior_sources(prior_turn: dict | None, ready_docs: list[dict]) -> dict | None:
    if not prior_turn or not ready_docs:
        return None
    by_id = {d['id']: d for d in ready_docs}
    by_title = {d['title'].strip().lower(): d for d in ready_docs}
    matched: list[dict] = []
    seen_ids: set[str] = set()
    for src in (prior_turn.get('sources') or []):
        doc = None
        raw_id = str(src.get('document_id') or '').strip()
        raw_title = str(src.get('title') or '').strip().lower()
        if raw_id and raw_id in by_id:
            doc = by_id[raw_id]
        elif raw_title and raw_title in by_title:
            doc = by_title[raw_title]
        if doc and doc['id'] not in seen_ids:
            seen_ids.add(doc['id'])
            matched.append(doc)
    return matched[0] if matched else None


def _parse_json_object(raw: str) -> dict | None:
    cleaned = (raw or '').strip()
    if not cleaned:
        return None
    if cleaned.startswith('```'):
        cleaned = re.sub(r'^```(?:json)?\s*', '', cleaned, flags=re.I)
        cleaned = re.sub(r'\s*```$', '', cleaned)
    try:
        parsed = json.loads(cleaned)
        return parsed if isinstance(parsed, dict) else None
    except json.JSONDecodeError:
        match = re.search(r'\{[\s\S]*\}', cleaned)
        if not match:
            return None
        try:
            parsed = json.loads(match.group(0))
            return parsed if isinstance(parsed, dict) else None
        except json.JSONDecodeError:
            return None


def _llm_supervisor_classify(
    question: str,
    ready_titles: list[str],
    history: list[dict] | None = None,
) -> dict | None:
    """Ask the LLM Supervisor to choose the best agent and extract structured parameters."""
    if not settings().groq_api_key.strip():
        return None

    titles_block = '\n'.join(f'- {t}' for t in ready_titles[:25]) or '(none)'
    history_block = _format_history_for_supervisor(history)
    system = (
        'You are a strict enterprise supervisor router. Choose the single best agent for the user request '
        'and return ONLY a JSON object with keys: '
        '"agent", "recipient_email", "document_title", "content_query", "subject_hint", "use_prior_answer".\n'
        'Allowed agents:\n'
        '- "rag_qa": answering specific questions or explaining policies/details inside chat.\n'
        '- "summary_agent": summarizing an entire document, multiple uploaded documents, or giving key takeaways/overviews inside chat.\n'
        '- "email_agent": when the user asks to send, email, mail, forward, or share content/summaries to a recipient.\n'
        '- "export_agent": when the user asks to export, dump, or bulk-download records/data.\n'
        '- "delete_agent": when the user asks to delete, purge, or remove documents/records.\n'
        '- "policy_agent": when the user asks to update, edit, or modify company policies or rules.\n'
        'Rules:\n'
        '1. Informational questions ABOUT sending emails or policies (e.g. "What does the PDF say about sending emails?") MUST use "rag_qa".\n'
        '2. Set "document_title" to the exact matching title from AVAILABLE DOCUMENTS if referenced (directly or via PRIOR CONVERSATION), else null.\n'
        '3. Set "use_prior_answer": true ONLY for "email_agent" when the user is asking to email, forward, or share the previous assistant response/list/answer from PRIOR CONVERSATION (including sending all of it or a subset of it).\n'
        '4. Set "use_prior_answer": false when the user wants fresh retrieval from a document/topic not already answered in the prior assistant turn; if they refer to a document from PRIOR CONVERSATION (e.g. "that PDF", "it"), set "document_title" to its exact title and rewrite "content_query" as a self-contained query.\n'
        '5. For "email_agent", set "subject_hint" to a concise, specific subject describing the actual topic (never "Summary of above message").\n'
        '6. Output valid JSON only, with no markdown or extra commentary.'
    )
    user_msg = (
        f'AVAILABLE DOCUMENTS:\n{titles_block}\n\n'
        f'PRIOR CONVERSATION:\n{history_block}\n\n'
        f'USER REQUEST:\n{question}'
    )
    s = settings()
    kwargs = {}
    if 'gpt-oss' in s.groq_chat_model:
        kwargs['extra_body'] = {'reasoning_effort': s.groq_reasoning_effort}

    try:
        resp = app_aws._llm().chat.completions.create(
            model=s.groq_chat_model,
            temperature=0.0,
            max_completion_tokens=600,
            messages=[
                {'role': 'system', 'content': system},
                {'role': 'user', 'content': user_msg},
            ],
            **kwargs,
        )
        content = (resp.choices[0].message.content or '').strip()
        return _parse_json_object(content)
    except Exception as exc:
        log.warning('Supervisor LLM routing failed; falling back to deterministic routing: %s', exc)
        return None


def route_request(
    principal,
    question: str,
    explicit_document_id: uuid.UUID | str | None = None,
    hitl_enabled: bool = True,
    history: list[dict] | None = None,
    search_mode: Literal['docs', 'web', 'hybrid'] = 'docs',
) -> RouteDecision:
    """Route a chat request using deterministic policy gates + LLM Supervisor."""
    ready_docs = list_ready_documents(principal.tenant, principal.subject)
    det_trigger = classify_approval_action(question)
    literal_emails = _EMAIL_RE.findall(question or '')
    literal_by_lower = {e.lower(): e for e in literal_emails}
    detected_email = literal_emails[0] if literal_emails else None
    has_email = detected_email is not None
    has_email_cue = bool(_EMAIL_OR_SHARE_CUE_RE.search(question or ''))
    mentioned_file = extract_mentioned_filename(question)

    # Fast-path 1: non-email deterministic HITL actions (delete / export / policy_change).
    if det_trigger in ('delete_action', 'export_action', 'policy_change') and not has_email:
        agent = TRIGGER_TO_AGENT[det_trigger]
        doc = resolve_document_for_user(
            principal.tenant,
            principal.subject,
            question,
            explicit_document_id=explicit_document_id,
            ready_docs=ready_docs,
        )
        return RouteDecision(
            agent=agent,
            requires_approval=hitl_enabled,
            trigger_reason=det_trigger,
            document_id=doc['id'] if doc else None,
            document_title=doc['title'] if doc else None,
            missing_requested_filename=(
                mentioned_file if mentioned_file and not doc and not explicit_document_id else None
            ),
            routed_by='deterministic_policy',
        )

    # Fast-path 2: plain Q&A, Summary, Web, or Hybrid search with no email/share cue or HITL trigger.
    if det_trigger is None and not has_email and not has_email_cue:
        if search_mode == 'web':
            return RouteDecision(
                agent='web_search_agent',
                requires_approval=False,
                routed_by='fast_path',
            )
        doc = resolve_document_for_user(
            principal.tenant,
            principal.subject,
            question,
            explicit_document_id=explicit_document_id,
            ready_docs=ready_docs,
        )
        if search_mode == 'hybrid':
            return RouteDecision(
                agent='hybrid_search_agent',
                requires_approval=False,
                document_id=doc['id'] if doc else None,
                document_title=doc['title'] if doc else None,
                routed_by='fast_path',
            )
        is_summary = bool(_SUMMARY_INTENT_RE.search(question or ''))
        return RouteDecision(
            agent='summary_agent' if is_summary else 'rag_qa',
            requires_approval=False,
            document_id=doc['id'] if doc else None,
            document_title=doc['title'] if doc else None,
            missing_requested_filename=(
                mentioned_file if mentioned_file and not doc and not explicit_document_id else None
            ),
            routed_by='fast_path',
        )

    # Hybrid LLM Supervisor path for email/share cues or ambiguous action requests.
    llm_data = _llm_supervisor_classify(question, [d['title'] for d in ready_docs], history=history)
    valid_agents = {'rag_qa', 'summary_agent', 'email_agent', 'export_agent', 'delete_agent', 'policy_agent'}
    llm_agent = llm_data.get('agent') if llm_data else None
    routed_by: Literal['fast_path', 'deterministic_policy', 'llm_supervisor'] = 'deterministic_policy'

    if isinstance(llm_agent, str) and llm_agent in valid_agents:
        agent: AgentName = llm_agent  # type: ignore[assignment]
        routed_by = 'llm_supervisor'
        # Safety net: explicit send command with recipient email cannot bypass email_agent.
        if (
            agent == 'rag_qa'
            and det_trigger == 'external_send'
            and has_email
            and not _QUESTION_RE.search(question or '')
        ):
            agent = 'email_agent'
            routed_by = 'deterministic_policy'
    else:
        if det_trigger == 'external_send' or (has_email and has_email_cue):
            agent = 'email_agent'
        elif det_trigger in TRIGGER_TO_AGENT:
            agent = TRIGGER_TO_AGENT[det_trigger]
        else:
            agent = 'rag_qa'

    # Only accept a recipient that appears literally in the user's message (never an LLM-hallucinated address).
    recipient_email = None
    if isinstance(llm_data, dict) and isinstance(llm_data.get('recipient_email'), str):
        candidate = llm_data['recipient_email'].strip()
        if candidate and candidate.lower() != 'null' and candidate.lower() in literal_by_lower:
            recipient_email = literal_by_lower[candidate.lower()]
    if not recipient_email:
        recipient_email = detected_email

    prior_turn = last_grounded_turn(history)
    explicit_doc_in_question = resolve_document_for_user(
        principal.tenant,
        principal.subject,
        question,
        explicit_document_id=explicit_document_id,
        hinted_title=None,
        ready_docs=ready_docs,
    )
    referential_cmd = is_referential_email_command(question, recipient_email)
    llm_use_prior = bool(llm_data.get('use_prior_answer')) if isinstance(llm_data, dict) else False

    use_prior_answer = False
    missing_prior_answer = False
    doc = None

    if agent == 'email_agent' and (referential_cmd or llm_use_prior) and explicit_doc_in_question is None and not mentioned_file:
        if prior_turn is not None:
            use_prior_answer = True
            doc = _resolve_doc_from_prior_sources(prior_turn, ready_docs)
        elif referential_cmd:
            missing_prior_answer = True

    if doc is None:
        hinted_title = None if use_prior_answer else (llm_data.get('document_title') if isinstance(llm_data, dict) else None)
        doc = resolve_document_for_user(
            principal.tenant,
            principal.subject,
            question,
            explicit_document_id=explicit_document_id,
            hinted_title=hinted_title if isinstance(hinted_title, str) else None,
            ready_docs=ready_docs,
        )

    trigger_reason = AGENT_TO_TRIGGER.get(agent)
    if agent == 'email_agent':
        requires_approval = bool(hitl_enabled or settings().email_require_approval)
    else:
        requires_approval = bool(trigger_reason) and hitl_enabled

    doc_title = doc['title'] if doc else None
    content_query = None
    subject_hint = None
    if agent == 'email_agent':
        raw_cq = llm_data.get('content_query') if isinstance(llm_data, dict) else None
        stripped_cq = strip_email_command(question, recipient_email, doc_title)
        if use_prior_answer and prior_turn:
            candidate_cq = raw_cq.strip() if isinstance(raw_cq, str) and raw_cq.strip() else stripped_cq
            if _PURE_PRIOR_MESSAGE_QUERY_RE.fullmatch(stripped_cq) or _DEICTIC_SUBJECT_RE.search(candidate_cq):
                content_query = prior_turn.get('user_question') or candidate_cq
            else:
                content_query = candidate_cq
        else:
            content_query = (
                raw_cq.strip()
                if isinstance(raw_cq, str) and raw_cq.strip()
                else stripped_cq
            )

        raw_subj = llm_data.get('subject_hint') if isinstance(llm_data, dict) else None
        clean_subj = raw_subj.strip() if isinstance(raw_subj, str) else ''
        if clean_subj and not (use_prior_answer and _DEICTIC_SUBJECT_RE.search(clean_subj)):
            subject_hint = clean_subj
        elif use_prior_answer and prior_turn and prior_turn.get('user_question'):
            topic_snippet = ' '.join(prior_turn['user_question'].split())[:70]
            subject_hint = f'Information from {doc_title}' if (doc_title and not topic_snippet) else (topic_snippet or (f'Information from {doc_title}' if doc_title else 'Shared Response from Riz AI'))
        elif doc_title:
            subject_hint = f'Information from {doc_title}' if use_prior_answer else f'Summary of {doc_title}'
        else:
            subject_hint = 'Shared Response from Riz AI' if use_prior_answer else 'Document Summary from Riz AI'

    # Honor active web/hybrid search mode for informational queries classified by the supervisor.
    if agent in ('rag_qa', 'summary_agent') and search_mode in ('web', 'hybrid'):
        agent = 'web_search_agent' if search_mode == 'web' else 'hybrid_search_agent'

    missing_requested = (
        None
        if search_mode in ('web', 'hybrid') and agent in ('web_search_agent', 'hybrid_search_agent')
        else (mentioned_file if mentioned_file and not doc and not explicit_document_id else None)
    )

    return RouteDecision(
        agent=agent,
        requires_approval=requires_approval,
        trigger_reason=trigger_reason,
        recipient_email=recipient_email,
        document_id=doc['id'] if doc else None,
        document_title=doc_title,
        missing_requested_filename=missing_requested,
        content_query=content_query,
        subject_hint=subject_hint,
        use_prior_answer=use_prior_answer,
        missing_prior_answer=missing_prior_answer,
        routed_by=routed_by,
    )
