import {
  Fragment,
  useEffect,
  useMemo,
  useRef,
  useState,
  type Dispatch,
  type SetStateAction,
} from 'react';
import { ArrowDown, ArrowUp, ArrowUpRight, ChevronDown, ChevronRight, MessageSquare } from 'lucide-react';
import { getLetters, getRecords } from '../api';
import { openLocalResource } from '../local';
import type { LetterItem, Meta, RecordItem } from '../types';
import { DrivePill, pendingAgeClass, PendingBadge, formatSn } from './RecordTable';
import { StatusText } from './letters/LetterParts';
import { buildLetterThreads, type LetterThread } from '../lib/letterThreads';
import { formatDisplayDate, formatDuration, shortCategoryName, splitStatus } from '../lib/format';
import { LETTERS_SCOPE } from '../lib/pendingScope';
import { cn } from '../lib/utils';
import { chipClass } from '../lib/filterChips';
import { activateRowOnKeyboard, isInteractiveTarget } from '../lib/keyboard';
import { letterBasketItem, recordBasketItem, type BasketItem } from '../basket';
import { Button } from './ui/button';
import ViewError from './ViewError';
import { Checkbox } from './ui/checkbox';
import { SearchInput } from './SearchInput';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { proportionalWidths } from '../lib/tableLayout';

export interface PendingSeed {
  cfgIndex: number; // -1 = all categories, -2 = letters only
  nonce: number;
}

interface PendingViewProps {
  meta: Meta;
  refreshNonce: number;
  seed: PendingSeed;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
  onOpenFile: (fileId: number, siblings?: number[]) => void;
  /** Open a pending record's full-screen studio report page. */
  onOpenFocusRecord?: (record: RecordItem) => void;
  /** Open a pending letter's full-screen studio report page. */
  onOpenFocusLetter?: (letter: LetterItem) => void;
  /** Open one letter in the register's reader (thread → Letters). */
  onOpenLetter?: (letterId: number) => void;
  /** Add the picked pending rows to the shared selection basket. */
  onAddItems?: (items: BasketItem[]) => void;
}

/** Pseudo chip value for correspondence letters (next to the cfg indexes). */

const ALL_LOTS = ['LOT-1', 'LOT-2'] as const;

/** Pending band a record/letter belongs to (BGC and blanks are unassigned). */
function pendingLot(lot: string): string {
  return lot === 'LOT-1' || lot === 'LOT-2' ? lot : 'Other';
}

//: Band order and labels; matches the desktop pending dashboard.
const LOT_BANDS = [
  { key: 'LOT-1', label: 'LOT 1' },
  { key: 'LOT-2', label: 'LOT 2' },
  { key: 'Other', label: 'Unassigned / BGC' },
] as const;

/** Single-select category pills (rounded) vs square multi-select boxes. */
// Shared toolbar chip language (see lib/filterChips): one shape, one
// active tint, one hover across every view's filter row.
function pillChipClass(active: boolean): string {
  return chipClass(active);
}

function toggleChipClass(checked: boolean): string {
  return chipClass(checked);
}

const STALE_NOTE_CLASS = 'ml-1.5 font-semibold text-accent-red';

/** Sticky offsets below the measured toolbar (see --pt-h in globals.css). */
const GROUP_HEAD_CLASS =
  'sticky top-[var(--pt-h)] z-[6] flex h-9 w-full items-center gap-2 border-b border-border bg-card px-3 text-left text-[13.5px]';
const COL_HEAD_CLASS =
  'sticky top-[calc(var(--pt-h)+36px)] z-[5] bg-header text-[11px] font-semibold tracking-[0.02em] text-muted-foreground uppercase';
const ROW_CLASS =
  'cursor-pointer odd:bg-zebra even:bg-card hover:bg-accent [content-visibility:auto] [contain-intrinsic-size:auto_42px]';
const CELL_CLASS =
  'border-b border-row-border px-2.5 dense:text-[13px]';

/**
 * Pending-only board, separated by LOT (LOT 1 / LOT 2 / Unassigned-BGC) and
 * grouped by workbook category inside each band, exactly like the desktop
 * pending dashboard. Correspondence letters are part of the board too, in a
 * section of their own per band. One fetch of the pending set (honishing LOT
 * + search), then client-side grouping; sections are collapsible and items
 * records are oldest-first for ageing; correspondence letters are newest-first.
 *
 * One main scroll region: the toolbar, group headers and column headers all
 * stick to it (measured toolbar height in --pt-h), so no nested table
 * scrollbar can hide the column headings or the lot context. The age sort
 * and the stale-only shortcut apply across every band at once, and the
 * selection controls always state their scope (including collapsed rows).
 *
 * The web client is read-only: every row (record or letter) carries a
 * checkbox that only feeds the selection basket, which is exported from the
 * basket panel. Nothing here composes or sends email.
 *
 * The category chips are multi-select: tick any combination of workbooks
 * and/or Letters (empty = everything) and the board shows their union.
 */
