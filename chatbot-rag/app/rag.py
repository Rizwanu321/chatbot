"""Read-only chat agent dispatcher: routes to RAG Q&A, Summary, Web, or Hybrid Search Agent."""
from app.agents.summary_agent import stream_summarize, summarize
from app.agents.web_search_agent import (
    hybrid_search_chat,
    stream_hybrid_search_chat,
    stream_web_search_chat,
    web_search_chat,
)
from app.graph import chat as rag_chat, stream_chat as rag_stream_chat


def chat(p, question, history=None, document_id=None, *, route=None):
    if route is not None and route.missing_requested_filename:
        return {
            'answer': (
                f"I could not find a ready document matching '{route.missing_requested_filename}' "
                'in your account.'
            ),
            'sources': [],
            'status': 'no_evidence',
            'agent': route.agent,
        }
    if route is not None and route.agent == 'summary_agent':
        return summarize(p, question, history=history, document_id=document_id)
    if route is not None and route.agent == 'web_search_agent':
        return web_search_chat(p, question, history=history)
    if route is not None and route.agent == 'hybrid_search_agent':
        return hybrid_search_chat(p, question, history=history, document_id=document_id)
    res = rag_chat(p, question, history=history, document_id=document_id)
    return {**res, 'agent': 'rag_qa'}


def stream_chat(p, question, history=None, document_id=None, *, route=None):
    """Stream status stages, deltas, and final result from the selected read-only agent."""
    if route is not None and route.missing_requested_filename:
        yield {
            'type': 'result',
            'result': {
                'answer': (
                    f"I could not find a ready document matching '{route.missing_requested_filename}' "
                    'in your account.'
                ),
                'sources': [],
                'status': 'no_evidence',
                'agent': route.agent,
            },
        }
        return
    if route is not None and route.agent == 'summary_agent':
        yield from stream_summarize(p, question, history=history, document_id=document_id)
        return
    if route is not None and route.agent == 'web_search_agent':
        yield from stream_web_search_chat(p, question, history=history)
        return
    if route is not None and route.agent == 'hybrid_search_agent':
        yield from stream_hybrid_search_chat(p, question, history=history, document_id=document_id)
        return
    yield from rag_stream_chat(p, question, history=history, document_id=document_id)
