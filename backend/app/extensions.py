"""Flask extensions and real-time event emission helpers."""

from __future__ import annotations

import logging
from typing import Any

from flask_cors import CORS
from flask_migrate import Migrate
from flask_socketio import SocketIO
from flask_sqlalchemy import SQLAlchemy

db = SQLAlchemy()
migrate = Migrate()
cors = CORS()
socketio = SocketIO(cors_allowed_origins="*", async_mode="threading")

logger = logging.getLogger("sentinel_x")


def emit_realtime(event: str, payload: dict[str, Any]) -> None:
    """Safely emit a WebSocket event to connected dashboard clients."""
    try:
        socketio.emit(event, payload)
    except Exception as exc:  # pragma: no cover - defensive during shutdown/tests
        logger.debug("WebSocket emit skipped (%s): %s", event, exc)
