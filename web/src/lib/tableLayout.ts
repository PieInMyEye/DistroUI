/**
 * Responsive table column sizing.
 *
 * Every table in the workspace declares its columns the same way it
 * always did — the server's pixel floors for records, hand-picked pixel
 * widths for letters, a mix of percentages and pixels for files — but
 * the widths are never applied as pixels any more. They are converted
 * once into *shares* of the table, so a `<colgroup>` under
 * `table-layout: fixed` stretches and shrinks every column in
 * proportion when the window, the browser zoom, or a dragged pane
 * changes the available width. Nothing clips at a fixed pixel floor and
 * nothing jumps when a column is hidden: the shares renormalise.
 */

/** A declared column width: pixels (number or numeric string) or a percent. */
export type ColumnWeight = number | string;

/** Nominal table width used to put percentages and pixels on one scale. */
const NOMINAL_WIDTH = 1000;

/** Convert one declared width to a unitless weight on a common scale. */
export function columnWeight(weight: ColumnWeight): number {
  if (typeof weight === 'number') return Number.isFinite(weight) && weight > 0 ? weight : 0;
  if (typeof weight !== 'string') return 0;
  const trimmed = weight.trim();
  if (trimmed.endsWith('%')) {
    const percent = Number(trimmed.slice(0, -1));
    return Number.isFinite(percent) && percent > 0 ? (percent / 100) * NOMINAL_WIDTH : 0;
  }
  const pixels = Number(trimmed);
  return Number.isFinite(pixels) && pixels > 0 ? pixels : 0;
}

/**
 * Turn declared widths into percentage shares that always sum to ~100%.
 * Columns with no usable width get an equal share, so a spec that omits
 * widths entirely still lays out evenly instead of collapsing.
 */
export function proportionalWidths(
  weights: readonly ColumnWeight[],
): string[] {
  if (weights.length === 0) return [];
  const parsed = weights.map(columnWeight);
  const declared = parsed.reduce((sum, value) => sum + value, 0);
  const fallback = declared > 0 ? 0 : 1;
  const effective = parsed.map((value) => (value > 0 ? value : fallback));
  const total = effective.reduce((sum, value) => sum + value, 0);
  return effective.map((value) => `${((value / total) * 100).toFixed(2)}%`);
}

/** Priority used by the container-query rules in globals.css. */
export type ColumnPriority = 'low' | 'mid';

/**
 * Which columns may drop out entirely on narrow panes. Identity columns
 * (file no, letter no, name) and the action columns are never listed —
 * they shrink by truncation instead. `low` columns hide first (under
 * ~640px of table width), then `mid` (under ~900px).
 */
const LOW_PRIORITY_KEYS: ReadonlySet<string> = new Set([
  'sn',
  'request_no',
  'date_bs',
  'direction',
  'engineer_comments',
  'file_currently_at',
  'action_assign_to',
  'info_given_to',
  'categories',
  'sub_categories',
  'filters',
  'modified',
]);

const MID_PRIORITY_KEYS: ReadonlySet<string> = new Set([
  'lot',
  'receive_date',
  'action_taken_date',
  'pending_since',
  'folder',
  'size',
  'date_ad',
  'status',
]);

export function columnPriority(key: string): ColumnPriority | undefined {
  if (LOW_PRIORITY_KEYS.has(key)) return 'low';
  if (MID_PRIORITY_KEYS.has(key)) return 'mid';
  return undefined;
}
