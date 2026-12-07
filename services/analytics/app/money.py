"""Decimal helpers. Money is never represented as a float in this service."""

from __future__ import annotations

from collections.abc import Iterable
from decimal import ROUND_HALF_UP, Decimal

CENT = Decimal("0.01")


def d(value: object, default: str = "0") -> Decimal:
    """Coerce a JSON scalar into a Decimal without going through float."""

    if isinstance(value, Decimal):
        return value
    if isinstance(value, bool):
        return Decimal(int(value))
    if isinstance(value, int | str):
        return Decimal(str(value))
    if isinstance(value, float):
        # JSON numbers arrive as float; str() keeps the shortest repr.
        return Decimal(str(value))
    if value is None:
        return Decimal(default)
    raise ValueError(f"Cannot convert {type(value).__name__} to Decimal")


def q2(value: Decimal) -> Decimal:
    return value.quantize(CENT, rounding=ROUND_HALF_UP)


def money(value: Decimal) -> str:
    return f"{q2(value):f}"


def allocate(total: Decimal, weights: Iterable[Decimal]) -> list[Decimal]:
    """Split `total` into cent-exact parts proportional to `weights`.

    The final part absorbs the rounding remainder so the parts always add up
    to exactly `total`. Negative weights are treated as zero.
    """

    weight_list = [max(Decimal(0), w) for w in weights]
    if not weight_list:
        return []
    total_cents = int(q2(total) * 100)
    weight_total = sum(weight_list)
    if weight_total <= 0:
        parts = [0] * len(weight_list)
        parts[-1] = total_cents
        return [Decimal(p) / 100 for p in parts]

    parts: list[int] = []
    for weight in weight_list[:-1]:
        share = (Decimal(total_cents) * weight / weight_total).quantize(
            Decimal("1"), rounding=ROUND_HALF_UP
        )
        parts.append(int(share))
    parts.append(total_cents - sum(parts))
    return [Decimal(p) / 100 for p in parts]
