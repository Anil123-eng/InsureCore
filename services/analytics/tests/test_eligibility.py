from decimal import Decimal

import pytest

from app.eligibility import check_eligibility
from app.models import EligibilityRequest


def request(**overrides):
    payload = {
        "rulesVersion": "rules-2026.1",
        "policy": {
            "effectiveDate": "2025-01-01",
            "expiryDate": "2026-12-31",
            "status": "active",
        },
        "incidentDate": "2026-01-10",
        "claimType": "accident",
        "claimAmount": "1000.00",
        "duplicateClaim": False,
        "coverages": [
            {
                "code": "accident",
                "limitAmount": "5000.00",
                "deductibleAmount": "100.00",
                "waitingPeriodDays": 0,
                "exclusions": [],
                "priorPaidAmount": "0.00",
            }
        ],
    }
    payload.update(overrides)
    return EligibilityRequest.model_validate(payload)


def test_deductible_produces_partial_eligibility():
    result = check_eligibility(request())
    assert result.decision == "partially_eligible"
    assert result.eligible is True
    assert result.payable_amount == Decimal("900.00")
    assert result.deductible_amount == Decimal("100.00")


def test_claim_below_deductible_is_not_eligible():
    result = check_eligibility(request(claimAmount="80.00"))
    assert result.decision == "not_eligible"
    assert result.payable_amount == Decimal("0.00")


def test_limit_exhaustion_reduces_the_payable_amount():
    result = check_eligibility(
        request(
            claimAmount="900.00",
            coverages=[
                {
                    "code": "accident",
                    "limitAmount": "500.00",
                    "deductibleAmount": "100.00",
                    "waitingPeriodDays": 0,
                    "exclusions": [],
                    "priorPaidAmount": "0.00",
                }
            ],
        )
    )
    assert result.decision == "partially_eligible"  # 500 limit - 100 deductible = 400
    assert result.payable_amount == Decimal("400.00")
    assert "POLICY_LIMIT_EXHAUSTED" in result.flags


def test_zero_deductible_and_sufficient_limit_is_fully_eligible():
    result = check_eligibility(
        request(
            coverages=[
                {
                    "code": "accident",
                    "limitAmount": "5000.00",
                    "deductibleAmount": "0.00",
                    "waitingPeriodDays": 0,
                    "exclusions": [],
                    "priorPaidAmount": "0.00",
                }
            ]
        )
    )
    assert result.decision == "eligible"
    assert result.payable_amount == Decimal("1000.00")


def test_waiting_period_blocks_coverage():
    result = check_eligibility(
        request(
            incidentDate="2025-01-10",
            coverages=[
                {
                    "code": "illness",
                    "limitAmount": "5000.00",
                    "deductibleAmount": "0.00",
                    "waitingPeriodDays": 30,
                    "exclusions": [],
                    "priorPaidAmount": "0.00",
                }
            ],
        )
    )
    assert result.decision == "not_eligible"
    assert result.waiting_period_satisfied is False
    assert "WAITING_PERIOD_NOT_SATISFIED" in result.flags


def test_exclusion_blocks_coverage():
    result = check_eligibility(
        request(
            coverages=[
                {
                    "code": "accident",
                    "limitAmount": "5000.00",
                    "deductibleAmount": "0.00",
                    "waitingPeriodDays": 0,
                    "exclusions": ["accident"],
                    "priorPaidAmount": "0.00",
                }
            ]
        )
    )
    assert result.decision == "not_eligible"
    assert "EXCLUSION_APPLIED" in result.flags


def test_duplicate_claim_is_rejected():
    result = check_eligibility(request(duplicateClaim=True))
    assert result.decision == "not_eligible"
    assert any(reason.code == "DUPLICATE_CLAIM" for reason in result.reasons)


def test_incident_outside_policy_period_is_rejected():
    result = check_eligibility(request(incidentDate="2024-12-31"))
    assert result.decision == "not_eligible"
    assert result.within_policy_period is False


def test_prior_paid_amount_reduces_remaining_limit():
    result = check_eligibility(
        request(
            claimAmount="600.00",
            coverages=[
                {
                    "code": "accident",
                    "limitAmount": "1000.00",
                    "deductibleAmount": "0.00",
                    "waitingPeriodDays": 0,
                    "exclusions": [],
                    "priorPaidAmount": "800.00",
                }
            ],
        )
    )
    assert result.decision == "partially_eligible"
    assert result.remaining_limit == Decimal("200.00")
    assert result.payable_amount == Decimal("200.00")
    assert "POLICY_LIMIT_EXHAUSTED" in result.flags


def test_multiple_coverages_split_claim_exactly():
    result = check_eligibility(
        request(
            claimAmount="300.00",
            coverages=[
                {
                    "code": "a",
                    "limitAmount": "1000.00",
                    "deductibleAmount": "0.00",
                    "waitingPeriodDays": 0,
                    "exclusions": [],
                    "priorPaidAmount": "0.00",
                },
                {
                    "code": "b",
                    "limitAmount": "1000.00",
                    "deductibleAmount": "0.00",
                    "waitingPeriodDays": 0,
                    "exclusions": [],
                    "priorPaidAmount": "0.00",
                },
            ],
        )
    )
    assert result.decision == "eligible"
    assert result.payable_amount == Decimal("300.00")


def test_invalid_date_is_reported_as_value_error():
    with pytest.raises(ValueError):
        check_eligibility(request(incidentDate="not-a-date"))
