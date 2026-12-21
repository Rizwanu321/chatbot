import atexit
import json
import threading
from contextlib import contextmanager
from psycopg.rows import dict_row
from psycopg_pool import ConnectionPool
from app.config import settings

_pool: ConnectionPool | None = None
_pool_lock = threading.Lock()


def _get_pool() -> ConnectionPool:
    global _pool
    if _pool is not None:
        return _pool
    url = settings().database_url
    if not url:
        raise RuntimeError("DATABASE_URL is missing from .env")
    with _pool_lock:
        if _pool is None:
            pool = ConnectionPool(
                conninfo=url,
                min_size=0,
                max_size=8,
                timeout=15.0,
                reconnect_timeout=15.0,
                max_idle=60.0,
                max_lifetime=600.0,
                check=ConnectionPool.check_connection,
                kwargs={
                    'row_factory': dict_row,
                    'connect_timeout': 15,
                    'keepalives': 1,
                    'keepalives_idle': 30,
                    'keepalives_interval': 10,
                    'keepalives_count': 3,
                },
                open=True,
            )
            atexit.register(pool.close)
            _pool = pool
    return _pool


@contextmanager
def connection():
    with _get_pool().connection() as conn:
        try:
            yield conn
        except BaseException:
            conn.rollback()
            raise
        else:
            conn.commit()


def audit(conn, actor, tenant, action, detail):
    conn.execute('INSERT INTO audit_events (actor,tenant_id,action,detail) VALUES (%s,%s,%s,%s)',
                 (actor, tenant, action, json.dumps(detail)))