export default function PendingView({
  meta,
  refreshNonce,
  seed,
  onNotice,
  onOpenFile,
  onOpenFocusRecord,
  onOpenFocusLetter,
  onOpenLetter,
  onAddItems,
}: PendingViewProps) {
  // Empty set = all categories; otherwise the ticked cfg indexes and/or
  // the LETTERS_SCOPE pseudo value.
  const [selectedCategories, setSelectedCategories] = useState<Set<number>>(new Set());
  const [lots, setLots] = useState<string[]>([...ALL_LOTS]);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [items, setItems] = useState<RecordItem[]>([]);
  const [letters, setLetters] = useState<LetterItem[]>([]);
  const [recordsError, setRecordsError] = useState<string | null>(null);
  const [lettersError, setLettersError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const [selectedRecordIds, setSelectedRecordIds] = useState<Set<number>>(new Set());
  const [selectedLetterIds, setSelectedLetterIds] = useState<Set<number>>(new Set());
  // Scope shortcuts: stale-only subset and one age order across all bands.
  const [staleOnly, setStaleOnly] = useState(false);
  const [sortOrder, setSortOrder] = useState<'oldest' | 'newest'>('oldest');
  // The alternate (BS) calendar is offered on demand, not always on.
  const [showBsDate, setShowBsDate] = useState(false);

  // Measured toolbar height: group/column headers stick right below it.
  const toolbarRef = useRef<HTMLDivElement>(null);
  const [toolbarH, setToolbarH] = useState(0);
  useEffect(() => {
    const node = toolbarRef.current;
    if (!node) return undefined;
    const update = () => setToolbarH(node.offsetHeight);
    update();
    const observer = new ResizeObserver(update);
    observer.observe(node);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    if (seed.nonce === 0) return;
    setSelectedCategories(
      seed.cfgIndex === LETTERS_SCOPE
        ? new Set([LETTERS_SCOPE])
        : seed.cfgIndex >= 0
          ? new Set([seed.cfgIndex])
          : new Set(),
    );
  }, [seed]);

  useEffect(() => {
    let cancelled = false;
    setRecordsError(null);
    getRecords({
      status: 'pending',
      lots,
      text: debouncedSearch,
      pendingOnly: true,
    })
      .then((page) => {
        if (!cancelled) setItems(page.items);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          const message =
            loadError instanceof Error ? loadError.message : 'Could not load pending items.';
          setRecordsError(message);
          setItems([]);
          onNotice(message, 'error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [lots, debouncedSearch, refreshNonce, retryNonce, onNotice]);

  // Correspondence joins the same board newest-first. Both LOT toggles
  // checked means "every LOT", sent as no filter at all.
  useEffect(() => {
    let cancelled = false;
    setLettersError(null);
    getLetters({
      pendingOnly: true,
      sort: 'date_desc',
      text: debouncedSearch,
      lots: lots.length === ALL_LOTS.length ? undefined : lots,
    })
      .then((page) => {
        if (!cancelled) setLetters(page.items);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setLettersError(
            loadError instanceof Error
              ? loadError.message
              : 'Could not load pending correspondence.',
          );
          setLetters([]);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [lots, debouncedSearch, refreshNonce, retryNonce]);

  /*
   * Threads need the whole correspondence, not just the pending rows: a
   * reply chain usually mixes a closed letter with the open one, and a
   * pending-only view would report "Thread · 1" for every row. The full
   * register is small (one page, no limit) and is loaded once per refresh;
   * filtering below never narrows it, because the chain is context.
   */
  const [threads, setThreads] = useState<Map<number, LetterThread>>(new Map());
  useEffect(() => {
    let cancelled = false;
    getLetters({ sort: 'date_desc' })
      .then((page) => {
        if (!cancelled) setThreads(buildLetterThreads(page.items));
      })
      .catch(() => {
        /* threads are context; the board still works without them */
      });
    return () => {
      cancelled = true;
    };
  }, [refreshNonce]);

  const recordCategories = useMemo(
    () => [...selectedCategories].filter((value) => value >= 0),
    [selectedCategories],
  );

  // Category-filtered scope first; the stale-only toggle narrows it after,
  // so the toolbar's "N stale" figure keeps describing the wider scope.
  const categoryRecords = useMemo(() => {
    if (selectedCategories.size === 0) return items;
    if (recordCategories.length === 0) return [];
    return items.filter((item) => recordCategories.includes(item.cfg_index));
  }, [items, selectedCategories, recordCategories]);
  const categoryLetters = useMemo(
    () =>
      selectedCategories.size === 0 || selectedCategories.has(LETTERS_SCOPE)
        ? letters
        : [],
    [letters, selectedCategories],
  );
  const staleTotal = useMemo(
    () =>
      categoryRecords.filter((item) => item.is_stale).length +
      categoryLetters.filter((item) => item.is_stale).length,
    [categoryRecords, categoryLetters],
  );
  const displayedRecords = useMemo(
    () => (staleOnly ? categoryRecords.filter((item) => item.is_stale) : categoryRecords),
    [categoryRecords, staleOnly],
  );
  const displayedLetters = useMemo(
    () => (staleOnly ? categoryLetters.filter((item) => item.is_stale) : categoryLetters),
    [categoryLetters, staleOnly],
  );
  const selectedRecords = useMemo(
    () => displayedRecords.filter((item) => selectedRecordIds.has(item.id)),
    [displayedRecords, selectedRecordIds],
  );
  const selectedLetters = useMemo(
    () => displayedLetters.filter((item) => selectedLetterIds.has(item.id)),
    [displayedLetters, selectedLetterIds],
  );
  const selectedTotal = selectedRecords.length + selectedLetters.length;
  const displayedTotal = displayedRecords.length + displayedLetters.length;

  // Per-category pending counts for the chip row (same source as the board).
  const countsByCategory = useMemo(() => {
    const counts = new Map<number, number>();
    for (const item of items) {
      counts.set(item.cfg_index, (counts.get(item.cfg_index) ?? 0) + 1);
    }
    return counts;
  }, [items]);

  // A new snapshot / scope drops picks that are no longer displayed.
  useEffect(() => {
    const recordIds = new Set(displayedRecords.map((item) => item.id));
    setSelectedRecordIds((current) => {
      const next = new Set([...current].filter((id) => recordIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [displayedRecords]);
  useEffect(() => {
    const letterIds = new Set(displayedLetters.map((item) => item.id));
    setSelectedLetterIds((current) => {
      const next = new Set([...current].filter((id) => letterIds.has(id)));
      return next.size === current.size ? current : next;
    });
  }, [displayedLetters]);

  // A reloaded snapshot can reuse an id for a different row, which the
  // "no longer displayed" pruning above cannot see: drop every pick when
  // the data is refreshed, not just the ones that disappeared.
  useEffect(() => {
    setSelectedRecordIds(new Set());
    setSelectedLetterIds(new Set());
  }, [refreshNonce]);

  // One band per LOT, each holding its (ticked) category sections and the
  // correspondence section when letters are in scope. Age order is applied
  // here so every section sorts alike across lots.
  const bands = useMemo(() => {
    const byAge = (a: { pending_days: number }, b: { pending_days: number }) =>
      sortOrder === 'oldest'
        ? b.pending_days - a.pending_days
        : a.pending_days - b.pending_days;
    return LOT_BANDS.map(({ key, label }) => {
      const bandRecords = displayedRecords.filter(
        (item) => pendingLot(item.lot) === key,
      );
      const groups = meta.categories
        .map((category) => ({
          category,
          records: bandRecords
            .filter((item) => item.cfg_index === category.index)
            .sort(byAge),
        }))
        .filter((group) => group.records.length > 0);
      const bandLetters = displayedLetters
        .filter((item) => pendingLot(item.lot) === key)
        .sort(byAge);
      const shown = groups.flatMap((group) => group.records);
      return {
        key,
        label,
        groups,
        letters: bandLetters,
        total: shown.length + bandLetters.length,
        stale:
          shown.filter((item) => item.is_stale).length +
          bandLetters.filter((item) => item.is_stale).length,
      };
    }).filter((band) => band.groups.length > 0 || band.letters.length > 0);
  }, [displayedRecords, displayedLetters, meta.categories, sortOrder]);

  const toggleLot = (lot: string, checked: boolean) => {
    const next = checked ? [...lots, lot] : lots.filter((item) => item !== lot);
    setLots(ALL_LOTS.filter((item) => next.includes(item)));
  };

  /** Tick/un-tick one category chip (several can show at once). */
  const toggleCategory = (index: number) => {
    setSelectedCategories((current) => {
      const next = new Set(current);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
  };

  const toggleSection = (key: string) => {
    setCollapsed((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });
  };

  const togglePicked = (
    setIds: Dispatch<SetStateAction<Set<number>>>,
    id: number,
    checked: boolean,
  ) => {
    setIds((current) => {
      const next = new Set(current);
      if (checked) next.add(id);
      else next.delete(id);
      return next;
    });
  };

  const toggleSectionRecords = (ids: number[], checked: boolean) => {
    setSelectedRecordIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const toggleSectionLetters = (ids: number[], checked: boolean) => {
    setSelectedLetterIds((current) => {
      const next = new Set(current);
      for (const id of ids) {
        if (checked) next.add(id);
        else next.delete(id);
      }
      return next;
    });
  };

  const toggleSort = () =>
    setSortOrder((current) => (current === 'oldest' ? 'newest' : 'oldest'));

  return (
    <div
      className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto"
      style={{ '--pt-h': `${toolbarH}px` } as React.CSSProperties}
    >
      <div
        ref={toolbarRef}
        className="sticky top-0 z-10 flex shrink-0 flex-wrap items-center gap-2 rounded-[18px] border border-border bg-card px-2.5 py-1.5"
      >
        <h1 className="m-0 shrink-0 text-[17px] leading-tight font-semibold tracking-[-0.017em] text-ink">
          Pending
        </h1>
        <div className="flex flex-wrap gap-1.5" role="group" aria-label="Categories (multi-select)">
          <button
            type="button"
            className={pillChipClass(selectedCategories.size === 0)}
            aria-pressed={selectedCategories.size === 0}
            title="Show every category and the correspondence letters"
            onClick={() => setSelectedCategories(new Set())}
          >
            All
          </button>
          {meta.categories.map((category) => {
            const count = countsByCategory.get(category.index) ?? 0;
            return (
              <button
                key={category.index}
                type="button"
                className={pillChipClass(selectedCategories.has(category.index))}
                aria-pressed={selectedCategories.has(category.index)}
                title={`Show ${category.display_name}${count > 0 ? ` — ${count} pending` : ''}`}
                onClick={() => toggleCategory(category.index)}
              >
                {shortCategoryName(category.display_name)}
                {count > 0 && (
                  <span className="ml-1 font-normal tabular-nums opacity-80">{count}</span>
                )}
              </button>
            );
          })}
          <button
            type="button"
            className={pillChipClass(selectedCategories.has(LETTERS_SCOPE))}
            aria-pressed={selectedCategories.has(LETTERS_SCOPE)}
            title="Show pending correspondence letters"
            onClick={() => toggleCategory(LETTERS_SCOPE)}
          >
            Letters
            {letters.length > 0 && (
              <span className="ml-1 font-normal tabular-nums opacity-80">{letters.length}</span>
            )}
          </button>
        </div>

        <div className="flex gap-1.5" role="group" aria-label="Lots">
          {ALL_LOTS.map((lot) => (
            <label key={lot} className={toggleChipClass(lots.includes(lot))} title="At least one LOT stays selected">
              <Checkbox
                checked={lots.includes(lot)}
                disabled={lots.length === 1 && lots.includes(lot)}
                onCheckedChange={(checked) => toggleLot(lot, checked === true)}
              />
              {lot}
            </label>
          ))}
        </div>

        <button
          type="button"
          className={pillChipClass(staleOnly)}
          aria-pressed={staleOnly}
          title={`Show only items pending ${meta.stale_days}+ days (the stale subset of this scope)`}
          onClick={() => setStaleOnly((value) => !value)}
        >
          Stale only
        </button>

        <button
          type="button"
          className={chipClass(false)}
          aria-pressed={sortOrder === 'newest'}
          title="Flip the age order across every section and lot"
          onClick={toggleSort}
        >
          {sortOrder === 'oldest' ? (
            <>
              <ArrowDown size={12} aria-hidden="true" className="mr-1 inline align-[-1px]" />
              Oldest first
            </>
          ) : (
            <>
              <ArrowUp size={12} aria-hidden="true" className="mr-1 inline align-[-1px]" />
              Newest first
            </>
          )}
        </button>

        <label className={toggleChipClass(showBsDate)} title="Show the alternate (BS) calendar column">
          <Checkbox
            checked={showBsDate}
            onCheckedChange={(checked) => setShowBsDate(checked === true)}
          />
          BS date
        </label>

        <div className="flex-1" />
        <span
          className="text-[12px] whitespace-nowrap text-muted-foreground"
          title="Counts describe the records currently in scope (after the category, LOT and search filters)."
        >
          {displayedTotal.toLocaleString()} pending
          {displayedLetters.length > 0 && ` · ${displayedLetters.length} letters`}
          {staleTotal > 0 && (
            <span className={STALE_NOTE_CLASS}>
              {' '}
              · {staleTotal} stale (≥{meta.stale_days} days)
            </span>
          )}
        </span>

        <SearchInput
          value={search}
          onChange={setSearch}
          size="sm"
          placeholder="Filter pending items…"
          ariaLabel="Filter pending items"
          clearLabel="Clear filter"
          className="w-52 min-w-36"
        />
        {selectedTotal > 0 && (
          <span className="text-xs font-semibold text-accent-blue">
            {selectedTotal} of {displayedTotal} selected
          </span>
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          disabled={displayedTotal === 0}
          title="Select every pending item in scope — including rows inside collapsed sections"
          onClick={() => {
            setSelectedRecordIds(new Set(displayedRecords.map((item) => item.id)));
            setSelectedLetterIds(new Set(displayedLetters.map((item) => item.id)));
          }}
        >
          Select all {displayedTotal}
        </Button>
        {selectedTotal > 0 && (
          <Button
            type="button"
            size="sm"
            variant="ghost"
            title="Clear the row selection"
            onClick={() => {
              setSelectedRecordIds(new Set());
              setSelectedLetterIds(new Set());
            }}
          >
            Clear selection
          </Button>
        )}
        {onAddItems && selectedTotal > 0 && (
          <Button
            type="button"
            size="sm"
            disabled={selectedTotal === 0}
            title="Add the selected pending item(s) to the selection basket"
            onClick={() =>
              onAddItems([
                ...selectedRecords.map(recordBasketItem),
                ...selectedLetters.map(letterBasketItem),
              ])
            }
          >
            Add selected to basket
          </Button>
        )}
      </div>

      {(recordsError || lettersError) && (
        <ViewError
          message={[recordsError, lettersError].filter(Boolean).join(' ')}
          onRetry={() => setRetryNonce((value) => value + 1)}
          className="shrink-0"
        />
      )}

      {bands.length === 0 ? (
        <div className="rounded-lg border border-border bg-card px-4 py-10 text-center text-muted-foreground">
          {recordsError || lettersError ? (
            <span>Some pending items could not be loaded. Use Try again above.</span>
          ) : staleOnly ? (
            <>
              No stale items match this scope.{' '}
              <button
                type="button"
                className="cursor-pointer border-0 bg-transparent p-0 text-accent-blue underline"
                onClick={() => setStaleOnly(false)}
              >
                Show all pending
              </button>
            </>
          ) : (
            'No pending items match. All caught up.'
          )}
        </div>
      ) : (
        bands.map((band) => {
          const lettersKey = `${band.key}-letters`;
          const lettersStale = band.letters.filter((item) => item.is_stale).length;
          // Threads are counted per correspondence, not per pending row:
          // three open rows of one chain read as one thread.
          const threadCount = new Set(
            band.letters.map((item) => threads.get(item.id)?.key ?? `row-${item.id}`),
          ).size;
          const prefix = band.groups.length + Number(band.letters.length > 0) === 1 ? `${band.label} · ` : '';
          return (
            <section
              key={band.key}
              data-pending-section
              className="shrink-0 overflow-hidden rounded-lg border border-border bg-card"
            >
              {band.groups.length + Number(band.letters.length > 0) > 1 && (
              <div className="flex h-9 items-center gap-2 border-b border-border bg-secondary px-3 text-[13px]">
                <span className="font-semibold text-ink">{band.label}</span>
                <span className="text-muted-foreground">
                  {band.total} pending
                  {band.stale > 0 && (
                    <span className={STALE_NOTE_CLASS}> · {band.stale} stale</span>
                  )}
                </span>
              </div>)}
              {band.letters.length > 0 && (
                <div className="border-t border-row-border">
                  <div className={GROUP_HEAD_CLASS}>
                      <Checkbox
                        aria-label={`Select every letter in ${band.label} correspondence (${band.letters.length})`}
                        checked={
                        band.letters.every((letter) => selectedLetterIds.has(letter.id))
                          ? true
                          : band.letters.some((letter) => selectedLetterIds.has(letter.id))
                            ? 'indeterminate'
                            : false
                      }
                      onCheckedChange={(checked) =>
                        toggleSectionLetters(
                          band.letters.map((letter) => letter.id),
                          checked === true,
                        )
                      }
                      title={`Select all ${band.letters.length} letters in this section`}
                    />
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left text-[inherit] text-inherit"
                      aria-expanded={!collapsed.has(lettersKey)}
                      onClick={() => toggleSection(lettersKey)}
                    >
                      <span
                        className={cn(
                          'size-[9px] shrink-0 rounded-full bg-faint',
                          lettersStale > 0 && 'bg-[var(--accent-red)]',
                        )}
                      />
                      <span className="font-semibold text-ink">{prefix}Correspondence Letters</span>
                      <span className="text-muted-foreground">
                        {band.letters.length} pending
                        {threadCount > 1 && (
                          <span className="text-faint"> · {threadCount} threads</span>
                        )}
                        {lettersStale > 0 && (
                          <span className={STALE_NOTE_CLASS}> · {lettersStale} stale</span>
                        )}
                      </span>
                      <span className="ml-auto inline-flex items-center text-muted-foreground">
                        {collapsed.has(lettersKey) ? (
                          <ChevronRight size={14} aria-hidden="true" />
                        ) : (
                          <ChevronDown size={14} aria-hidden="true" />
                        )}
                      </span>
                    </button>
                  </div>
                  {!collapsed.has(lettersKey) && (
                    <LettersPendingTable
                      letters={band.letters}
                      threads={threads}
                      onOpenLetter={onOpenLetter}
                      onOpenFocusLetter={onOpenFocusLetter}
                      selectedLetterIds={selectedLetterIds}
                      showBsDate={showBsDate}
                      sortOrder={sortOrder}
                      onToggleSort={toggleSort}
                      onToggleLetter={(id, checked) =>
                        togglePicked(setSelectedLetterIds, id, checked)
                      }
                      onToggleLetters={toggleSectionLetters}
                      onNotice={onNotice}
                    />
                  )}
                </div>
              )}

              {band.groups.map(({ category, records }) => {
                const key = `${band.key}-${category.index}`;
                const isCollapsed = collapsed.has(key);
                const stale = records.filter((item) => item.is_stale).length;
                return (
                  <div key={key} className="border-t border-row-border">
                    <div className={GROUP_HEAD_CLASS}>
                      <Checkbox
                        aria-label={`Select every ${category.display_name} row in ${band.label} (${records.length})`}
                        checked={
                          records.every((record) => selectedRecordIds.has(record.id))
                            ? true
                            : records.some((record) => selectedRecordIds.has(record.id))
                              ? 'indeterminate'
                              : false
                        }
                        onCheckedChange={(checked) =>
                          toggleSectionRecords(
                            records.map((record) => record.id),
                            checked === true,
                          )
                        }
                        title={`Select all ${records.length} rows in this section (kept even when collapsed)`}
                      />
                      <button
                        type="button"
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2.5 border-0 bg-transparent p-0 text-left text-[inherit] text-inherit"
                        aria-expanded={!isCollapsed}
                        onClick={() => toggleSection(key)}
                      >
                        <span
                          className={cn(
                            'size-[9px] shrink-0 rounded-full bg-faint',
                            stale > 0 && 'bg-[var(--accent-red)]',
                          )}
                        />
                        <span className="font-semibold text-ink">{prefix}{category.display_name}</span>
                        <span className="text-muted-foreground">
                          {records.length} pending
                          {stale > 0 && <span className={STALE_NOTE_CLASS}> · {stale} stale</span>}
                        </span>
                        <span className="ml-auto inline-flex items-center text-muted-foreground">
                          {isCollapsed ? (
                            <ChevronRight size={14} aria-hidden="true" />
                          ) : (
                            <ChevronDown size={14} aria-hidden="true" />
                          )}
                        </span>
                      </button>
                    </div>
                    {!isCollapsed && (
                      <PendingTable
                        records={records}
                        selectedRecordIds={selectedRecordIds}
                        sortOrder={sortOrder}
                        onToggleSort={toggleSort}
                        onToggleRecord={(id, checked) =>
                          togglePicked(setSelectedRecordIds, id, checked)
                        }
                        onToggleRecords={toggleSectionRecords}
                        onOpenFile={onOpenFile}
                        onOpenFocusRecord={onOpenFocusRecord}
                      />
                    )}
                  </div>
                );
              })}
            </section>
          );
        })
      )}
    </div>
  );
}

const PILL_BUTTON_CLASSES =
  'inline-block max-w-[180px] cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] border px-2.5 py-[3px] align-middle text-xs font-semibold hover:border-current';

/** Age-order header shared by both pending tables. */
function SortableAgeHead({
  label,
  sortOrder,
  onToggleSort,
}: {
  label: string;
  sortOrder: 'oldest' | 'newest';
  onToggleSort: () => void;
}) {
  return (
    <TableHead
      className={cn(COL_HEAD_CLASS, 'text-center')}
      aria-sort={sortOrder === 'oldest' ? 'descending' : 'ascending'}
    >
      <button
        type="button"
        className="inline-flex items-center gap-1.5 rounded-[3px] border-0 bg-transparent p-0 font-[inherit] text-[inherit] hover:text-ink"
        onClick={onToggleSort}
        title={`Age order: ${sortOrder === 'oldest' ? 'oldest first' : 'newest first'} — click to flip`}
      >
        {label}
        {sortOrder === 'oldest' ? (
          <ArrowDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        ) : (
          <ArrowUp className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        )}
      </button>
    </TableHead>
  );
}

function PendingTable({
  records,
  selectedRecordIds,
  sortOrder,
  onToggleSort,
  onToggleRecord,
  onToggleRecords,
  onOpenFile,
  onOpenFocusRecord,
}: {
  records: RecordItem[];
  selectedRecordIds: ReadonlySet<number>;
  sortOrder: 'oldest' | 'newest';
  onToggleSort: () => void;
  onToggleRecord: (id: number, checked: boolean) => void;
  onToggleRecords: (ids: number[], checked: boolean) => void;
  onOpenFile: (fileId: number, siblings?: number[]) => void;
  onOpenFocusRecord?: (record: RecordItem) => void;
}) {
  const picked = records.filter((record) => selectedRecordIds.has(record.id)).length;
  const allPicked = records.length > 0 && picked === records.length;
  return (
    <Table wrapperClassName="overflow-visible" className="w-full border-collapse text-sm">
      <colgroup>
        {proportionalWidths([36, 48, 170, 340, 64, 150, 110, 150]).map((width, index) => (
          <col
            key={index}
            style={{ width }}
            data-col-priority={[undefined, 'low', undefined, undefined, 'low', 'low', undefined, undefined][index]}
          />
        ))}
      </colgroup>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead
            className={cn(COL_HEAD_CLASS, 'w-9 text-center')}
            aria-label="Select section"
            title="Select every row in this section"
          >
            <Checkbox
              aria-label="Select every row in this section"
              checked={allPicked ? true : picked > 0 ? 'indeterminate' : false}
              onCheckedChange={(checked) =>
                onToggleRecords(
                  records.map((record) => record.id),
                  checked === true,
                )
              }
            />
          </TableHead>
          <TableHead className={cn(COL_HEAD_CLASS, 'text-center')} data-col-priority="low">SN</TableHead>
          <TableHead className={COL_HEAD_CLASS}>File No</TableHead>
          <TableHead className={COL_HEAD_CLASS}>Description</TableHead>
          <TableHead className={cn(COL_HEAD_CLASS, 'text-center')}>Rev</TableHead>
          <TableHead className={COL_HEAD_CLASS} data-col-priority="low">Request No</TableHead>
          <SortableAgeHead label="Pending" sortOrder={sortOrder} onToggleSort={onToggleSort} />
          <TableHead className={cn(COL_HEAD_CLASS, 'text-center')}>Files</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {records.map((record) => {
          const hasDrive = Boolean(record.gdrive_approved || record.gdrive_dis);
          const localCount = record.local.files?.length ?? 0;
          return (
            <TableRow
              key={record.id}
              data-row
              className={cn(
                ROW_CLASS,
                selectedRecordIds.has(record.id) &&
                  'odd:bg-accent even:bg-accent shadow-[inset_3px_0_0_var(--accent-blue)]',
              )}
              aria-selected={selectedRecordIds.has(record.id)}
              aria-label={`Select ${record.file_no || record.description || `record ${record.id}`} for the basket`}
              tabIndex={0}
              onClick={(event) => {
                if (isInteractiveTarget(event.target)) return;
                onToggleRecord(record.id, !selectedRecordIds.has(record.id));
              }}
              onDoubleClick={() => onOpenFocusRecord?.(record)}
              onKeyDown={(event) =>
                activateRowOnKeyboard(event, () =>
                  onToggleRecord(record.id, !selectedRecordIds.has(record.id)),
                )
              }
            >
              <TableCell className={cn(CELL_CLASS, 'w-9 text-center')}>
                <Checkbox
                  aria-label={`Select ${record.file_no || record.description} for the basket`}
                  checked={selectedRecordIds.has(record.id)}
                  onCheckedChange={(checked) => onToggleRecord(record.id, checked === true)}
                />
              </TableCell>
              <TableCell className={cn(CELL_CLASS, 'text-center')} data-col-priority="low">
                {formatSn(record.sn)}
              </TableCell>
              <TableCell className={cn(CELL_CLASS, 'max-w-[340px] overflow-hidden text-ellipsis whitespace-nowrap font-semibold')} title={record.file_no}>
                {record.file_no}
              </TableCell>
              <TableCell className={cn(CELL_CLASS, 'break-words whitespace-normal')} title={record.description}>
                {record.description}
              </TableCell>
              <TableCell className={cn(CELL_CLASS, 'text-center')}>
                {record.rev ? (
                  <span className="inline-flex items-center rounded-md border border-border bg-header px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink">
                    {record.rev}
                  </span>
                ) : (
                  <span className="text-muted-foreground">—</span>
                )}
              </TableCell>
              <TableCell className={CELL_CLASS} data-col-priority="low">{record.request_no}</TableCell>
              <TableCell className={cn(CELL_CLASS, 'text-center')}>
                <PendingBadge record={record} />
              </TableCell>
              <TableCell className={cn(CELL_CLASS, 'text-center')}>
                <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
                  <DrivePill href={record.gdrive_approved || record.gdrive_dis} label={record.gdrive_approved ? 'Approved' : 'Drive'} approved={Boolean(record.gdrive_approved)} />
                  {localCount > 0 ? (
                    <button
                      type="button"
                      className={cn(PILL_BUTTON_CLASSES, 'border-border bg-header text-secondary-foreground hover:text-ink')}
                      title={`Open full page: ${record.local.label}${localCount > 1 ? ` (${localCount} files)` : ''}`}
                      onClick={() =>
                        onOpenFocusRecord
                          ? onOpenFocusRecord(record)
                          : onOpenFile(
                              record.local.files![0].id,
                              record.local.files!.map((file) => file.id),
                            )
                      }
                    >
                      Local{localCount > 1 ? ` · ${localCount}` : ''}
                    </button>
                  ) : !hasDrive && !onOpenFocusRecord ? (
                    <span className="text-muted-foreground" title="No Drive link or local copy for this record">
                      —
                    </span>
                  ) : null}
                  {onOpenFocusRecord && (
                    <button
                      type="button"
                      aria-label={`Open full page for ${record.file_no || record.description || `record ${record.id}`}`}
                      title="Open full page"
                      onClick={() => onOpenFocusRecord(record)}
                      className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground transition-colors hover:bg-card hover:text-primary"
                    >
                      <ArrowUpRight size={14} aria-hidden="true" />
                    </button>
                  )}
                </span>
              </TableCell>
            </TableRow>
          );
        })}
      </TableBody>
    </Table>
  );
}

/**
 * Pending letters table: reference first, then subject, the workflow
 * stage (with any responsible party split out), the age badge and one
 * merged attachments column. LOT lives in the band heading instead of a
 * per-row column, the BS calendar is opt-in, and both calendars are
 * formatted per their own calendar. Read-only: the checkboxes only feed
 * the basket.
 */
function LettersPendingTable({
  letters,
  threads,
  onOpenLetter,
  onOpenFocusLetter,
  selectedLetterIds,
  showBsDate,
  sortOrder,
  onToggleSort,
  onToggleLetter,
  onToggleLetters,
  onNotice,
}: {
  letters: LetterItem[];
  /** Whole-register correspondence threads, keyed by letter id. */
  threads?: Map<number, LetterThread>;
  /** Jump to a chain member in the register's reader. */
  onOpenLetter?: (letterId: number) => void;
  /** Open a pending letter's full-screen studio report page. */
  onOpenFocusLetter?: (letter: LetterItem) => void;
  selectedLetterIds: ReadonlySet<number>;
  showBsDate: boolean;
  sortOrder: 'oldest' | 'newest';
  onToggleSort: () => void;
  onToggleLetter: (id: number, checked: boolean) => void;
  onToggleLetters: (ids: number[], checked: boolean) => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
}) {
  const picked = letters.filter((letter) => selectedLetterIds.has(letter.id)).length;
  const allPicked = letters.length > 0 && picked === letters.length;
  const [openThreads, setOpenThreads] = useState<ReadonlySet<number>>(new Set());
  const toggleThread = (id: number) =>
    setOpenThreads((current) => {
      const next = new Set(current);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  const colCount = showBsDate ? 8 : 7;
  return (
    <Table wrapperClassName="overflow-visible" className="w-full border-collapse text-sm">
      <colgroup>
        {proportionalWidths([36, 100, ...(showBsDate ? [100] : []), 190, 340, 140, 110, 150]).map(
          (width, index) => (
            <col
              key={index}
              style={{ width }}
              data-col-priority={
                [undefined, 'mid', ...(showBsDate ? ['low'] : []), undefined, undefined, 'mid', undefined, undefined][index]
              }
            />
          ),
        )}
      </colgroup>
      <TableHeader>
        <TableRow className="hover:bg-transparent">
          <TableHead
            className={cn(COL_HEAD_CLASS, 'w-9 text-center')}
            aria-label="Select section"
            title="Select every letter in this section"
          >
            <Checkbox
              aria-label="Select every letter in this section"
              checked={allPicked ? true : picked > 0 ? 'indeterminate' : false}
              onCheckedChange={(checked) =>
                onToggleLetters(
                  letters.map((letter) => letter.id),
                  checked === true,
                )
              }
            />
          </TableHead>
          <TableHead className={cn(COL_HEAD_CLASS, 'text-center')} data-col-priority="mid">Date AD</TableHead>
          {showBsDate && (
            <TableHead className={cn(COL_HEAD_CLASS, 'text-center')} data-col-priority="low">Date BS</TableHead>
          )}
          <TableHead className={COL_HEAD_CLASS}>Letter No</TableHead>
          <TableHead className={COL_HEAD_CLASS}>Subject</TableHead>
          <TableHead className={COL_HEAD_CLASS} data-col-priority="mid">Status</TableHead>
          <SortableAgeHead label="Pending" sortOrder={sortOrder} onToggleSort={onToggleSort} />
          <TableHead className={cn(COL_HEAD_CLASS, 'text-center')}>Files</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {letters.map((letter) => {
          const thread = threads?.get(letter.id);
          const chain = thread && thread.letters.length > 1 ? thread.letters : null;
          const open = chain !== null && openThreads.has(letter.id);
          const pendingInChain = chain?.filter((member) => member.pending).length ?? 0;
          return (
          <Fragment key={letter.id}>
          <TableRow
            data-row
            className={cn(
              ROW_CLASS,
              selectedLetterIds.has(letter.id) &&
                'odd:bg-accent even:bg-accent shadow-[inset_3px_0_0_var(--accent-blue)]',
            )}
            aria-selected={selectedLetterIds.has(letter.id)}
            aria-label={`Select letter ${letter.letter_no || letter.subject || letter.id} for the basket`}
            tabIndex={0}
            onClick={(event) => {
              if (isInteractiveTarget(event.target)) return;
              onToggleLetter(letter.id, !selectedLetterIds.has(letter.id));
            }}
            onDoubleClick={() => onOpenFocusLetter?.(letter)}
            onKeyDown={(event) =>
              activateRowOnKeyboard(event, () =>
                onToggleLetter(letter.id, !selectedLetterIds.has(letter.id)),
              )
            }
          >
            <TableCell className={cn(CELL_CLASS, 'w-9 text-center')}>
              <Checkbox
                aria-label={`Select letter ${letter.letter_no || letter.subject} for the basket`}
                checked={selectedLetterIds.has(letter.id)}
                onCheckedChange={(checked) => onToggleLetter(letter.id, checked === true)}
              />
            </TableCell>
                    <TableCell
                      className={cn(CELL_CLASS, 'text-center')}
                      data-col-priority="mid"
                      title={`Date AD: ${letter.date_ad}`}
                    >
                      {formatDisplayDate(letter.date_ad)}
                    </TableCell>
            {showBsDate && (
              <TableCell
                className={cn(CELL_CLASS, 'text-center')}
                data-col-priority="low"
                title={`Date BS: ${letter.date_bs}`}
              >
                {letter.date_bs || '—'}
              </TableCell>
            )}
            <TableCell className={cn(CELL_CLASS, 'font-semibold')} title={letter.letter_no}>
              {letter.letter_no}
            </TableCell>
            <TableCell className={cn(CELL_CLASS, 'break-words whitespace-normal')} title={letter.subject}>
              <span className="flex items-start gap-2">
                <span className="min-w-0 flex-1">{letter.subject}</span>
                {chain && (
                  <button
                    type="button"
                    aria-expanded={open}
                    onClick={() => toggleThread(letter.id)}
                    title={
                      open
                        ? 'Hide the correspondence thread'
                        : `Show all ${chain.length} letters in this correspondence (${pendingInChain} still pending)`
                    }
                    className={cn(
                      'inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-semibold transition-colors',
                      open
                        ? 'border-[var(--pill-blue-border)] bg-link-blue text-accent-blue'
                        : pendingInChain > 0
                          ? 'border-[var(--pill-red-border)] bg-danger-bg text-accent-red hover:border-accent-red'
                          : 'border-border bg-card text-secondary-foreground hover:border-faint hover:text-ink',
                    )}
                  >
                    <MessageSquare size={12} aria-hidden="true" />
                    Thread · {chain.length}
                    {open ? (
                      <ChevronDown size={12} aria-hidden="true" />
                    ) : (
                      <ChevronRight size={12} aria-hidden="true" />
                    )}
                  </button>
                )}
              </span>
            </TableCell>
            <TableCell className={CELL_CLASS} data-col-priority="mid">
              <StatusText raw={letter.status_raw || letter.status} />
            </TableCell>
            <TableCell className={cn(CELL_CLASS, 'text-center')}>
              {letter.pending_badge && letter.pending_days >= 0 ? (
                <span
                  className={pendingAgeClass(letter.is_stale)}
                  title={`Pending ${formatDuration(letter.pending_days)} since ${letter.date_ad}${letter.is_stale ? ' · stale' : ''}`}
                >
                  {formatDuration(letter.pending_days)}
                </span>
              ) : (
                <span className="text-muted-foreground">—</span>
              )}
            </TableCell>
            <TableCell className={cn(CELL_CLASS, 'text-center')}>
              <span className="inline-flex flex-wrap items-center justify-center gap-1.5">
                <DrivePill href={letter.drive_link} label="Drive" />
                {letter.local.view_url ? (
                  <button
                    type="button"
                    className={cn(PILL_BUTTON_CLASSES, 'border-border bg-header text-secondary-foreground hover:text-ink')}
                    title={`Open full page: ${letter.local.label}`}
                    onClick={() =>
                      onOpenFocusLetter
                        ? onOpenFocusLetter(letter)
                        : void openLocalResource(letter.local.view_url, (message) =>
                            onNotice(message, 'error'),
                          )
                    }
                  >
                    Local
                  </button>
                ) : letter.local.available ? (
                  <span
                    className={cn(PILL_BUTTON_CLASSES, 'border-border bg-header text-secondary-foreground cursor-default')}
                    title={`Local bundle folder: ${letter.local.label}`}
                  >
                    Files
                  </span>
                ) : !letter.drive_link && !onOpenFocusLetter ? (
                  <span className="text-muted-foreground" title="No Drive link or local copy for this letter">
                    —
                  </span>
                ) : null}
                {onOpenFocusLetter && (
                  <button
                    type="button"
                    aria-label={`Open full page for ${letter.letter_no || letter.subject || `letter ${letter.id}`}`}
                    title="Open full page"
                    onClick={() => onOpenFocusLetter(letter)}
                    className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground transition-colors hover:bg-card hover:text-primary"
                  >
                    <ArrowUpRight size={14} aria-hidden="true" />
                  </button>
                )}
              </span>
            </TableCell>
          </TableRow>
          {open && chain && (
            <TableRow className="hover:bg-transparent">
              <TableCell
                colSpan={colCount}
                className="border-b border-row-border bg-muted/70 px-3 pt-1.5 pb-2.5"
              >
                <div className="mb-1 flex items-baseline gap-1.5 text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase">
                  <span>Correspondence thread</span>
                  <span aria-hidden="true">·</span>
                  <span className="font-normal tracking-normal normal-case">
                    {chain.length} letters · {pendingInChain} still pending · newest first
                  </span>
                </div>
                <ol className="m-0 flex list-none flex-col gap-0.5 p-0">
                  {chain.map((member) => {
                    const self = member.id === letter.id;
                    const stage = splitStatus(member.status_raw || member.status).stage;
                    return (
                      <li key={member.id} className="min-w-0">
                        <button
                          type="button"
                          onClick={() =>
                            onOpenFocusLetter ? onOpenFocusLetter(member) : onOpenLetter?.(member.id)
                          }
                          disabled={!onOpenFocusLetter && !onOpenLetter}
                          title={
                            onOpenFocusLetter || onOpenLetter
                              ? `Open ${member.letter_no || 'this letter'}`
                              : undefined
                          }
                          className={cn(
                            'flex w-full min-w-0 items-baseline gap-2 rounded-[8px] px-1.5 py-1 text-left text-[12px] transition-colors',
                            onOpenFocusLetter || onOpenLetter ? 'cursor-pointer hover:bg-card' : 'cursor-default',
                            self && 'bg-card',
                          )}
                        >
                          <span className="w-[84px] shrink-0 tabular-nums text-faint">
                            {formatDisplayDate(member.date_ad)}
                          </span>
                          <span
                            className={cn(
                              'w-[112px] shrink-0 truncate font-semibold',
                              self ? 'text-accent-blue' : 'text-ink',
                            )}
                            title={member.letter_no}
                          >
                            {member.letter_no || `Row ${member.row_number}`}
                          </span>
                          <span className="w-[26px] shrink-0 text-faint">
                            {member.direction
                              ? member.direction.toLowerCase().startsWith('in')
                                ? 'In'
                                : 'Out'
                              : '—'}
                          </span>
                          <span
                            className={cn(
                              'w-[92px] shrink-0 truncate',
                              member.pending ? 'text-secondary-foreground' : 'text-faint',
                            )}
                          >
                            {member.pending && member.pending_days >= 0
                              ? `${formatDuration(member.pending_days)} pending`
                              : stage || '—'}
                          </span>
                          {member.is_stale && (
                            <span
                              className="shrink-0 rounded-full bg-danger-bg px-1.5 py-px text-[9.5px] font-semibold text-accent-red"
                              title={`Stale: pending ${formatDuration(member.pending_days)}`}
                            >
                              stale
                            </span>
                          )}
                          <span className="min-w-0 flex-1 truncate text-secondary-foreground">
                            {member.subject || '(no subject)'}
                          </span>
                          {self && (
                            <span className="shrink-0 text-[10px] font-semibold tracking-wide text-accent-blue uppercase">
                              this row
                            </span>
                          )}
                        </button>
                      </li>
                    );
                  })}
                </ol>
              </TableCell>
            </TableRow>
          )}
          </Fragment>
          );
        })}
      </TableBody>
    </Table>
  );
}
