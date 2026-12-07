"""Unit tests for the read-only analytics repository with a fake database."""

from datetime import date
from decimal import Decimal

import psycopg
import pytest

from app import analytics_repo

START = date(2026, 1, 1)
END = date(2026, 12, 31)


class FakeCursor:
    def __init__(self, row=None, rows=None, error=None):
        self.row = row
        self.rows = rows or []
        self.error = error
        self.query = None
        self.params = None

    def __enter__(self):
        return self

    def __exit__(self, *_exc_info):
        return False

    def execute(self, query, params=None):
        if self.error is not None:
            raise self.error
        self.query = query
        self.params = params

    def fetchone(self):
        return self.row

    def fetchall(self):
        return self.rows


class FakeConnection:
    def __init__(self, cursor):
        self._cursor = cursor
        self.read_only = False

    def __enter__(self):
        return self

    def __exit__(self, *_exc_info):
        return False

    def cursor(self):
        return self._cursor


def install(monkeypatch, cursor):
    connection = FakeConnection(cursor)
    monkeypatch.setattr(analytics_repo, "_connect", lambda: connection)
    return connection


def test_connect_opens_a_read_only_connection(monkeypatch):
    connection = FakeConnection(FakeCursor())
    captured = {}

    def fake_connect(url, **kwargs):
        captured["url"] = url
        captured.update(kwargs)
        return connection

    monkeypatch.setattr(analytics_repo.psycopg, "connect", fake_connect)

    result = analytics_repo._connect()

    assert result is connection
    assert connection.read_only is True
    assert captured["connect_timeout"] == 5
    assert "statement_timeout" in captured["options"]


def test_summary_formats_totals(monkeypatch):
    row = {
        "total_claims": 8,
        "approved_claims": 4,
        "rejected_claims": 2,
        "open_claims": 2,
        "approved_amount": Decimal("3000"),
        "settled_amount": Decimal("1500.5"),
        "earned_premium": Decimal("10000"),
        "avg_processing_days": 2.5,
        "avg_settlement_days": None,
    }
    cursor = FakeCursor(row=row)
    install(monkeypatch, cursor)

    result = analytics_repo.summary(START, END)

    assert result["totalClaims"] == 8
    assert result["approvalRate"] == "0.5000"
    assert result["approvedAmount"] == "3000.00"
    assert result["settledAmount"] == "1500.50"
    assert result["lossRatio"] == "0.3000"
    assert result["avgProcessingDays"] == 2.5
    assert result["avgSettlementDays"] == 0
    assert result["dateFrom"] == "2026-01-01"
    assert cursor.params == {"date_from": START, "date_to": END}


def test_summary_handles_no_claims_and_no_premium(monkeypatch):
    install(monkeypatch, FakeCursor(row=None))

    result = analytics_repo.summary(START, END)

    assert result["totalClaims"] == 0
    assert result["approvalRate"] == "0.0000"
    assert result["lossRatio"] == "0.0000"
    assert result["approvedAmount"] == "0.00"
    assert result["earnedPremium"] == "0.00"


def test_summary_raises_when_database_is_unavailable(monkeypatch):
    install(monkeypatch, FakeCursor(error=psycopg.OperationalError("down")))

    with pytest.raises(analytics_repo.AnalyticsUnavailable):
        analytics_repo.summary(START, END)


def test_breakdown_formats_rows(monkeypatch):
    rows = [
        {
            "bucket": "approved",
            "claims": 3,
            "approved": 2,
            "approved_amount": Decimal("120.5"),
            "avg_processing_days": Decimal("1.23456"),
        }
    ]
    cursor = FakeCursor(rows=rows)
    install(monkeypatch, cursor)

    result = analytics_repo.breakdown(START, END, "status")

    assert result == [
        {
            "bucket": "approved",
            "claims": 3,
            "approved": 2,
            "approvedAmount": "120.50",
            "avgProcessingDays": 1.2346,
        }
    ]
    assert "GROUP BY status" in cursor.query


