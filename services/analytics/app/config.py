"""Environment-driven configuration (no secrets ever defaulted in production)."""

from __future__ import annotations

import os
from dataclasses import dataclass


def _bool(name: str, fallback: bool = False) -> bool:
    raw = os.getenv(name)
    if raw is None or raw == "":
        return fallback
    return raw.lower() in {"1", "true", "yes", "on"}


@dataclass(frozen=True)
class Settings:
    app_name: str = "insurecore-analytics"
    version: str = "1.0.0"
    environment: str = os.getenv("ENVIRONMENT", os.getenv("NODE_ENV", "development"))
    internal_service_token: str = os.getenv(
        "INTERNAL_SERVICE_TOKEN", "dev-internal-service-token"
    )
    database_url: str = os.getenv(
        "DATABASE_URL",
        "postgres://insurecore:insurecore_dev_password@localhost:5433/insurecore",
    )
    db_statement_timeout_ms: int = int(
        os.getenv("ANALYTICS_DB_STATEMENT_TIMEOUT_MS", "5000")
    )
    analytics_enabled: bool = _bool("ANALYTICS_ENABLED", True)

    @property
    def is_production(self) -> bool:
        return self.environment == "production"


settings = Settings()

if settings.is_production and (
    settings.internal_service_token.startswith("dev-")
    or len(settings.internal_service_token) < 32
):
    raise RuntimeError("INTERNAL_SERVICE_TOKEN must be a strong secret in production")
