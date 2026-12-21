"""Intent-aware Human-in-the-Loop (HITL) approval classification."""
import re

APPROVAL_PENDING_MESSAGES: dict[str, str] = {
    'delete_action': (
        'This request mentions deleting or purging records and requires administrator approval before proceeding. '
        'Check the Approvals page for review status.'
    ),
    'export_action': (
        'This request asks to export or bulk-extract data and requires administrator approval before proceeding. '
        'Check the Approvals page for review status.'
    ),
    'external_send': (
        'This request asks to send or share information externally and requires administrator approval before proceeding. '
        'Check the Approvals page for review status.'
    ),
    'policy_change': (
        'This request asks to modify organizational policies or rules and requires administrator approval before proceeding. '
        'Check the Approvals page for review status.'
    ),
}

_INFORMATIONAL_RE = re.compile(
    r'^\s*(?:'
    r'(?:what|which|who|where|when|why|does\s+the|do\s+the|is\s+there|are\s+there|'
    r'how\s+(?:does|do|is|are|should|to)|explain|summarize|summarise|describe|'
    r'tell\s+me\s+(?:about|what|how))\b'
    r'|(?:can|could|would)\s+you\s+(?:tell\s+me|explain|summarize|summarise|describe|list)\b'
    r')',
    re.I,
)

APPROVAL_RULES: list[tuple[str, list[re.Pattern[str]]]] = [
    (
        'delete_action',
        [
            re.compile(
                r'\b(?:delete|remove|purge|wipe|erase|drop)\b.{0,50}'
                r'\b(?:documents?|files?|records?|pdfs?|data|database|conversations?|history|accounts?|entries|logs?|workspace)\b',
                re.I,
            ),
            re.compile(r'\b(?:please\s+delete|delete\s+(?:all|this|the))\b', re.I),
        ],
    ),
    (
        'export_action',
        [
            re.compile(
                r'\b(?:export|dump|extract|download)\b.{0,50}'
                r'\b(?:records?|data|documents?|files?|database|tables?|salaries|compensation|details|users?|contacts?|reports?|csv|json|spreadsheet|everything|all)\b',
                re.I,
            ),
        ],
    ),
    (
        'external_send',
        [
            re.compile(
                r'\b(?:send|email|forward|mail|dispatch|transmit)\b.{0,60}'
                r'(?:\bto\s+[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}\b'
                r'|\bto\s+(?:external|outside|vendor|client|partner|all\s+employees|everyone|management|hr|finance|legal|team)\b'
                r'|\bvia\s+email\b)',
                re.I,
            ),
            re.compile(r'\bsend\s+to\b', re.I),
        ],
    ),
    (
        'policy_change',
        [
            re.compile(
                r'\b(?:update|change|modify|overwrite|revise|alter|replace|edit)\s+'
                r'(?:the\s+|our\s+|company\s+|existing\s+|current\s+|leave\s+|hr\s+|security\s+|compliance\s+|remote\s+work\s+|data\s+){0,3}'
                r'(?:policy|policies|compliance\s+rules?|approval\s+rules?|access\s+rules?)\b',
                re.I,
            ),
        ],
    ),
]


def _normalize_quotes(text: str) -> str:
    return (
        (text or '')
        .replace('\u2018', "'")
        .replace('\u2019', "'")
        .replace('\u201c', '"')
        .replace('\u201d', '"')
    )


def classify_approval_action(question: str) -> str | None:
    """Return an HITL trigger reason if the prompt requests a sensitive action, else None."""
    normalized = _normalize_quotes(question).strip()
    if not normalized:
        return None
    if _INFORMATIONAL_RE.search(normalized):
        return None
    for reason, patterns in APPROVAL_RULES:
        if any(pattern.search(normalized) for pattern in patterns):
            return reason
    return None


def approval_pending_message(reason: str) -> str:
    return APPROVAL_PENDING_MESSAGES.get(
        reason,
        'This request requires administrator approval before proceeding. Check the Approvals page for review status.',
    )
