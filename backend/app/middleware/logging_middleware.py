"""
logging_middleware.py
---------------------
FastAPI middleware that logs every API request to the activity_logs table.
The row is written after the response is sent, so logging does not slow requests down.
"""

import json
import time
from starlette.background import BackgroundTask
from starlette.middleware.base import BaseHTTPMiddleware
from starlette.requests import Request

from app.database import SessionLocal
from app.models.log import ActivityLog


class ActivityLogMiddleware(BaseHTTPMiddleware):
    async def dispatch(self, request: Request, call_next):
        if not request.url.path.startswith("/api"):
            return await call_next(request)

        start    = time.time()
        response = await call_next(request)
        duration = round((time.time() - start) * 1000, 1)  # ms

        response.background = BackgroundTask(
            _write_log,
            user_id    = getattr(request.state, "user_id", None),   # set by get_current_user
            action     = _build_action(request.method, request.url.path),
            method     = request.method,
            path       = request.url.path,
            details    = json.dumps({"duration_ms": duration, "query": request.url.query or None}),
            ip_address = request.client.host if request.client else None,
            status     = response.status_code,
        )
        return response


def _write_log(**fields) -> None:
    with SessionLocal() as db:
        db.add(ActivityLog(**fields))
        db.commit()


def _build_action(method: str, path: str) -> str:
    """Convert method + path to a human-readable action label."""
    p = path.removeprefix("/api/").strip("/")

    mapping = {
        ("POST",   "detect"):        "detect",
        ("GET",    "sessions"):      "list_sessions",
        ("DELETE", "sessions"):      "delete_session",
        ("PATCH",  "sessions"):      "update_session",
        ("POST",   "sessions"):      "session_action",
        ("GET",    "admin"):         "admin_view",
        ("POST",   "admin"):         "admin_action",
        ("PATCH",  "admin"):         "admin_action",
        ("POST",   "auth/feedback"): "feedback",
    }

    for (m, prefix), label in mapping.items():
        if method == m and p.startswith(prefix):
            return label

    return f"{method.lower()}:{p.split('/')[0]}"
