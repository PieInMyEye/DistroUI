import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { getLetters, getLettersSummary } from '../../api';
import type { LetterItem, LettersSummary } from '../../types';

/**
 * The letters register's one filter model, shared by every lens of the
 * unified workspace (timeline, table and the row the PDF search jumps
 * to). Keeping it in one hook means the filter row, the chips under it
 * and the request to `/api/letters` can never disagree.
 */
export interface LetterFilters {
  direction: string;
  sheet: string;
  lot: string;
  status: string;
  pendingOnly: boolean;
  hasLink: boolean;
  hasLocal: boolean;
  /** Free text typed in the filter box (debounced before it is sent). */
  text: string;
}

export const EMPTY_LETTER_FILTERS: LetterFilters = {
  direction: '',
  sheet: '',
  lot: '',
  status: '',
  pendingOnly: false,
  hasLink: false,
  hasLocal: false,
  text: '',
};

/** Filters that change the result set shape (the selection resets on these). */
export const STRUCTURAL_FILTER_KEYS = [
  'direction',
  'sheet',
  'lot',
  'status',
  'pendingOnly',
  'hasLink',
  'hasLocal',
] as const;

export type StructuralFilterKey = (typeof STRUCTURAL_FILTER_KEYS)[number];

export interface FilterChip {
  key: keyof LetterFilters;
  label: string;
}

/** Human labels for the filters that are currently narrowing the register. */
export function activeFilterChips(filters: LetterFilters): FilterChip[] {
  const chips: FilterChip[] = [];
  if (filters.sheet) chips.push({ key: 'sheet', label: filters.sheet });
  if (filters.direction) {
    chips.push({
      key: 'direction',
      label: filters.direction === 'incoming' ? 'Incoming' : 'Outgoing',
    });
  }
  if (filters.status) chips.push({ key: 'status', label: filters.status });
  if (filters.lot) chips.push({ key: 'lot', label: filters.lot });
  if (filters.pendingOnly) chips.push({ key: 'pendingOnly', label: 'Pending only' });
  if (filters.hasLink) chips.push({ key: 'hasLink', label: 'Has Drive link' });
  if (filters.hasLocal) chips.push({ key: 'hasLocal', label: 'Has local copy' });
  return chips;
}

/** How many dropdown/toggle filters are on (the Filters button's count). */
export function structuralFilterCount(filters: LetterFilters): number {
  return STRUCTURAL_FILTER_KEYS.filter((key) => Boolean(filters[key])).length;
}

const SEARCH_DEBOUNCE_MS = 200;

export interface LetterLog {
  filters: LetterFilters;
  /** Patch one filter; `text` is debounced before it reaches the API. */
  setFilter: <K extends keyof LetterFilters>(key: K, value: LetterFilters[K]) => void;
  /** Reset one filter to its neutral value (a chip's × button). */
  clearFilter: (key: keyof LetterFilters) => void;
  /** Reset every dropdown/toggle filter; the search text is kept. */
  clearFilters: () => void;
  /** The text the current request was made with (input may be ahead of it). */
  debouncedText: string;
  items: LetterItem[];
  total: number;
  loading: boolean;
  error: string | null;
  retry: () => void;
  summary: LettersSummary | null;
}

/**
 * Load the letters register for *filters*, newest first.
 *
 * The whole match set arrives in one page (the letters endpoint returns
 * every match when no `limit` is sent), which is what lets the timeline
 * group threads and months without a round trip per row. Requests are
 * cancelled by an effect guard so a fast typist never sees an older page
 * overwrite a newer one.
 */
export function useLetterLog({
  refreshNonce,
  onNotice,
}: {
  refreshNonce: number;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
}): LetterLog {
  const [filters, setFilters] = useState<LetterFilters>(EMPTY_LETTER_FILTERS);
  const [debouncedText, setDebouncedText] = useState('');
  const [items, setItems] = useState<LetterItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [summary, setSummary] = useState<LettersSummary | null>(null);
  const noticeRef = useRef(onNotice);
  noticeRef.current = onNotice;
  const retry = useCallback(() => setRetryNonce((value) => value + 1), []);

  useEffect(() => {
    const timer = window.setTimeout(
      () => setDebouncedText(filters.text),
      SEARCH_DEBOUNCE_MS,
    );
    return () => window.clearTimeout(timer);
  }, [filters.text]);

  useEffect(() => {
    let cancelled = false;
    getLettersSummary()
      .then((next) => {
        if (!cancelled) setSummary(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [refreshNonce]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getLetters({
      direction: filters.direction || undefined,
      sheet: filters.sheet || undefined,
      lots: filters.lot ? [filters.lot] : undefined,
      status: filters.status || undefined,
      text: debouncedText,
      pendingOnly: filters.pendingOnly,
      hasLink: filters.hasLink,
      hasLocal: filters.hasLocal,
      sort: 'date_desc',
    })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setTotal(page.total);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          const message =
            loadError instanceof Error ? loadError.message : 'Could not load letters.';
          setError(message);
          setItems([]);
          setTotal(0);
          noticeRef.current(message, 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    filters.direction,
    filters.sheet,
    filters.lot,
    filters.status,
    filters.pendingOnly,
    filters.hasLink,
    filters.hasLocal,
    debouncedText,
    refreshNonce,
    retryNonce,
  ]);

  const setFilter = useCallback(
    <K extends keyof LetterFilters>(key: K, value: LetterFilters[K]) => {
      setFilters((current) =>
        current[key] === value ? current : { ...current, [key]: value },
      );
    },
    [],
  );

  const clearFilter = useCallback((key: keyof LetterFilters) => {
    setFilters(
      (current) =>
        ({ ...current, [key]: EMPTY_LETTER_FILTERS[key] }) as LetterFilters,
    );
  }, []);

  const clearFilters = useCallback(() => {
    setFilters((current) => ({ ...EMPTY_LETTER_FILTERS, text: current.text }));
  }, []);

  return useMemo(
    () => ({
      filters,
      setFilter,
      clearFilter,
      clearFilters,
      debouncedText,
      items,
      total,
      loading,
      error,
      retry,
      summary,
    }),
    [
      filters,
      setFilter,
      clearFilter,
      clearFilters,
      debouncedText,
      items,
      total,
      loading,
      error,
      retry,
      summary,
    ],
  );
}
