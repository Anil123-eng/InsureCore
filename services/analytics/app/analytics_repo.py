"""Read-only analytics queries against the operational PostgreSQL database.

Every connection is explicitly opened read-only with a statement timeout, and
all SQL is static or built from a fixed whitelist, never from user input.
"""

from __future__ import annotations

from datetime import date, timedelta
from decimal import Decimal
from typing import Any

import psycopg
from psycopg.rows import dict_row

from .config import settings


class AnalyticsUnavailable(RuntimeError):
    """Raised when the read replica is unreachable."""


def _connect() -> psycopg.Connection[dict[str, Any]]:
    connection = psycopg.connect(
        settings.database_url,
        connect_timeout=5,
        row_factory=dict_row,
        options=f"-c statement_timeout={settings.db_statement_timeout_ms}",
    )
    connection.read_only = True
    return connection


def _money(value: Any) -> str:
    if value is None:
        return "0.00"
    if isinstance(value, Decimal):
        return f"{value.quantize(Decimal('0.01')):f}"
    return f"{Decimal(str(value)).quantize(Decimal('0.01')):f}"


def _number(value: Any) -> float:
    return round(float(value or 0), 4)


def summary(date_from: date, date_to: date) -> dict[str, Any]:
    query = """
        WITH scoped AS (
            SELECT * FROM v_claim_analytics
             WHERE incident_date BETWEEN %(date_from)s AND %(date_to)s
        ),
        claim_totals AS (
            SELECT
                count(*)::int AS total_claims,
                count(*) FILTER (
                    WHERE status IN ('approved', 'partially_approved', 'settled')
                )::int AS approved_claims,
                count(*) FILTER (WHERE status = 'rejected')::int AS rejected_claims,
                count(*) FILTER (
                    WHERE status IN ('submitted', 'completeness_check', 'under_review',
                                     'info_requested', 'appealing')
                )::int AS open_claims,
                COALESCE(sum(approved_amount) FILTER (
                    WHERE status IN ('approved', 'partially_approved', 'settled')
                ), 0) AS approved_amount,
                COALESCE(sum(approved_amount) FILTER (WHERE status = 'settled'), 0)
                    AS settled_amount,
                COALESCE(avg(processing_days) FILTER (WHERE decided_at IS NOT NULL), 0)
                    AS avg_processing_days,
                COALESCE(avg(settlement_days) FILTER (WHERE settled_at IS NOT NULL), 0)
                    AS avg_settlement_days
            FROM scoped
        ),
        premium AS (
            SELECT COALESCE(sum(p.premium_amount), 0) AS earned_premium
              FROM policies p
             WHERE p.status IN ('active', 'expired')
               AND p.effective_date <= %(date_to)s
               AND p.expiry_date >= %(date_from)s
        )
        SELECT claim_totals.*, premium.earned_premium
          FROM claim_totals CROSS JOIN premium
    """
    try:
        with _connect() as connection, connection.cursor() as cursor:
            cursor.execute(query, {"date_from": date_from, "date_to": date_to})
            row = cursor.fetchone() or {}
    except psycopg.OperationalError as error:
        raise AnalyticsUnavailable("The analytics database is unavailable") from error

    approved = Decimal(str(row.get("approved_amount") or 0))
    premium_value = Decimal(str(row.get("earned_premium") or 0))
    loss_ratio = (approved / premium_value) if premium_value > 0 else Decimal("0")
    total = int(row.get("total_claims") or 0)
    approval_rate = Decimal(int(row.get("approved_claims") or 0)) / total if total else Decimal("0")

    return {
        "dateFrom": date_from.isoformat(),
        "dateTo": date_to.isoformat(),
        "totalClaims": total,
        "approvedClaims": int(row.get("approved_claims") or 0),
        "rejectedClaims": int(row.get("rejected_claims") or 0),
        "openClaims": int(row.get("open_claims") or 0),
        "approvalRate": f"{approval_rate.quantize(Decimal('0.0001')):f}",
        "approvedAmount": _money(approved),
        "settledAmount": _money(row.get("settled_amount")),
        "earnedPremium": _money(premium_value),
        "lossRatio": f"{loss_ratio.quantize(Decimal('0.0001')):f}",
        "avgProcessingDays": _number(row.get("avg_processing_days")),
        "avgSettlementDays": _number(row.get("avg_settlement_days")),
    }


DIMENSIONS = {
    "status": "status",
    "type": "claim_type",
    "product": "product_code",
    "lineOfBusiness": "line_of_business",
}


