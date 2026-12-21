from app.observability import trace
import logging
import time
from functools import lru_cache
from pinecone import Pinecone, ServerlessSpec
from app.config import settings


log = logging.getLogger(__name__)


@lru_cache(maxsize=1)
def index():
    """Return an initialized Pinecone index. Safe for repeated requests in one process."""
    s = settings()
    if not s.pinecone_api_key:
        raise RuntimeError("PINECONE_API_KEY is missing from .env")
    if not s.pinecone_index_name:
        raise RuntimeError("PINECONE_INDEX_NAME is missing from .env")
    pc = Pinecone(api_key=s.pinecone_api_key)
    name = s.pinecone_index_name
    # Describe rather than list: avoids listing every index and works for existing indexes.
    try:
        info = pc.describe_index(name)
    except Exception as exc:
        # Only create on an actual 404; never hide auth/network failures.
        if getattr(exc, 'status', None) != 404:
            raise
        log.info(
            'Creating Pinecone index %s (dimension=%d, metric=cosine)', name, s.embed_dim)
        try:
            pc.create_index(name=name, dimension=s.embed_dim, metric='cosine',
                            spec=ServerlessSpec(cloud=s.pinecone_cloud, region=s.pinecone_region))
        except Exception as create_exc:
            # Another process may have created the index concurrently.
            if getattr(create_exc, 'status', None) != 409:
                raise
        info = pc.describe_index(name)
    if int(info.dimension) != s.embed_dim:
        raise ValueError(f'Pinecone index {name} dimension={info.dimension}, expected {s.embed_dim}. '
                         'Use a different index name or matching EMBED_DIM.')
    if str(info.metric).lower() != 'cosine':
        raise ValueError(
            f'Pinecone index {name} must use cosine metric, got {info.metric}')
    deadline = time.monotonic() + s.pinecone_ready_timeout
    while not pc.describe_index(name).status['ready']:
        if time.monotonic() >= deadline:
            raise TimeoutError(
                f'Pinecone index {name} was not ready within {s.pinecone_ready_timeout}s')
        time.sleep(3)
    log.info('Pinecone index %s ready', name)
    return pc.Index(name)


def namespace(tenant):
    return 'tenant-' + tenant


@trace("upsert")
def upsert(tenant, records):
    return index().upsert(vectors=records, namespace=namespace(tenant))


@trace("search")
def search(tenant, vector, groups, owner, limit=5, document_id=None):
    if document_id:
        acl = {'$and': [{'owner_sub': {'$eq': owner}},
                        {'document_id': {'$eq': str(document_id)}}]}
    else:
        acl = {'owner_sub': {'$eq': owner}}
    result = index().query(vector=vector, top_k=limit, include_metadata=True,
                           namespace=namespace(tenant), filter=acl)
    return [{'id': m.id, 'score': m.score, 'metadata': m.metadata or {}}
            for m in result.matches]


def select_stratified_indices(chunk_count: int, max_chunks: int) -> list[int]:
    """Select sorted chunk indices evenly spanning start, middle, and end of a document."""
    if max_chunks <= 0:
        return []
    if chunk_count <= 0:
        return list(range(max_chunks))
    if chunk_count <= max_chunks:
        return list(range(chunk_count))
    if max_chunks == 1:
        return [0]
    seen: set[int] = set()
    indices: list[int] = []
    for i in range(max_chunks):
        idx = round(i * (chunk_count - 1) / (max_chunks - 1))
        if idx not in seen:
            seen.add(idx)
            indices.append(idx)
    return indices


@trace("fetch_document_chunks")
def fetch_document_chunks(
    tenant: str,
    owner: str,
    document_id: str,
    current_version: int = 1,
    chunk_count: int = 0,
    max_chunks: int | None = None,
) -> list[dict]:
    """Fetch sequential document chunks directly by deterministic ID with strict owner ACL check."""
    probe_count = chunk_count if chunk_count and chunk_count > 0 else (max_chunks or 40)
    target_indices = (
        select_stratified_indices(probe_count, max_chunks)
        if max_chunks
        else list(range(probe_count))
    )
    if not target_indices:
        return []

    target_ids = [f'{document_id}:{current_version}:{i}' for i in target_indices]
    idx = index()
    fetched: dict[str, object] = {}
    ns = namespace(tenant)
    for start in range(0, len(target_ids), 100):
        batch = target_ids[start:start + 100]
        resp = idx.fetch(ids=batch, namespace=ns)
        vectors = getattr(resp, 'vectors', None)
        if vectors is None and isinstance(resp, dict):
            vectors = resp.get('vectors', {})
        if isinstance(vectors, dict):
            fetched.update(vectors)

    ordered: list[dict] = []
    for chunk_idx, vid in zip(target_indices, target_ids):
        vec = fetched.get(vid)
        if vec is None:
            continue
        raw_meta = vec.get('metadata') if isinstance(vec, dict) else getattr(vec, 'metadata', None)
        meta = dict(raw_meta or {})
        if meta.get('owner_sub') != owner:
            continue
        if not str(meta.get('text') or '').strip():
            continue
        ordered.append({
            'id': vid,
            'chunk_index': chunk_idx,
            'score': None,
            'retrieval_mode': 'sequential',
            'metadata': meta,
        })
    return ordered


def delete_document(tenant, ids):
    ids = list(ids or [])
    for i in range(0, len(ids), 500):
        index().delete(ids=ids[i:i+500], namespace=namespace(tenant))
