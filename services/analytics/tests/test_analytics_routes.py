"""HTTP-level tests for the analytics and readiness endpoints."""

from fastapi.testclient import TestClient

from app import analytics_repo
from app.main import app

TOKEN = {"x-internal-token": "dev-internal-service-token"}
START = "2026-01-01"
END = "2026-12-31"


def test_summary_returns_repository_result(monkeypatch):
    calls = {}

    def fake_summary(start, end):
        calls["window"] = (start.isoformat(), end.isoformat())
        return {"totalClaims": 1}

    monkeypatch.setattr(analytics_repo, "summary", fake_summary)

    response = TestClient(app).get(
        "/v1/analytics/summary",
        params={"dateFrom": START, "dateTo": END},
        headers=TOKEN,
    )

    assert response.status_code == 200
    assert response.json() == {"totalClaims": 1}
    assert calls["window"] == (START, END)


def test_summary_returns_503_when_database_is_unavailable(monkeypatch):
    def fake_summary(_start, _end):
        raise analytics_repo.AnalyticsUnavailable("down")

    monkeypatch.setattr(analytics_repo, "summary", fake_summary)

    response = TestClient(app).get(
        "/v1/analytics/summary", params={"dateFrom": START, "dateTo": END}, headers=TOKEN
    )

    assert response.status_code == 503


def test_summary_rejects_inverted_window(monkeypatch):
    monkeypatch.setattr(analytics_repo, "summary", lambda *_args: {"unused": True})

    response = TestClient(app).get(
        "/v1/analytics/summary",
        params={"dateFrom": END, "dateTo": START},
        headers=TOKEN,
    )

    assert response.status_code == 422


def test_breakdown_returns_rows(monkeypatch):
    monkeypatch.setattr(
        analytics_repo,
        "breakdown",
        lambda start, end, dimension: [{"bucket": dimension}],
    )

    response = TestClient(app).get(
        "/v1/analytics/breakdown",
        params={"dimension": "product", "dateFrom": START, "dateTo": END},
        headers=TOKEN,
    )

    assert response.status_code == 200
    assert response.json() == {
        "dimension": "product",
        "dateFrom": START,
        "dateTo": END,
        "rows": [{"bucket": "product"}],
    }


def test_breakdown_returns_422_for_unknown_dimension(monkeypatch):
    def fake_breakdown(_start, _end, dimension):
        raise ValueError(f"Unsupported dimension {dimension!r}")

    monkeypatch.setattr(analytics_repo, "breakdown", fake_breakdown)

    response = TestClient(app).get(
        "/v1/analytics/breakdown", params={"dimension": "nope"}, headers=TOKEN
    )

    assert response.status_code == 422


def test_breakdown_returns_503_when_database_is_unavailable(monkeypatch):
    def fake_breakdown(_start, _end, _dimension):
        raise analytics_repo.AnalyticsUnavailable("down")

    monkeypatch.setattr(analytics_repo, "breakdown", fake_breakdown)

    response = TestClient(app).get("/v1/analytics/breakdown", headers=TOKEN)

    assert response.status_code == 503


def test_expiring_policies_returns_rows(monkeypatch):
    monkeypatch.setattr(analytics_repo, "expiring_policies", lambda days: [{"days": days}])

    response = TestClient(app).get(
        "/v1/analytics/expiring-policies", params={"days": 7}, headers=TOKEN
    )

    assert response.status_code == 200
    assert response.json() == {"days": 7, "rows": [{"days": 7}]}


def test_expiring_policies_returns_503_when_database_is_unavailable(monkeypatch):
    def fake_expiring(_days):
        raise analytics_repo.AnalyticsUnavailable("down")

    monkeypatch.setattr(analytics_repo, "expiring_policies", fake_expiring)

    response = TestClient(app).get("/v1/analytics/expiring-policies", headers=TOKEN)

    assert response.status_code == 503


def test_fraud_signals_returns_rows(monkeypatch):
    calls = {}

    def fake_fraud(start, end, minimum_claims):
        calls["minimum"] = minimum_claims
        return [{"policyNumber": "POL-1"}]

    monkeypatch.setattr(analytics_repo, "fraud_signals", fake_fraud)

    response = TestClient(app).get(
        "/v1/analytics/fraud-signals",
        params={"minimumClaims": 5, "dateFrom": START, "dateTo": END},
        headers=TOKEN,
    )

    assert response.status_code == 200
    assert response.json() == {"rows": [{"policyNumber": "POL-1"}]}
    assert calls["minimum"] == 5


def test_fraud_signals_returns_503_when_database_is_unavailable(monkeypatch):
    def fake_fraud(_start, _end, _minimum):
        raise analytics_repo.AnalyticsUnavailable("down")

    monkeypatch.setattr(analytics_repo, "fraud_signals", fake_fraud)

    response = TestClient(app).get("/v1/analytics/fraud-signals", headers=TOKEN)

    assert response.status_code == 503


def test_readiness_reports_database_status(monkeypatch):
    monkeypatch.setattr(analytics_repo, "health", lambda: {"status": "ok"})

    response = TestClient(app).get("/readyz")

    assert response.status_code == 200
    assert response.json()["status"] == "ok"


def test_readiness_reports_degraded_when_database_is_down(monkeypatch):
    monkeypatch.setattr(
        analytics_repo, "health", lambda: {"status": "down", "detail": "down"}
    )

    response = TestClient(app).get("/readyz")

    assert response.status_code == 503
    assert response.json()["status"] == "degraded"
