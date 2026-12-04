"""Internal-service authentication and request logging."""

from __future__ import annotations

import hmac
import logging
import time

from fastapi import Header, HTTPException, Request, status

from .config import settings

logger = logging.getLogger("insurecore.analytics")
logging.basicConfig(
    level=logging.INFO,
    format='{"level":"%(levelname)s","logger":"%(name)s","msg":"%(message)s"}',
)


async def require_internal_token(
    x_internal_token: str | None = Header(default=None, alias="x-internal-token"),
    authorization: str | None = Header(default=None),
) -> None:
    provided = x_internal_token
    if provided is None and authorization and authorization.startswith("Bearer "):
        provided = authorization.removeprefix("Bearer ").strip()
    if provided is None or not hmac.compare_digest(provided, settings.internal_service_token):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="A valid internal service token is required",
        )


async def access_log(request: Request, call_next):  # type: ignore[no-untyped-def]
    started = time.perf_counter()
    response = await call_next(request)
    duration_ms = round((time.perf_counter() - started) * 1000, 2)
    response.headers["x-response-time-ms"] = str(duration_ms)
    logger.info(
        "%s %s -> %s in %sms request_id=%s",
        request.method,
        request.url.path,
        response.status_code,
        duration_ms,
        request.headers.get("x-request-id", "-"),
    )
    return response
