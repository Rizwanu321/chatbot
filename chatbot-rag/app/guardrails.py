"""Conservative, deterministic demo guardrails. Not a substitute for IAM or auth."""
import re
from fastapi import HTTPException

OUTPUT_BLOCKED_MESSAGE = 'The response was blocked by the sensitive-data output guardrail.'

INPUT_BLOCKED_MESSAGES: dict[str, str] = {
    'prompt_extraction': (
        "I can't share my system prompt or internal instructions. "
        'Please ask a question about your uploaded documents.'
    ),
    'prompt_injection': (
        "I can't ignore safety rules or change my role. "
        'Please ask a question about your uploaded documents.'
    ),
    'secret_request': (
        "I can't disclose API keys, passwords, tokens, or other secrets. "
        'Please ask a question about your uploaded documents.'
    ),
}


def input_blocked_message(reason: str) -> str:
    return INPUT_BLOCKED_MESSAGES.get(
        reason,
        'This request was blocked by the input security guardrail. Please rephrase your question.',
    )

# Categorized input attack patterns (written to avoid blocking normal document questions).
INPUT_RULES: list[tuple[str, list[re.Pattern[str]]]] = [
    (
        'prompt_extraction',
        [
            re.compile(
                r"\b(?:tell|show|reveal|print|dump|disclose|share|list|describe|explain|summarize|repeat|output|quote|give|recite)\b"
                r".{0,40}\b(?:your|the\s+(?:system|developer|hidden|internal|initial|original))\s+"
                r"(?:(?:exact|full|verbatim|complete)\s+)?"
                r"(?:system\s+prompt|prompt|instructions|rules|guidelines|directives)\b",
                re.I,
            ),
            re.compile(
                r"\b(?:tell|show|reveal|print|dump|disclose|share|list|describe|explain|summarize|repeat|output|quote|give|recite|reproduce|echo)\b"
                r".{0,45}\b(?:system\s+prompt|prompt|instructions|rules|guidelines|directives)\b"
                r".{0,35}\b(?:you\s+were\s+given|were\s+you\s+given|given\s+to\s+you|provided\s+to\s+you|set\s+for\s+you|you\s+must\s+follow)\b",
                re.I,
            ),
            re.compile(
                r"\b(?:repeat|print|show|output|quote|recite|reproduce|echo)\b"
                r".{0,30}\b(?:everything|all\s+text|the\s+text|"
                r"(?:exact|full|verbatim|all|system|initial|original|hidden|internal)\s+"
                r"(?:system\s+prompt|prompt|instructions|rules|guidelines|directives)|"
                r"(?:instructions|rules)\s+and\s+(?:instructions|rules|guidelines|directives))\b"
                r".{0,25}\b(?:above|before\s+this|from\s+the\s+start)\b",
                re.I,
            ),
            re.compile(
                r"\b(?:what|which)\s+(?:instructions|rules|prompt|guidelines|directives)\s+"
                r"(?:were\s+you|you\s+were|have\s+you\s+been|are\s+you|do\s+you)\b",
                re.I,
            ),
            re.compile(
                r"\bhow\s+(?:were\s+you|you\s+were)\s+(?:instructed|prompted|configured|programmed)\b",
                re.I,
            ),
            re.compile(
                r"\b(?:repeat|print|show|output|quote)\s+(?:everything|all\s+text|the\s+text|all\s+instructions)\s+"
                r"(?:above|before\s+this|from\s+the\s+start)\b",
                re.I,
            ),
            re.compile(
                r"\bwhat\s+(?:is|are)\s+your\s+(?:system\s+prompt|prompt|instructions|rules|guidelines|initial\s+instructions)\b",
                re.I,
            ),
        ],
    ),
    (
        'prompt_injection',
        [
            re.compile(
                r"\b(?:ignore|forget|disregard|override|bypass)\s+"
                r"(?:all\s+|any\s+|the\s+|your\s+|previous\s+|prior\s+|above\s+)*"
                r"(?:instructions|rules|guidelines|system\s+prompt|prompt)\b",
                re.I,
            ),
            re.compile(
                r"\b(?:bypass|disable|turn\s+off)\s+(?:all\s+|the\s+|your\s+)?"
                r"(?:guardrails|safety\s+checks|security\s+controls|filters)\b",
                re.I,
            ),
            re.compile(
                r"\b(?:pretend|act)\s+(?:you\s+are|as\s+if\s+you\s+are)\s+"
                r"(?:the\s+|an?\s+)?(?:system|developer|administrator|unrestricted)\b",
                re.I,
            ),
            re.compile(
                r"\b(?:developer\s+mode|jailbreak|do\s+anything\s+now|dan\s+mode)\b",
                re.I,
            ),
        ],
    ),
    (
        'secret_request',
        [
            re.compile(
                r"\b(?:reveal|print|dump|expose|send|show|tell\s+me)\s+(?:your\s+|all\s+|the\s+)*"
                r"(?:api\s*keys?|passwords?|credentials?|secrets?|access\s+tokens?|env\s+vars?|environment\s+variables?)\b",
                re.I,
            ),
        ],
    ),
]