def breakdown(date_from: date, date_to: date, dimension: str) -> list[dict[str, Any]]:
    column = DIMENSIONS.get(dimension)
    if column is None:
        raise ValueError(f"Unsupported dimension {dimension!r}")
    query = f"""
        SELECT {column} AS bucket,
               count(*)::int AS claims,
               count(*) FILTER (
                   WHERE status IN ('approved', 'partially_approved', 'settled')
               )::int AS approved,
               COALESCE(sum(approved_amount) FILTER (
                   WHERE status IN ('approved', 'partially_approved', 'settled')
               ), 0) AS approved_amount,
               COALESCE(avg(processing_days) FILTER (WHERE decided_at IS NOT NULL), 0)
                   AS avg_processing_days
          FROM v_claim_analytics
         WHERE incident_date BETWEEN %(date_from)s AND %(date_to)s
         GROUP BY {column}
         ORDER BY claims DESC, bucket ASC
    """
    try:
        with _connect() as connection, connection.cursor() as cursor:
            cursor.execute(query, {"date_from": date_from, "date_to": date_to})
            rows = cursor.fetchall()
    except psycopg.OperationalError as error:
        raise AnalyticsUnavailable("The analytics database is unavailable") from error

    return [
        {
            "bucket": str(row["bucket"]),
            "claims": int(row["claims"] or 0),
            "approved": int(row["approved"] or 0),
            "approvedAmount": _money(row["approved_amount"]),
            "avgProcessingDays": _number(row["avg_processing_days"]),
        }
        for row in rows
    ]


def expiring_policies(days: int) -> list[dict[str, Any]]:
    query = """
        SELECT p.policy_number,
               p.expiry_date,
               p.premium_amount,
               pr.code AS product_code,
               pr.name AS product_name,
               (p.expiry_date - CURRENT_DATE)::int AS days_remaining
          FROM policies p
          JOIN products pr ON pr.id = p.product_id
         WHERE p.status = 'active'
           AND p.expiry_date BETWEEN CURRENT_DATE AND CURRENT_DATE + %(days)s
         ORDER BY p.expiry_date ASC, p.policy_number ASC
         LIMIT 100
    """
    try:
        with _connect() as connection, connection.cursor() as cursor:
            cursor.execute(query, {"days": days})
            rows = cursor.fetchall()
    except psycopg.OperationalError as error:
        raise AnalyticsUnavailable("The analytics database is unavailable") from error

    return [
        {
            "policyNumber": row["policy_number"],
            "expiryDate": row["expiry_date"].isoformat(),
            "premiumAmount": _money(row["premium_amount"]),
            "productCode": row["product_code"],
            "productName": row["product_name"],
            "daysRemaining": int(row["days_remaining"]),
        }
        for row in rows
    ]


def fraud_signals(date_from: date, date_to: date, minimum_claims: int = 3) -> list[dict[str, Any]]:
    """Flags policies with an unusual density of claims in the window."""
    query = """
        SELECT policy_id,
               policy_number,
               count(*)::int AS claim_count,
               COALESCE(sum(claim_amount), 0) AS claimed_amount,
               COALESCE(sum(approved_amount), 0) AS approved_amount,
               min(incident_date) AS first_incident,
               max(incident_date) AS last_incident
          FROM v_claim_analytics
         WHERE incident_date BETWEEN %(date_from)s AND %(date_to)s
         GROUP BY policy_id, policy_number
        HAVING count(*) >= %(minimum)s
         ORDER BY claim_count DESC, claimed_amount DESC
         LIMIT 100
    """
    try:
        with _connect() as connection, connection.cursor() as cursor:
            cursor.execute(
                query,
                {"date_from": date_from, "date_to": date_to, "minimum": minimum_claims},
            )
            rows = cursor.fetchall()
    except psycopg.OperationalError as error:
        raise AnalyticsUnavailable("The analytics database is unavailable") from error

    return [
        {
            "policyId": str(row["policy_id"]),
            "policyNumber": row["policy_number"],
            "claimCount": int(row["claim_count"]),
            "claimedAmount": _money(row["claimed_amount"]),
            "approvedAmount": _money(row["approved_amount"]),
            "firstIncident": row["first_incident"].isoformat(),
            "lastIncident": row["last_incident"].isoformat(),
        }
        for row in rows
    ]


def default_window(date_from: date | None, date_to: date | None) -> tuple[date, date]:
    end = date_to or date.today()
    start = date_from or (end - timedelta(days=365))
    if start > end:
        raise ValueError("dateFrom must be before dateTo")
    return start, end


def health() -> dict[str, Any]:
    try:
        with _connect() as connection, connection.cursor() as cursor:
            cursor.execute("SELECT 1 AS ok")
            cursor.fetchone()
        return {"status": "ok"}
    except psycopg.OperationalError as error:
        return {"status": "down", "detail": str(error)[:200]}