def test_breakdown_rejects_unknown_dimension():
    with pytest.raises(ValueError, match="Unsupported dimension"):
        analytics_repo.breakdown(START, END, "unknown")


def test_breakdown_raises_when_database_is_unavailable(monkeypatch):
    install(monkeypatch, FakeCursor(error=psycopg.OperationalError("down")))

    with pytest.raises(analytics_repo.AnalyticsUnavailable):
        analytics_repo.breakdown(START, END, "status")


def test_expiring_policies_formats_rows(monkeypatch):
    rows = [
        {
            "policy_number": "POL-1",
            "expiry_date": date(2026, 3, 15),
            "premium_amount": Decimal("99.9"),
            "product_code": "LIFE",
            "product_name": "Life Cover",
            "days_remaining": 12,
        }
    ]
    cursor = FakeCursor(rows=rows)
    install(monkeypatch, cursor)

    result = analytics_repo.expiring_policies(30)

    assert result == [
        {
            "policyNumber": "POL-1",
            "expiryDate": "2026-03-15",
            "premiumAmount": "99.90",
            "productCode": "LIFE",
            "productName": "Life Cover",
            "daysRemaining": 12,
        }
    ]
    assert cursor.params == {"days": 30}


def test_expiring_policies_raises_when_database_is_unavailable(monkeypatch):
    install(monkeypatch, FakeCursor(error=psycopg.OperationalError("down")))

    with pytest.raises(analytics_repo.AnalyticsUnavailable):
        analytics_repo.expiring_policies(30)


def test_fraud_signals_formats_rows(monkeypatch):
    rows = [
        {
            "policy_id": 42,
            "policy_number": "POL-42",
            "claim_count": 4,
            "claimed_amount": Decimal("400"),
            "approved_amount": Decimal("250"),
            "first_incident": date(2026, 2, 1),
            "last_incident": date(2026, 4, 1),
        }
    ]
    cursor = FakeCursor(rows=rows)
    install(monkeypatch, cursor)

    result = analytics_repo.fraud_signals(START, END, minimum_claims=4)

    assert result == [
        {
            "policyId": "42",
            "policyNumber": "POL-42",
            "claimCount": 4,
            "claimedAmount": "400.00",
            "approvedAmount": "250.00",
            "firstIncident": "2026-02-01",
            "lastIncident": "2026-04-01",
        }
    ]
    assert cursor.params["minimum"] == 4


def test_fraud_signals_raises_when_database_is_unavailable(monkeypatch):
    install(monkeypatch, FakeCursor(error=psycopg.OperationalError("down")))

    with pytest.raises(analytics_repo.AnalyticsUnavailable):
        analytics_repo.fraud_signals(START, END)


def test_default_window_uses_one_year_when_unset():
    start, end = analytics_repo.default_window(None, None)

    assert end == date.today()
    assert (end - start).days == 365


def test_default_window_keeps_explicit_dates():
    assert analytics_repo.default_window(START, END) == (START, END)


def test_default_window_rejects_inverted_range():
    with pytest.raises(ValueError, match="dateFrom must be before dateTo"):
        analytics_repo.default_window(END, START)


def test_health_reports_ok(monkeypatch):
    install(monkeypatch, FakeCursor(row={"ok": 1}))

    assert analytics_repo.health() == {"status": "ok"}


def test_health_reports_down(monkeypatch):
    install(monkeypatch, FakeCursor(error=psycopg.OperationalError("down")))

    result = analytics_repo.health()

    assert result["status"] == "down"
    assert result["detail"] == "down"


def test_money_and_number_helpers():
    assert analytics_repo._money(None) == "0.00"
    assert analytics_repo._money(Decimal("1.005")) == "1.00"
    assert analytics_repo._money("2") == "2.00"
    assert analytics_repo._number(None) == 0
    assert analytics_repo._number("3.141592") == 3.1416
