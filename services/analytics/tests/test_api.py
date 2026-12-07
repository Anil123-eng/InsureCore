from fastapi.testclient import TestClient

from app.main import app

TOKEN = {"x-internal-token": "dev-internal-service-token"}

PREMIUM_PAYLOAD = {
    "productCode": "TEST-LIFE",
    "ratingVersion": "v1",
    "ratingConfig": {"baseRate": "100.00", "taxRate": "0.10", "policyFee": "10.00"},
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

ELIGIBILITY_PAYLOAD = {
    "rulesVersion": "rules-2026.1",
    "policy": {"effectiveDate": "2025-01-01", "expiryDate": "2026-12-31", "status": "active"},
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


def test_health_is_public():
    response = TestClient(app).get("/healthz")
    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_internal_endpoints_require_a_token():
    client = TestClient(app)
    assert client.post("/v1/premium/quote", json=PREMIUM_PAYLOAD).status_code == 401
    assert client.post(
        "/v1/premium/quote", json=PREMIUM_PAYLOAD, headers={"x-internal-token": "wrong"}
    ).status_code == 401


def test_premium_quote_returns_camel_case_money_strings():
    response = TestClient(app).post("/v1/premium/quote", json=PREMIUM_PAYLOAD, headers=TOKEN)
    assert response.status_code == 200
    body = response.json()
    assert body["subtotal"] == "100.00"
    assert body["total"] == "120.00"
    assert body["monthlyTotal"] == "10.00"
    assert body["lines"][0]["code"] == "coverage:death"


def test_invalid_premium_payload_returns_422():
    bad = {**PREMIUM_PAYLOAD, "termMonths": 9}
    response = TestClient(app).post("/v1/premium/quote", json=bad, headers=TOKEN)
    assert response.status_code == 422


def test_eligibility_endpoint_returns_decision():
    response = TestClient(app).post(
        "/v1/eligibility/check", json=ELIGIBILITY_PAYLOAD, headers=TOKEN
    )
    assert response.status_code == 200
    body = response.json()
    assert body["decision"] == "partially_eligible"
    assert body["payableAmount"] == "900.00"
    assert body["withinPolicyPeriod"] is True
