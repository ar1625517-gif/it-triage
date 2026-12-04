"""Application configuration for SENTINEL-X."""

from __future__ import annotations

import os
from pathlib import Path

from dotenv import load_dotenv

BASE_DIR = Path(__file__).resolve().parent.parent
ROOT_DIR = BASE_DIR.parent

load_dotenv(ROOT_DIR / ".env")
load_dotenv(BASE_DIR / ".env")


class Config:
    """Default configuration loaded from environment variables."""

    SECRET_KEY: str = os.getenv("SECRET_KEY", "sentinel-x-dev-secret-key")
    SQLALCHEMY_DATABASE_URI: str = os.getenv(
        "DATABASE_URL",
        f"sqlite:///{(BASE_DIR / 'sentinel_x.db').as_posix()}",
    )
    SQLALCHEMY_TRACK_MODIFICATIONS: bool = False
    SQLALCHEMY_ENGINE_OPTIONS: dict = {"pool_pre_ping": True}

    # LLM integration (optional - deterministic fallback engine activates when empty)
    LLM_API_KEY: str = os.getenv("LLM_API_KEY", "").strip()
    LLM_BASE_URL: str = os.getenv("LLM_BASE_URL", "https://api.openai.com/v1").rstrip("/")
    LLM_MODEL: str = os.getenv("LLM_MODEL", "gpt-4o-mini")

    # Autonomous pipeline policy
    AUTO_REMEDIATE_LOW_RISK: bool = (
        os.getenv("AUTO_REMEDIATE_LOW_RISK", "true").lower() == "true"
    )
    CORRELATION_WINDOW_SECONDS: int = int(os.getenv("CORRELATION_WINDOW_SECONDS", "300"))
    VERIFICATION_WAIT_SECONDS: float = float(os.getenv("VERIFICATION_WAIT_SECONDS", "0.2"))

    # Monitoring integrations
    PROMETHEUS_URL: str = os.getenv("PROMETHEUS_URL", "http://127.0.0.1:9090").rstrip("/")
    ALERTMANAGER_URL: str = os.getenv("ALERTMANAGER_URL", "http://127.0.0.1:9093").rstrip("/")
    CADVISOR_URL: str = os.getenv("CADVISOR_URL", "").rstrip("/")

    # Monitored service endpoints (override in Docker Compose)
    SIMULATOR_URL: str = os.getenv("SIMULATOR_URL", "http://127.0.0.1:5001").rstrip("/")
    API_GATEWAY_URL: str = os.getenv("API_GATEWAY_URL", "http://127.0.0.1:5101").rstrip("/")
    PAYMENT_API_URL: str = os.getenv("PAYMENT_API_URL", "http://127.0.0.1:5102").rstrip("/")
    AUTH_SERVICE_URL: str = os.getenv("AUTH_SERVICE_URL", "http://127.0.0.1:5103").rstrip("/")
    ORDER_SERVICE_URL: str = os.getenv("ORDER_SERVICE_URL", "http://127.0.0.1:5104").rstrip("/")
    REDIS_CACHE_URL: str = os.getenv("REDIS_CACHE_URL", "http://127.0.0.1:5105").rstrip("/")

    # Background telemetry tick interval (seconds)
    TELEMETRY_TICK_SECONDS: float = float(os.getenv("TELEMETRY_TICK_SECONDS", "5.0"))
    ENABLE_BACKGROUND_TICKER: bool = (
        os.getenv("ENABLE_BACKGROUND_TICKER", "true").lower() == "true"
    )
    ENABLE_LIVE_PROBES: bool = (
        os.getenv("ENABLE_LIVE_PROBES", "true").lower() == "true"
    )


class TestConfig(Config):
    """Isolated in-memory configuration for Pytest."""

    TESTING: bool = True
    SQLALCHEMY_DATABASE_URI: str = "sqlite:///:memory:"
    ENABLE_BACKGROUND_TICKER: bool = False
    ENABLE_LIVE_PROBES: bool = False
    VERIFICATION_WAIT_SECONDS: float = 0.0
    LLM_API_KEY: str = ""
