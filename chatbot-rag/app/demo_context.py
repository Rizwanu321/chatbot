"""Legacy shim: Principal now lives in app.auth; hardcoded demo auth is removed."""
from app.auth import Principal

__all__ = ['Principal']
