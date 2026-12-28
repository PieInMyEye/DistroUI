import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  columnsStorageKey,
  nextStoredKeys,
  parseStoredKeys,
  resolveVisibleColumns,
  type PickableColumn,
} from './lib/columns';

export interface ColumnVisibility {
  /** Keys of the columns currently shown (always >= 1). */
  visible: Set<string>;
  /** Flip one column on/off; persists immediately. */
  toggle: (key: string) => void;
  /** Show every column again and clear the stored preference. */
  showAll: () => void;
}

/**
 * Per-table column visibility, persisted in localStorage under the
 * table's own slot. `columns` may change shape between renders (server
 * specs arrive async, categories come and go): the stored preference keeps
 * hiding only keys that still exist, and newly added ones stay visible.
 */
export function useColumnVisibility(
  tableId: string,
  columns: readonly PickableColumn[],
  defaultHidden?: readonly string[],
): ColumnVisibility {
  const storageKey = columnsStorageKey(tableId);
  const [storedHidden, setStoredHidden] = useState<string[] | null>(() => {
    try {
      const saved = parseStoredKeys(window.localStorage.getItem(storageKey));
      if (saved !== null) return saved;
    } catch {
      /* storage unavailable: fall through to defaults */
    }
    return defaultHidden && defaultHidden.length > 0 ? [...defaultHidden] : null;
  });

  const columnsKey = columns.map((column) => column.key).join('\u0000');
  const visible = useMemo(
    () => resolveVisibleColumns(columns, storedHidden),
    // columnsKey rather than columns: callers rebuild the array every
    // render (map over meta.columns), and identity churn would skip the
    // memo without changing anything observable.
    [columnsKey, storedHidden],
  );

  const persist = useCallback(
    (next: string[] | null) => {
      setStoredHidden(next);
      try {
        if (next === null) window.localStorage.removeItem(storageKey);
        else window.localStorage.setItem(storageKey, JSON.stringify(next));
      } catch {
        /* storage unavailable: the choice holds for this session */
      }
    },
    [storageKey],
  );

  // A stale preference for removed columns should not linger forever.
  useEffect(() => {
    if (storedHidden === null) return;
    const existing = new Set(columns.map((column) => column.key));
    const pruned = storedHidden.filter((key) => existing.has(key));
    if (pruned.length !== storedHidden.length) {
      persist(pruned.length > 0 ? pruned : null);
    }
    // columnsKey captures the column set; storedHidden follows from it.
  }, [columnsKey, storedHidden, persist]);

  const toggle = useCallback(
    (key: string) => persist(nextStoredKeys(columns, visible, key)),
    [columns, visible, persist],
  );

  const showAll = useCallback(() => persist(null), [persist]);

  return { visible, toggle, showAll };
}
