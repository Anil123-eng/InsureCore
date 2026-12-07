"""Eligibility rules: effective dates, coverage, waiting periods, exclusions and
remaining limits. The calculation is deterministic and side-effect free.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal

from .models import (
    EligibilityReason,
    EligibilityRequest,
    EligibilityResult,
)
from .money import allocate, q2

OPEN_STATUSES = {"submitted", "completeness_check", "under_review", "info_requested", "appealing"}


def _parse(value: str) -> date:
    try:
        return date.fromisoformat(value[:10])
    except ValueError as error:
        raise ValueError(f"Invalid date {value!r}; expected YYYY-MM-DD") from error


def check_eligibility(request: EligibilityRequest) -> EligibilityResult:
    reasons: list[EligibilityReason] = []
    flags: list[str] = []

    effective = _parse(request.policy.effective_date)
    expiry = _parse(request.policy.expiry_date)
    incident = _parse(request.incident_date)
    claim_amount = q2(request.claim_amount)

    within_period = effective <= incident <= expiry
    waiting_satisfied = True

    if request.duplicate_claim:
        reasons.append(
            EligibilityReason(
                code="DUPLICATE_CLAIM",
                message="A matching claim already exists for this policy and incident",
            )
        )
    if request.policy.status.lower() != "active":
        reasons.append(
            EligibilityReason(
                code="POLICY_NOT_ACTIVE",
                message=f"The policy is {request.policy.status} and cannot accept claims",
            )
        )
    if not within_period:
        reasons.append(
            EligibilityReason(
                code="OUTSIDE_POLICY_PERIOD",
                message=(
                    f"The incident date {incident.isoformat()} is outside the policy period "
                    f"{effective.isoformat()} to {expiry.isoformat()}"
                ),
            )
        )
        flags.append("OUTSIDE_POLICY_PERIOD")
    if claim_amount <= 0:
        reasons.append(
            EligibilityReason(code="INVALID_AMOUNT", message="The claimed amount must be positive")
        )

    hard_stop = bool(reasons)

    claim_type = request.claim_type.strip().lower()
    applicable: list[tuple[object, Decimal, Decimal]] = []
    coverage_limit = Decimal("0")
    remaining_limit = Decimal("0")

    for coverage in request.coverages:
        coverage_limit += coverage.limit_amount
        prior_paid = max(Decimal("0"), coverage.prior_paid_amount)
        remaining = max(Decimal("0"), coverage.limit_amount - prior_paid)
        remaining_limit += remaining
        available = remaining

        waiting_end = effective + timedelta(days=coverage.waiting_period_days)
        if incident < waiting_end:
            waiting_satisfied = False
            flags.append("WAITING_PERIOD_NOT_SATISFIED")
            reasons.append(
                EligibilityReason(
                    code="WAITING_PERIOD",
                    message=(
                        f"Coverage {coverage.code} has a {coverage.waiting_period_days}-day "
                        f"waiting period ending {waiting_end.isoformat()}"
                    ),
                )
            )
            available = Decimal("0")

        exclusions = {item.strip().lower() for item in coverage.exclusions}
        if "all" in exclusions or "any" in exclusions or claim_type in exclusions:
            flags.append("EXCLUSION_APPLIED")
            reasons.append(
                EligibilityReason(
                    code="EXCLUSION_APPLIED",
                    message=f"The {request.claim_type} loss is excluded from {coverage.code}",
                )
            )
            available = Decimal("0")

        if available <= 0:
            continue
        applicable.append((coverage, available, coverage.deductible_amount))

    deductible_total = Decimal("0")
    payable_total = Decimal("0")

    if applicable and claim_amount > 0 and not hard_stop:
        shares = allocate(claim_amount, [entry[1] for entry in applicable])
        for (coverage, available, deductible), share in zip(applicable, shares, strict=True):
            covered = min(share, available)
            applied = min(deductible, covered)
            payable = max(Decimal("0"), covered - applied)
            deductible_total += applied
            payable_total += payable
            if payable < share:
                flags.append("DEDUCTIBLE_APPLIED")
            if covered < share:
                flags.append("POLICY_LIMIT_EXHAUSTED")
                reasons.append(
                    EligibilityReason(
                        code="COVERAGE_LIMIT_EXHAUSTED",
                        message=f"Remaining limit on {coverage.code} is {q2(available)}",
                    )
                )
    elif not applicable:
        reasons.append(
            EligibilityReason(
                code="NO_COVERAGE",
                message="No coverage on this policy is available for the reported loss",
            )
        )

    payable_total = q2(min(payable_total, claim_amount))
    deductible_total = q2(deductible_total)
    flags = sorted(set(flags))

    if hard_stop or payable_total <= 0:
        decision = "not_eligible"
        hard_stop_codes = {"DUPLICATE_CLAIM", "POLICY_NOT_ACTIVE", "OUTSIDE_POLICY_PERIOD"}
        if payable_total <= 0 and not any(r.code in hard_stop_codes for r in reasons):
            reasons.append(
                EligibilityReason(
                    code="ZERO_PAYABLE",
                    message="After the deductible and limits, the payable amount is zero",
                )
            )
    elif payable_total < claim_amount:
        decision = "partially_eligible"
        reasons.append(
            EligibilityReason(
                code="PARTIAL_COVER",
                message=(
                    f"Only {payable_total} of the claimed {claim_amount} is payable after "
                    "limits, deductibles and exclusions"
                ),
            )
        )
    else:
        decision = "eligible"

    return EligibilityResult(
        decision=decision,
        eligible=decision != "not_eligible",
        reasons=reasons,
        payable_amount=payable_total,
        deductible_amount=deductible_total,
        coverage_limit=q2(coverage_limit),
        remaining_limit=q2(remaining_limit),
        flags=flags,
        rules_version=request.rules_version,
        waiting_period_satisfied=waiting_satisfied,
        within_policy_period=within_period,
    )
