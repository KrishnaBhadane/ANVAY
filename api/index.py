import os
import sys
from pathlib import Path
from urllib.parse import parse_qsl, urlencode

BACKEND_DIR = Path(__file__).resolve().parent.parent / "backend"
if str(BACKEND_DIR) not in sys.path:
    sys.path.insert(0, str(BACKEND_DIR))

os.environ.setdefault("VERCEL", "1")

from main import app as fastapi_app  # noqa: E402


async def app(scope, receive, send):
    """Ensure FastAPI receives the original /api/* path when Vercel rewrites to /api/index.py."""
    if scope.get("type") in ("http", "websocket"):
        raw_qs = scope.get("query_string", b"").decode("latin-1")
        params = parse_qsl(raw_qs, keep_blank_values=True)
        restored_path = None
        kept = []
        for k, v in params:
            if k == "__vpath" and restored_path is None:
                restored_path = v
            else:
                kept.append((k, v))
        if restored_path:
            new_scope = dict(scope)
            new_scope["path"] = restored_path if restored_path.startswith("/") else f"/{restored_path}"
            new_scope["raw_path"] = new_scope["path"].encode("latin-1")
            new_scope["query_string"] = urlencode(kept).encode("latin-1")
            scope = new_scope
    await fastapi_app(scope, receive, send)
