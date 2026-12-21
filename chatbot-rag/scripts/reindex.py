"""Re-embed all documents into the currently configured Pinecone index.

Use this after changing EMBED_PROVIDER, the embedding model, or the index name.

Usage (from chatbot-rag/):
    python scripts/reindex.py [--dry-run]

Environment variables override .env, for example:
    EMBED_PROVIDER=pinecone PINECONE_EMBED_MODEL=multilingual-e5-large EMBED_DIM=1024 PINECONE_INDEX_NAME=chatbot-rag-e5 python scripts/reindex.py
"""
import argparse
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from app.aws import embed_label
from app.config import settings
from app.db import connection
from worker.ingest import process_s3_key


def main() -> int:
    parser = argparse.ArgumentParser(description='Re-embed existing documents into Pinecone.')
    parser.add_argument('--dry-run', action='store_true', help='List documents without re-indexing.')
    args = parser.parse_args()

    s = settings()
    print(f'Target: {embed_label()} -> index {s.pinecone_index_name}')

    with connection() as conn:
        rows = conn.execute(
            """
            SELECT id, title, s3_key, status
            FROM documents
            WHERE status IN ('ready', 'failed')
            ORDER BY created_at
            """
        ).fetchall()

    print(f'Found {len(rows)} document(s) to re-index.')
    if args.dry_run:
        for row in rows:
            print(f"  [dry-run] {row['id']}  status={row['status']}  title={row['title']!r}  key={row['s3_key']}")
        return 0

    ok = 0
    failed = 0
    for row in rows:
        doc_id = row['id']
        s3_key = row['s3_key']
        with connection() as conn:
            conn.execute("UPDATE documents SET status='pending' WHERE id=%s", (doc_id,))

        error = None
        try:
            process_s3_key(s3_key)
        except Exception as exc:
            error = exc

        with connection() as conn:
            updated = conn.execute(
                'SELECT status, chunk_count FROM documents WHERE id=%s', (doc_id,)
            ).fetchone()

        status = updated['status'] if updated else 'missing'
        chunk_count = updated['chunk_count'] if updated else 0
        if error is None and status == 'ready':
            ok += 1
            print(f"  [ok]     {doc_id}  status={status}  chunks={chunk_count}  title={row['title']!r}")
        else:
            failed += 1
            detail = f'  error={error}' if error is not None else ''
            print(f"  [failed] {doc_id}  status={status}  chunks={chunk_count}  title={row['title']!r}{detail}")

    print(f'Done. ok={ok} failed={failed}')
    return 1 if failed else 0


if __name__ == '__main__':
    raise SystemExit(main())