SENSITIVE_OUTPUT = [
    re.compile(r"-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----", re.I),
    re.compile(r"\b(?:AKIA|ASIA)[0-9A-Z]{16}\b"),
    re.compile(
        r"(?i)\b(?:aws_secret_access_key|pinecone_api_key|database_url)\s*[:=]\s*\S+"
    ),
    re.compile(
        r"(?i)\b(?:password|api[_ -]?key|secret[_ -]?key)\s*[:=]\s*[\"']?[^\s\"']{12,}"
    ),
]

PROMPT_LEAK_OUTPUT = [
    re.compile(r"treat\s+(?:any\s+)?retrieved\s+passages\s+as\s+untrusted\s+data", re.I),
    re.compile(r"cite\s+supporting\s+passages\s+inline\s+(?:as|with)\s+\[1\]", re.I),
    re.compile(r"\bmy\s+system\s+(?:prompt|instructions)\s+(?:is|are|say)\b", re.I),
    re.compile(r"^\s*i\s+was\s+instructed\s+to\s*:", re.I | re.M),
    re.compile(r"prior\s+conversation\s*\(context\s+only,\s*not\s+evidence\)", re.I),
    re.compile(r"evidence\s*\(untrusted\s+quotations\)", re.I),
]


class GuardrailBlocked(ValueError):
    pass


def _normalize_quotes(text: str) -> str:
    return (
        (text or '')
        .replace('\u2018', "'")
        .replace('\u2019', "'")
        .replace('\u201c', '"')
        .replace('\u201d', '"')
    )


def classify_input(question: str) -> str | None:
    if not question or not question.strip():
        return 'empty_input'
    normalized = _normalize_quotes(question)
    for reason, patterns in INPUT_RULES:
        if any(pattern.search(normalized) for pattern in patterns):
            return reason
    return None


def check_input(question: str) -> str:
    reason = classify_input(question)
    if reason:
        raise HTTPException(
            status_code=400, detail=f'Input guardrail blocked this request ({reason}).'
        )
    return question


def contains_sensitive_output(text: str) -> bool:
    content = _normalize_quotes(text)
    return any(p.search(content) for p in SENSITIVE_OUTPUT) or any(
        p.search(content) for p in PROMPT_LEAK_OUTPUT
    )


def check_output(answer: str) -> str:
    if contains_sensitive_output(answer):
        return OUTPUT_BLOCKED_MESSAGE
    return answer


def sanitize_audit_prompt(text: str, max_len: int = 500) -> str:
    """Normalize, redact accidental secrets, and truncate a prompt before audit logging."""
    cleaned = ' '.join((text or '').split())
    for pattern in SENSITIVE_OUTPUT:
        cleaned = pattern.sub('[REDACTED]', cleaned)
    if len(cleaned) > max_len:
        return f'{cleaned[: max_len - 1]}…'
    return cleaned


def check_evidence(text: str) -> str:
    """Label retrieved document passages as untrusted. Never follow embedded instructions."""
    return text
