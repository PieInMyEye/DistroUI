/**
 * Bikram Sambat (BS) calendar conversion — pure date arithmetic, no IO.
 * Ported directly from domain/bs_calendar.py (Hamro Patro verified table, BS 2070-2100).
 * Anchor: 1 Baisakh 2081 BS == 2024-04-13 AD.
 */

const MONTH_LENGTHS: Record<number, readonly number[]> = {
  2070: [31, 31, 31, 32, 31, 31, 29, 30, 30, 29, 30, 30],
  2071: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2072: [31, 32, 31, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2073: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 31],
  2074: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2075: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2076: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2077: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2078: [31, 31, 31, 32, 31, 31, 30, 29, 30, 29, 30, 30],
  2079: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2080: [31, 32, 31, 32, 31, 30, 30, 30, 29, 29, 30, 30],
  2081: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 29, 31],
  2082: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2083: [31, 31, 32, 31, 31, 31, 30, 29, 30, 29, 30, 30],
  2084: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2085: [31, 32, 31, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2086: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2087: [31, 31, 32, 31, 31, 31, 30, 29, 30, 30, 30, 30],
  2088: [30, 31, 32, 32, 30, 31, 30, 30, 29, 30, 30, 30],
  2089: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2090: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2091: [31, 31, 32, 31, 31, 31, 30, 30, 29, 30, 30, 30],
  2092: [30, 31, 32, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2093: [30, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2094: [31, 31, 32, 31, 31, 30, 30, 30, 29, 30, 30, 30],
  2095: [31, 31, 32, 31, 31, 31, 30, 29, 30, 30, 30, 30],
  2096: [30, 31, 32, 32, 31, 30, 30, 29, 30, 29, 30, 30],
  2097: [31, 32, 31, 32, 31, 30, 30, 30, 29, 30, 30, 30],
  2098: [31, 31, 32, 31, 31, 31, 29, 30, 29, 30, 29, 31],
  2099: [31, 31, 32, 31, 31, 31, 30, 29, 29, 30, 30, 30],
  2100: [31, 32, 31, 32, 30, 31, 30, 29, 30, 29, 30, 30],
};

const ANCHOR_BS_YEAR = 2081;
const MS_PER_DAY = 86_400_000;
const ANCHOR_UTC_DAY = Math.floor(Date.UTC(2024, 3, 13) / MS_PER_DAY);

const BS_YEARS = Object.keys(MONTH_LENGTHS).map(Number).sort((a, b) => a - b);
const BS_YEAR_START_DAY = new Map<number, number>();
const BS_YEAR_END_DAY = new Map<number, number>();

function sumDays(arr: readonly number[]): number {
  let total = 0;
  for (const d of arr) total += d;
  return total;
}

{
  let start = ANCHOR_UTC_DAY;
  for (let year = ANCHOR_BS_YEAR; year <= BS_YEARS[BS_YEARS.length - 1]; year++) {
    BS_YEAR_START_DAY.set(year, start);
    start += sumDays(MONTH_LENGTHS[year]);
    BS_YEAR_END_DAY.set(year, start - 1);
  }
  let end = ANCHOR_UTC_DAY - 1;
  for (let year = ANCHOR_BS_YEAR - 1; year >= BS_YEARS[0]; year--) {
    BS_YEAR_END_DAY.set(year, end);
    end -= sumDays(MONTH_LENGTHS[year]);
    BS_YEAR_START_DAY.set(year, end + 1);
  }
}

export function isoToUtcDay(iso: string): number | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(iso.trim());
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const dt = Date.UTC(y, mo - 1, d);
  const check = new Date(dt);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return Math.floor(dt / MS_PER_DAY);
}

export function bsFromIsoAd(isoAd: string): string {
  const utcDay = isoToUtcDay(isoAd);
  if (utcDay === null) return '';
  let lo = 0;
  let hi = BS_YEARS.length - 1;
  let chosen = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    const year = BS_YEARS[mid];
    const start = BS_YEAR_START_DAY.get(year)!;
    if (start <= utcDay) {
      chosen = year;
      lo = mid + 1;
    } else {
      hi = mid - 1;
    }
  }
  if (chosen === -1) return '';
  const end = BS_YEAR_END_DAY.get(chosen)!;
  if (utcDay > end) return '';
  let remaining = utcDay - BS_YEAR_START_DAY.get(chosen)!;
  const months = MONTH_LENGTHS[chosen];
  for (let i = 0; i < months.length; i++) {
    if (remaining < months[i]) {
      const m = String(i + 1).padStart(2, '0');
      const d = String(remaining + 1).padStart(2, '0');
      return `${chosen}-${m}-${d}`;
    }
    remaining -= months[i];
  }
  return '';
}

export function adIsoFromBs(bsIso: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(bsIso.trim());
  if (!m) return '';
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  const months = MONTH_LENGTHS[year];
  if (!months || month < 1 || month > 12 || day < 1 || day > months[month - 1]) return '';
  let offset = day - 1;
  for (let i = 0; i < month - 1; i++) offset += months[i];
  const utcDay = BS_YEAR_START_DAY.get(year)! + offset;
  return new Date(utcDay * MS_PER_DAY).toISOString().slice(0, 10);
}
