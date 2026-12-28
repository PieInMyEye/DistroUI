/**
 * Column-visibility model shared by every log/table in the workspace.
 *
 * Pure logic (no React, no DOM) so the rules that decide which columns
 * survive a code change - or a stale localStorage entry - are pinned by
 * `web/tests/columns.test.ts`.
 *
 * Each table owns its own storage slot (`ed-hidden-cols-v1:<tableId>`), so
 * hiding a noisy column in the letters log never changes the records
 * table. A stored choice is the list of *hidden* keys: absent or corrupt
 * storage means "show everything", and a column added to the API later is
 * visible by default instead of silently hidden for anyone with an old
 * preference.
 */

export interface PickableColumn {
  /** Stable identifier; matches the server key for spec-driven tables. */
  key: string;
  /** Human label shown in the picker and (for spec-driven tables) the header. */
  label: string;
}

/** localStorage prefix; bump the version when the shape changes. */
export const COLUMNS_STORAGE_PREFIX = 'ed-hidden-cols-v1:';

export function columnsStorageKey(tableId: string): string {
  return COLUMNS_STORAGE_PREFIX + tableId;
}

/**
 * Parse a raw storage value into hidden keys. Anything that is not a
 * non-empty array of unique strings (corrupt JSON, an old shape) reads as
 * `null` - "no preference recorded" - rather than as "hide everything".
 */
export function parseStoredKeys(raw: string | null): string[] | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    const keys = parsed.filter(
      (value): value is string => typeof value === 'string' && value.length > 0,
    );
    return keys.length > 0 ? [...new Set(keys)] : null;
  } catch {
    return null;
  }
}

/**
 * Which columns are on, given the columns that exist right now:
 *
 * - no stored preference -> every column (first run / reset);
 * - stored preference -> hide only the keys that still exist, so a column
 *   removed by the API silently disappears and a newly added one shows;
 * - at least one column always stays visible - an empty table is a bug,
 *   not a preference - so a stored choice that would hide everything
 *   falls back to the first column.
 */
export function resolveVisibleColumns(
  columns: readonly PickableColumn[],
  storedHidden: readonly string[] | null,
): Set<string> {
  if (storedHidden === null) return new Set(columns.map((column) => column.key));
  const existing = new Set(columns.map((column) => column.key));
  const hidden = new Set(storedHidden.filter((key) => existing.has(key)));
  const visible = columns.filter((column) => !hidden.has(column.key));
  if (visible.length === 0) {
    return columns.length > 0 ? new Set([columns[0].key]) : new Set();
  }
  return new Set(visible.map((column) => column.key));
}

/**
 * The next stored value after toggling one column. Returns `null` when the
 * result matches the default (nothing hidden) so "show all" and un-hiding
 * the last column share one stored state, and refuses to hide the last
 * visible column.
 */
export function nextStoredKeys(
  columns: readonly PickableColumn[],
  visible: ReadonlySet<string>,
  key: string,
): string[] | null {
  const next = new Set(visible);
  if (next.has(key)) {
    next.delete(key);
    // The last column stays: an empty log helps nobody.
    if (next.size === 0) return hiddenKeysOrNull(columns, visible);
  } else {
    next.add(key);
  }
  return hiddenKeysOrNull(columns, next);
}

/** A visible-key set as a stored value - `null` when nothing is hidden. */
export function hiddenKeysOrNull(
  columns: readonly PickableColumn[],
  visible: ReadonlySet<string>,
): string[] | null {
  const hidden = columns
    .filter((column) => !visible.has(column.key))
    .map((column) => column.key);
  return hidden.length > 0 ? hidden : null;
}
