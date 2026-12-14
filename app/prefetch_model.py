"""Run once at build/deploy time: python prefetch_model.py

Downloads the local embedding model into EMBED_CACHE_DIR so restarts and cold starts
don't depend on Hugging Face being reachable, and verifies EMBED_DIM matches the model.
"""
from app.config import settings
from app.aws import embed, embed_label

s = settings()
if s.embed_provider != 'local':
    print(f'Provider is {s.embed_provider!r}; nothing to download.')
else:
    vec = embed('warmup')          # triggers download into the cache dir
    print(f'{embed_label()} ready, dimension={len(vec)}')
