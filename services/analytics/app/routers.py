"""HTTP routers."""

from __future__ import annotations

from datetime import date

from fastapi import APIRouter, Depends, HTTPException, Query

from . import analytics_repo
from .eligibility import check_eligibility
from .models import (
    EligibilityRequest,
    EligibilityResult,
    EndorsementDelta,
    EndorsementRequest,
    PremiumBreakdown,
    PremiumQuoteRequest,
)
from .premium import calculate_endorsement, calculate_premium
from .security import require_internal_token

internal = APIRouter(prefix="/v1", dependencies=[Depends(require_internal_token)])


@internal.post("/premium/quote", response_model=PremiumBreakdown)
def premium_quote(payload: PremiumQuoteRequest) -> PremiumBreakdown:
    try:
        return calculate_premium(payload)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@internal.post("/premium/endorsement", response_model=EndorsementDelta)
def premium_endorsement(payload: EndorsementRequest) -> EndorsementDelta:
    try:
        return calculate_endorsement(payload)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@internal.post("/eligibility/check", response_model=EligibilityResult)
def eligibility_check(payload: EligibilityRequest) -> EligibilityResult:
    try:
        return check_eligibility(payload)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


analysis = APIRouter(
    prefix="/v1/analytics",
    dependencies=[Depends(require_internal_token)],
)


def _window(date_from: date | None, date_to: date | None) -> tuple[date, date]:
    try:
        return analytics_repo.default_window(date_from, date_to)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error


@analysis.get("/summary")
def analytics_summary(
    date_from: date | None = Query(default=None, alias="dateFrom"),
    date_to: date | None = Query(default=None, alias="dateTo"),
) -> dict:
    start, end = _window(date_from, date_to)
    try:
        return analytics_repo.summary(start, end)
    except analytics_repo.AnalyticsUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@analysis.get("/breakdown")
def analytics_breakdown(
    dimension: str = Query(default="status"),
    date_from: date | None = Query(default=None, alias="dateFrom"),
    date_to: date | None = Query(default=None, alias="dateTo"),
) -> dict:
    start, end = _window(date_from, date_to)
    try:
        rows = analytics_repo.breakdown(start, end, dimension)
    except ValueError as error:
        raise HTTPException(status_code=422, detail=str(error)) from error
    except analytics_repo.AnalyticsUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
    return {
        "dimension": dimension,
        "dateFrom": start.isoformat(),
        "dateTo": end.isoformat(),
        "rows": rows,
    }


@analysis.get("/expiring-policies")
def analytics_expiring(days: int = Query(default=30, ge=1, le=365)) -> dict:
    try:
        return {"days": days, "rows": analytics_repo.expiring_policies(days)}
    except analytics_repo.AnalyticsUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error


@analysis.get("/fraud-signals")
def analytics_fraud(
    minimum_claims: int = Query(default=3, alias="minimumClaims", ge=2, le=50),
    date_from: date | None = Query(default=None, alias="dateFrom"),
    date_to: date | None = Query(default=None, alias="dateTo"),
) -> dict:
    start, end = _window(date_from, date_to)
    try:
        return {"rows": analytics_repo.fraud_signals(start, end, minimum_claims)}
    except analytics_repo.AnalyticsUnavailable as error:
        raise HTTPException(status_code=503, detail=str(error)) from error
