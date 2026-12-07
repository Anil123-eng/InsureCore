"""Stateless premium rating engine.

All arithmetic is Decimal; every monetary output is rounded half-up to cents.
The rating configuration is versioned and supplied by the Node API, so this
service can be scaled horizontally and replayed deterministically.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from .models import (
    EndorsementDelta,
    EndorsementRequest,
    PremiumBreakdown,
    PremiumLine,
    PremiumQuoteRequest,
)
from .money import allocate, d, money, q2

DEFAULT_AGE_BANDS: list[tuple[int, int, str]] = [
    (0, 25, "1.35"),
    (26, 35, "1.10"),
    (36, 50, "1.00"),
    (51, 65, "1.18"),
    (66, 120, "1.45"),
]
DEFAULT_REGION_FACTORS = {"metro": "1.20", "regional": "1.00", "remote": "0.85"}
DEFAULT_CHANNEL_FACTORS = {"agent": "1.00", "online": "0.92"}
DEFAULT_TERM_FACTORS = {6: "0.55", 12: "1.00"}
DEFAULT_CLAIM_FACTORS: list[tuple[int, str]] = [(0, "1.00"), (2, "1.15"), (999, "1.40")]
DEFAULT_LIMIT_UNIT = Decimal("100000")


def _config_decimal(config: dict[str, Any], key: str, default: str) -> Decimal:
    value = d(config.get(key, default))
    if value < 0:
        raise ValueError(f"ratingConfig.{key} cannot be negative")
    return value


def _age_factor(config: dict[str, Any], age: int) -> Decimal:
    bands = config.get("ageBands")
    if isinstance(bands, list) and bands:
        for band in bands:
            try:
                if int(band["min"]) <= age <= int(band["max"]):
                    return d(band["factor"], "1")
            except (KeyError, TypeError, ValueError) as error:
                raise ValueError("ratingConfig.ageBands is malformed") from error
        raise ValueError(f"No age band covers age {age}")
    for minimum, maximum, factor in DEFAULT_AGE_BANDS:
        if minimum <= age <= maximum:
            return Decimal(factor)
    return Decimal("1")


def _mapping_factor(
    config: dict[str, Any], key: str, choice: str, defaults: dict[str, str]
) -> Decimal:
    mapping = config.get(key)
    if isinstance(mapping, dict):
        if choice not in mapping:
            raise ValueError(f"ratingConfig.{key} has no factor for {choice!r}")
        return d(mapping[choice], "1")
    return d(defaults[choice], "1")


def _claims_factor(config: dict[str, Any], prior_claims: int) -> Decimal:
    bands = config.get("claimHistoryFactors")
    if isinstance(bands, list) and bands:
        ordered = sorted(bands, key=lambda item: int(item.get("maxClaims", 0)))
        for band in ordered:
            if prior_claims <= int(band.get("maxClaims", 0)):
                return d(band.get("factor"), "1")
        return d(ordered[-1].get("factor"), "1")
    for maximum, factor in DEFAULT_CLAIM_FACTORS:
        if prior_claims <= maximum:
            return Decimal(factor)
    return Decimal("1")


def _coverage_weights(request: PremiumQuoteRequest, limit_unit: Decimal) -> list[Decimal]:
    weights: list[Decimal] = []
    for coverage in request.coverages:
        limit = coverage.limit_amount
        limit_factor = limit / limit_unit if limit_unit > 0 else Decimal(1)
        if limit > 0:
            deductible_ratio = coverage.deductible_amount / limit
            deductible_factor = max(Decimal("0.65"), Decimal(1) - deductible_ratio / Decimal(2))
        else:
            deductible_factor = Decimal(1)
        weights.append(limit_factor * deductible_factor * coverage.premium_factor)
    return weights


def _term_factor(config: dict[str, Any], term_months: int) -> Decimal:
    mapping = config.get("termFactors")
    if isinstance(mapping, dict):
        raw = mapping.get(str(term_months))
        if raw is None:
            raise ValueError(f"ratingConfig.termFactors has no factor for {term_months}")
        return d(raw)
    return d(DEFAULT_TERM_FACTORS[term_months])


def calculate_premium(request: PremiumQuoteRequest) -> PremiumBreakdown:
    config = request.rating_config
    base_rate = _config_decimal(config, "baseRate", "120.00")
    tax_rate = _config_decimal(config, "taxRate", "0.08")
    fee = _config_decimal(config, "policyFee", "15.00")
    discount_rate = _config_decimal(config, "discountRate", "0.00")
    limit_unit = _config_decimal(config, "limitUnit", str(DEFAULT_LIMIT_UNIT))
    if limit_unit <= 0:
        raise ValueError("ratingConfig.limitUnit must be positive")

    risk_multiplier = (
        _age_factor(config, request.age)
        * _mapping_factor(config, "regionFactors", request.region, DEFAULT_REGION_FACTORS)
        * _mapping_factor(config, "channelFactors", request.channel, DEFAULT_CHANNEL_FACTORS)
        * _term_factor(config, request.term_months)
        * _claims_factor(config, request.prior_claims)
    )

    weights = [weight * risk_multiplier for weight in _coverage_weights(request, limit_unit)]
    raw_subtotal = base_rate * sum(weights)
    subtotal = q2(raw_subtotal)
    parts = allocate(subtotal, weights)
    lines = [
        PremiumLine(
            code=f"coverage:{coverage.code}",
            label=coverage.code.replace("_", " ").title(),
            amount=part,
        )
        for coverage, part in zip(request.coverages, parts, strict=True)
    ]

    discounts = q2(subtotal * discount_rate)
    taxable = max(Decimal("0"), subtotal - discounts)
    taxes = q2(taxable * tax_rate)
    total = q2(taxable + taxes + fee)
    monthly = q2(total / request.term_months)

    return PremiumBreakdown(
        rating_version=request.rating_version,
        lines=lines,
        subtotal=subtotal,
        discounts=discounts,
        taxes=taxes,
        fees=fee,
        total=total,
        monthly_total=monthly,
    )


def calculate_endorsement(request: EndorsementRequest) -> EndorsementDelta:
    config = request.rating_config
    limit_rate = _config_decimal(config, "endorsementLimitRate", "0.3500")
    deductible_rate = _config_decimal(config, "endorsementDeductibleRate", "0.1500")

    proration = Decimal(request.days_remaining) / Decimal(request.term_days)
    proration = min(Decimal("1"), max(Decimal("0"), proration))
    limit_delta = (request.new_limit - request.old_limit) / Decimal(1000)
    deductible_delta = (request.old_deductible - request.new_deductible) / Decimal(1000)
    delta = (limit_delta * limit_rate + deductible_delta * deductible_rate) * proration
    return EndorsementDelta(premium_delta=q2(delta), proration_factor=q2(proration))


__all__ = ["calculate_premium", "calculate_endorsement", "money"]
