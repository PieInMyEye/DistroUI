"""Bikram Sambat (BS) calendar conversion — Hamro Patro verified table (BS 2070-2100)."""

from __future__ import annotations

from bisect import bisect_right
from datetime import date, timedelta

MONTH_LENGTHS: dict[int, tuple[int, ...]] = {
    2070: (31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30),
    2071: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2072: (31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2073: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31),
    2074: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    2075: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2076: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    2077: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2078: (31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30),
    2079: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2080: (31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30),
    2081: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31),
    2082: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2083: (31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30),
    2084: (31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30),
    2085: (31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30),
    2086: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30),
    2087: (31, 31, 32, 31, 31, 31, 30, 29, 30, 30, 30, 30),
    2088: (30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30),
    2089: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30),
    2090: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30),
    2091: (31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30),
    2092: (30, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30),
    2093: (30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30),
    2094: (31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30),
    2095: (31, 31, 32, 31, 31, 31, 30, 29, 30, 30, 30, 30),
    2096: (30, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30),
    2097: (31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30),
    2098: (31, 31, 32, 31, 31, 31, 29, 30, 29, 30, 29, 31),
    2099: (31, 31, 32, 31, 31, 31, 30, 29, 29, 30, 30, 30),
    2100: (31, 32, 31, 32, 30, 31, 30, 29, 30, 29, 30, 30),
}

_ANCHOR_YEAR = 2081
_ANCHOR_AD = date(2024, 4, 13)
BS_YEAR_START: dict[int, date] = {}
BS_YEAR_END: dict[int, date] = {}

_cur = _ANCHOR_AD
for _y in range(_ANCHOR_YEAR, max(MONTH_LENGTHS) + 1):
    BS_YEAR_START[_y] = _cur
    _cur += timedelta(days=sum(MONTH_LENGTHS[_y]))
    BS_YEAR_END[_y] = _cur - timedelta(days=1)

_end = _ANCHOR_AD - timedelta(days=1)
for _y in range(_ANCHOR_YEAR - 1, min(MONTH_LENGTHS) - 1, -1):
    BS_YEAR_END[_y] = _end
    _end -= timedelta(days=sum(MONTH_LENGTHS[_y]))
    BS_YEAR_START[_y] = _end + timedelta(days=1)

_YEARS = tuple(sorted(BS_YEAR_START))
_STARTS = tuple(BS_YEAR_START[y] for y in _YEARS)


def bs_from_ad(ad_date: date) -> tuple[int, int, int] | None:
    idx = bisect_right(_STARTS, ad_date) - 1
    if idx < 0:
        return None
    year = _YEARS[idx]
    if ad_date > BS_YEAR_END[year]:
        return None
    remaining = (ad_date - BS_YEAR_START[year]).days
    for month, length in enumerate(MONTH_LENGTHS[year], start=1):
        if remaining < length:
            return year, month, remaining + 1
        remaining -= length
    return None


def ad_from_bs(year: int, month: int, day: int) -> date | None:
    months = MONTH_LENGTHS.get(year)
    if not months or not 1 <= month <= 12 or not 1 <= day <= months[month - 1]:
        return None
    return BS_YEAR_START[year] + timedelta(days=sum(months[: month - 1]) + day - 1)


def format_bs(bs: tuple[int, int, int] | None) -> str:
    return f"{bs[0]:04d}-{bs[1]:02d}-{bs[2]:02d}" if bs else ""
