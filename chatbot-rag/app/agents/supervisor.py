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

log = logging.getLogger(__name__)

AgentName = Literal['rag_qa', 'summary_agent', 'email_agent', 'export_agent', 'delete_agent', 'policy_agent']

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
    text = re.sub(r'\s*(?:via|by)\s+email\s*$', '', text, flags=re.I)
    text = ' '.join(text.split()).strip(' .,:;')
    if text:
        return text
    if doc_title:
        return f'Summarize {doc_title}'
    return 'Summarize the relevant uploaded document'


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


def _llm_supervisor_classify(question: str, ready_titles: list[str]) -> dict | None:
    """Ask the LLM Supervisor to choose the best agent and extract structured parameters."""
    if not settings().groq_api_key.strip():
        return None

    titles_block = '\n'.join(f'- {t}' for t in ready_titles[:25]) or '(none)'
    system = (
        'You are a strict enterprise supervisor router. Choose the single best agent for the user request '
        'and return ONLY a JSON object with keys: '
        '"agent", "recipient_email", "document_title", "content_query", "subject_hint".\n'
        'Allowed agents:\n'
        '- "rag_qa": answering specific questions or explaining policies/details inside chat.\n'
        '- "summary_agent": summarizing an entire document, multiple uploaded documents, or giving key takeaways/overviews inside chat.\n'
        '- "email_agent": when the user asks to send, email, mail, forward, or share content/summaries to a recipient.\n'
        '- "export_agent": when the user asks to export, dump, or bulk-download records/data.\n'
        '- "delete_agent": when the user asks to delete, purge, or remove documents/records.\n'
        '- "policy_agent": when the user asks to update, edit, or modify company policies or rules.\n'
        'Rules:\n'
        '1. Informational questions ABOUT sending emails or policies (e.g. "What does the PDF say about sending emails?") MUST use "rag_qa".\n'
        '2. Set "document_title" to the exact matching title from AVAILABLE DOCUMENTS if referenced, else null.\n'
        '3. For "email_agent", set "content_query" to what content should be extracted/summarized (without the send command), and "subject_hint" to a concise email subject.\n'
        '4. Output valid JSON only, with no markdown or extra commentary.'
    )
    user_msg = f'AVAILABLE DOCUMENTS:\n{titles_block}\n\nUSER REQUEST:\n{question}'
    s = settings()
    kwargs = {}
    if 'gpt-oss' in s.groq_chat_model:
        kwargs['extra_body'] = {'reasoning_effort': s.groq_reasoning_effort}

    try:
        resp = app_aws._llm().chat.completions.create(
            model=s.groq_chat_model,
            temperature=0.0,
            max_completion_tokens=300,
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

    # Fast-path 2: plain Q&A or Summary with no email address, email/share cue, or HITL trigger.
    if det_trigger is None and not has_email and not has_email_cue:
        doc = resolve_document_for_user(
            principal.tenant,
            principal.subject,
            question,
            explicit_document_id=explicit_document_id,
            ready_docs=ready_docs,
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
    llm_data = _llm_supervisor_classify(question, [d['title'] for d in ready_docs])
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

    hinted_title = llm_data.get('document_title') if isinstance(llm_data, dict) else None
    doc = resolve_document_for_user(
        principal.tenant,
        principal.subject,
        question,
        explicit_document_id=explicit_document_id,
        hinted_title=hinted_title if isinstance(hinted_title, str) else None,
        ready_docs=ready_docs,
    )

    # Only accept a recipient that appears literally in the user's message (never an LLM-hallucinated address).
    recipient_email = None
    if isinstance(llm_data, dict) and isinstance(llm_data.get('recipient_email'), str):
        candidate = llm_data['recipient_email'].strip()
        if candidate and candidate.lower() != 'null' and candidate.lower() in literal_by_lower:
            recipient_email = literal_by_lower[candidate.lower()]
    if not recipient_email:
        recipient_email = detected_email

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
        content_query = (
            raw_cq.strip()
            if isinstance(raw_cq, str) and raw_cq.strip()
            else strip_email_command(question, recipient_email, doc_title)
        )
        raw_subj = llm_data.get('subject_hint') if isinstance(llm_data, dict) else None
        subject_hint = (
            raw_subj.strip()
            if isinstance(raw_subj, str) and raw_subj.strip()
            else (f'Summary of {doc_title}' if doc_title else 'Document Summary from Riz AI')
        )

    return RouteDecision(
        agent=agent,
        requires_approval=requires_approval,
        trigger_reason=trigger_reason,
        recipient_email=recipient_email,
        document_id=doc['id'] if doc else None,
        document_title=doc_title,
        missing_requested_filename=(
            mentioned_file if mentioned_file and not doc and not explicit_document_id else None
        ),
        content_query=content_query,
        subject_hint=subject_hint,
        routed_by=routed_by,
    )
