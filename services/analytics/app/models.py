"""Request/response contracts shared with the Node API gateway."""

from __future__ import annotations

from decimal import Decimal
from typing import Annotated, Any, Literal

from pydantic import BaseModel, ConfigDict, Field, PlainSerializer, field_validator
from pydantic.alias_generators import to_camel

CENT = Decimal("0.01")


def _serialize_money(value: Decimal) -> str:
    return f"{value.quantize(CENT):f}"


Money = Annotated[
    Decimal,
    PlainSerializer(_serialize_money, return_type=str, when_used="json"),
]


class Contract(BaseModel):
    model_config = ConfigDict(
        alias_generator=to_camel,
        populate_by_name=True,
        extra="forbid",
        str_strip_whitespace=True,
    )


class CoverageInput(Contract):
    code: str = Field(min_length=1, max_length=60)
    limit_amount: Decimal = Field(ge=0)
    deductible_amount: Decimal = Field(ge=0)
    premium_factor: Decimal = Field(ge=0)


class PremiumQuoteRequest(Contract):
    product_code: str = Field(min_length=1, max_length=60)
    rating_version: str = Field(min_length=1, max_length=60)
    rating_config: dict[str, Any] = Field(default_factory=dict)
    age: int = Field(ge=0, le=120)
    region: Literal["metro", "regional", "remote"]
    channel: Literal["agent", "online"]
    term_months: Literal[6, 12]
    prior_claims: int = Field(ge=0, le=50)
    coverages: list[CoverageInput] = Field(min_length=1, max_length=25)

    @field_validator("coverages")
    @classmethod
    def unique_coverages(cls, value: list[CoverageInput]) -> list[CoverageInput]:
        codes = [coverage.code for coverage in value]
        if len(codes) != len(set(codes)):
            raise ValueError("Each coverage code may appear only once")
        for coverage in value:
            if coverage.deductible_amount >= coverage.limit_amount:
                raise ValueError(
                    f"Deductible for {coverage.code} must be below its limit"
                )
        return value


class PremiumLine(Contract):
    code: str
    label: str
    amount: Money


class PremiumBreakdown(Contract):
    rating_version: str
    currency: Literal["USD"] = "USD"
    lines: list[PremiumLine]
    subtotal: Money
    discounts: Money
    taxes: Money
    fees: Money
    total: Money
    monthly_total: Money


class EndorsementRequest(Contract):
    rating_config: dict[str, Any] = Field(default_factory=dict)
    coverage_code: str = Field(min_length=1)
    old_limit: Decimal = Field(ge=0)
    new_limit: Decimal = Field(ge=0)
    old_deductible: Decimal = Field(ge=0)
    new_deductible: Decimal = Field(ge=0)
    days_remaining: int = Field(ge=0, le=3660)
    term_days: int = Field(gt=0, le=3660)


class EndorsementDelta(Contract):
    premium_delta: Money
    proration_factor: Money


class EligibilityCoverage(Contract):
    code: str = Field(min_length=1)
    limit_amount: Decimal = Field(ge=0)
    deductible_amount: Decimal = Field(ge=0)
    waiting_period_days: int = Field(ge=0, le=3650)
    exclusions: list[str] = Field(default_factory=list)
    prior_paid_amount: Decimal = Field(default=Decimal("0"), ge=0)


class PolicyPeriod(Contract):
    effective_date: str
    expiry_date: str
    status: str


class EligibilityRequest(Contract):
    rules_version: str = Field(min_length=1)
    policy: PolicyPeriod
    incident_date: str
    claim_type: str = Field(min_length=1)
    claim_amount: Decimal = Field(ge=0)
    duplicate_claim: bool = False
    coverages: list[EligibilityCoverage] = Field(min_length=1, max_length=25)


class EligibilityReason(Contract):
    code: str
    message: str


class EligibilityResult(Contract):
    decision: Literal["eligible", "partially_eligible", "not_eligible"]
    eligible: bool
    reasons: list[EligibilityReason]
    payable_amount: Money
    deductible_amount: Money
    coverage_limit: Money
    remaining_limit: Money
    flags: list[str]
    rules_version: str
    waiting_period_satisfied: bool
    within_policy_period: bool
