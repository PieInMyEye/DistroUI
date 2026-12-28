// Shared display formatting helpers (single home for the web client).

/** Zero-pad SN like the desktop (`_display_sn`/`clean_sn`): 7 -> "007". */
export function formatSn(value: string): string {
  if (!value) return '';
  const number = Number(value);
  return Number.isFinite(number) ? String(Math.trunc(number)).padStart(3, '0') : value;
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  const units = ['KB', 'MB', 'GB'];
  let value = bytes / 1024;
  let unit = units[0];
  for (const next of units) {
    unit = next;
    if (value < 1024) break;
    value /= 1024;
  }
  return `${value.toFixed(1)} ${unit}`;
}

export function formatDate(epochSeconds: number): string {
  if (!epochSeconds) return '—';
  return new Date(epochSeconds * 1000).toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(epochSeconds: number): string {
  if (!epochSeconds) return '—';
  return new Date(epochSeconds * 1000).toLocaleString([], {
    dateStyle: 'medium',
    timeStyle: 'short',
  });
}

export function capitalize(text: string): string {
  return text ? text.charAt(0).toUpperCase() + text.slice(1) : text;
}

/**
 * Format one ISO calendar date (`YYYY-MM-DD`) the same way file dates are
 * shown (`Dec 7, 2026`). AD dates only — BS dates stay in their own
 * calendar's `YYYY-MM-DD` shape, since Gregorian month names would be
 * wrong for them. Anything unparseable passes through untouched.
 */
export function formatDisplayDate(value: string): string {
  if (!value) return value;
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return value;
  const parsed = Date.parse(`${value}T00:00:00`);
  if (Number.isNaN(parsed)) return value;
  return new Date(parsed).toLocaleDateString([], {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

/**
 * One sentence-case duration format for pending ages (`12 days`,
 * `510 days`) — replaces the mixed `12d` / `510 Days` badges.
 */
export function formatDuration(days: number): string {
  if (days < 0) return '—';
  return `${days.toLocaleString()} day${days === 1 ? '' : 's'}`;
}

/**
 * Split a workflow status that mixes stage and responsibility
 * (`Pending to Engineer [LASA HO]`) into its two parts so the UI can show
 * the stage on one line and `With: …` separately. Statuses without that
 * shape return unchanged.
 */
export function splitStatus(raw: string): { stage: string; with?: string } {
  const text = raw.trim();
  const match = /^(pending|processing)\s+to\s+(.+)$/i.exec(text);
  if (match) {
    return { stage: capitalize(match[1].toLowerCase()), with: match[2].trim() };
  }
  return { stage: text };
}

export function shortCategoryName(displayName: string): string {
  if (/drawing/i.test(displayName)) return 'Drawings';
  if (/document/i.test(displayName)) return 'Documents';
  if (/material/i.test(displayName)) return 'Materials';
  return displayName;
}
