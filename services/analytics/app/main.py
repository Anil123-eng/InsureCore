"""FastAPI application entrypoint."""

from __future__ import annotations

from fastapi import FastAPI, Request
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse
from starlette.middleware.base import BaseHTTPMiddleware

from . import analytics_repo
from .config import settings
from .routers import analysis, internal
from .security import access_log

app = FastAPI(
    title="InsureCore Calculation & Analytics Service",
    version=settings.version,
    description=(
        "Internal, stateless premium and eligibility engine plus read-only claims "
        "analytics. Every endpoint except health requires the internal service token."
    ),
    docs_url="/docs" if not settings.is_production else None,
    redoc_url=None,
    openapi_url="/openapi.json",
)

app.add_middleware(BaseHTTPMiddleware, dispatch=access_log)


@app.exception_handler(RequestValidationError)
async def validation_error_handler(_request: Request, exc: RequestValidationError) -> JSONResponse:
    return JSONResponse(
        status_code=422,
        content={"detail": "Request validation failed", "errors": exc.errors()},
    )


@app.get("/healthz", tags=["health"])
def liveness() -> dict:
    return {"status": "ok", "service": settings.app_name, "version": settings.version}


@app.get("/readyz", tags=["health"])
def readiness() -> JSONResponse:
    database = analytics_repo.health()
    status_code = 200 if database["status"] == "ok" else 503
    return JSONResponse(
        status_code=status_code,
        content={
            "status": "ok" if status_code == 200 else "degraded",
            "service": settings.app_name,
            "database": database,
        },
    )


app.include_router(internal)
app.include_router(analysis)
