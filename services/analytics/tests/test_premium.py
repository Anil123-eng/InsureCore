from decimal import Decimal

import pytest
from pydantic import ValidationError

from app.models import PremiumQuoteRequest
from app.money import allocate, money, q2
from app.premium import calculate_premium


def quote(**overrides):
    payload = {
        "productCode": "TEST-LIFE",
        "ratingVersion": "v1",
        "ratingConfig": {
            "baseRate": "100.00",
            "taxRate": "0.10",
            "policyFee": "10.00",
            "discountRate": "0.00",
            "limitUnit": "100000",
        },
        "age": 40,
        "region": "regional",
        "channel": "agent",
        "termMonths": 12,
        "priorClaims": 0,
        "coverages": [
            {
                "code": "death",
                "limitAmount": "100000",
                "deductibleAmount": "0",
                "premiumFactor": "1.0",
            }
        ],
    }
    payload.update(overrides)
    return PremiumQuoteRequest.model_validate(payload)


def test_premium_is_decimal_exact_and_totals_add_up():
    result = calculate_premium(quote())
    assert result.subtotal == Decimal("100.00")
    assert result.taxes == Decimal("10.00")
    assert result.fees == Decimal("10.00")
    assert result.total == Decimal("120.00")
    assert result.monthly_total == Decimal("10.00")
    assert sum(line.amount for line in result.lines) == result.subtotal
    assert result.lines[0].code == "coverage:death"


def test_premium_applies_age_region_channel_and_term_factors():
    result = calculate_premium(
        quote(
            age=70,
            region="metro",
            channel="online",
            termMonths=6,
            priorClaims=1,
        )
    )
    # 1.45 (age 66+) * 1.20 (metro) * 0.92 (online) * 0.55 (6 months) * 1.15
    expected_subtotal = q2(
        Decimal("100")
        * Decimal("1.45")
        * Decimal("1.20")
        * Decimal("0.92")
        * Decimal("0.55")
        * Decimal("1.15")
    )
    assert result.subtotal == expected_subtotal
    assert result.monthly_total == q2(result.total / 6)


def test_rating_config_overrides_are_honoured():
    result = calculate_premium(
        quote(
            ratingConfig={
                "baseRate": "200.00",
                "taxRate": "0.20",
                "policyFee": "0.00",
                "limitUnit": "50000",
                "regionFactors": {"regional": "2.0"},
                "ageBands": [{"min": 0, "max": 120, "factor": "1.0"}],
            }
        )
    )
    # weight = (100000/50000) = 2 -> base 200 * 2 = 400, regional x2 = 800
    assert result.subtotal == Decimal("800.00")
    assert result.taxes == Decimal("160.00")
    assert result.total == Decimal("960.00")


def test_negative_and_zero_limit_units_are_rejected():
    with pytest.raises(ValueError):
        calculate_premium(quote(ratingConfig={"limitUnit": "0"}))


def test_coverage_validation_rejects_deductible_at_or_above_limit():
    with pytest.raises(ValidationError):
        PremiumQuoteRequest.model_validate(
            {
                "productCode": "P",
                "ratingVersion": "v1",
                "ratingConfig": {},
                "age": 30,
                "region": "metro",
                "channel": "agent",
                "termMonths": 12,
                "priorClaims": 0,
                "coverages": [
                    {
                        "code": "c",
                        "limitAmount": "100",
                        "deductibleAmount": "100",
                        "premiumFactor": "1",
                    }
                ],
            }
        )


@pytest.mark.parametrize(
    ("total", "weights"),
    [
        ("10.00", [1, 1, 1]),
        ("0.01", [1, 1, 1]),
        ("99.99", [2, 1]),
    ],
)
def test_allocate_is_cent_exact(total, weights):
    parts = allocate(Decimal(total), [Decimal(w) for w in weights])
    assert sum(parts) == Decimal(total)


def test_money_formats_two_decimals():
    assert money(Decimal("12.5")) == "12.50"
    assert money(Decimal("0")) == "0.00"
