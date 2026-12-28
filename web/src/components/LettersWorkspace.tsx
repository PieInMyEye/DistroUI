import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
} from 'react';
import { FileSearch, Layers, ListTree, X } from 'lucide-react';
import { getLetterLocalBrowse, getLetterTrace, prefetchLetterTrace } from '../api';
import type { LetterItem, LetterLocalBrowse, LetterTrace, Meta } from '../types';
import { openLocalResource } from '../local';
import { letterBasketItem, type BasketItem } from '../basket';
import { buildLetterThreads } from '../lib/letterThreads';
import { cn } from '../lib/utils';
import { capitalize } from '../lib/format';
import { chipClass } from '../lib/filterChips';
import { usePersistedBool, usePersistedString } from '../lib/persisted';
import { LetterDetail } from './letters/LetterDetail';
import LetterTimeline, { type LetterGroupMode } from './letters/LetterTimeline';
import {
  activeFilterChips,
  structuralFilterCount,
  useLetterLog,
} from './letters/useLetterLog';
import { PaneSplitter } from './Splitter';
import { PaneBar, PaneRail } from './PaneBar';
import { WorkspaceToolbar } from './WorkspaceToolbar';
import ViewSkeleton from './ViewSkeleton';
import ViewError from './ViewError';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { SearchInput } from './SearchInput';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from './ui/select';

/* The PDF-content lens is a whole workspace of its own (its own query,
   preview and text pane); it rides in lazily so opening Letters stays
   light for the people who never use it. */
const LetterSearchView = lazy(() => import('./LetterSearchView'));

/** The two lenses of the letters workspace: the register, and PDF text. */
export type LettersLens = 'timeline' | 'documents';

const LENSES: readonly LettersLens[] = ['timeline', 'documents'];
const GROUP_MODES: readonly LetterGroupMode[] = ['party', 'month'];

/** A deep link into the workspace (a Pending row, a PDF hit, a file report). */
export interface LettersSeed {
  /** Filter text to apply (letter number, subject words, reference…). */
  text?: string;
  /** Sheet to pin while filtering. */
  sheet?: string;
  /** Snapshot id to select, overriding any filter that would hide it. */
  id?: number;
  /** Lens to open. */
  lens?: LettersLens;
  nonce: number;
}

interface LettersWorkspaceProps {
  meta: Meta;
  refreshNonce: number;
  seed?: LettersSeed;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
  /** Open the letter's full-screen studio report page. */
  onOpenFocus?: (letter: LetterItem) => void;
  detailWidth: number;
  onDetailWidthChange: (width: number) => void;
  basketLetterIds?: ReadonlySet<number>;
  onToggleBasket?: (item: BasketItem) => void;
  onAddItems?: (items: BasketItem[]) => void;
}

const DIRECTIONS = [
  { value: '', label: 'All directions' },
  { value: 'incoming', label: 'Incoming' },
  { value: 'outgoing', label: 'Outgoing' },
] as const;

const LOTS = ['LOT-1', 'LOT-2', 'BGC'] as const;

/** Radix Select rejects empty-string items; '' (all) maps to this value. */
const ALL = 'all';

/**
 * The letters workspace: **one** view for browsing, filtering, reading
 * and searching the register.
 *
 * Two lenses share one filter model and one selection, and the lens
 * switch is two icons rather than a tab bar, because the register is the
 * destination and PDF text is the occasional detour:
 *
 * - **Timeline** (the default) reads the register as dated months with
 *   one row per letter and its correspondence thread inline, so a reply
 *   and the letter it answers are never two different views apart.
 * - **PDF search** is the OCR search over the letters' PDFs, kept
 *   mounted once opened so switching back to it never re-queries.
 *
 * The page header is a single row (title, counts, search, filters, lens
 * icons). Each pane below owns a 32px bar: the timeline's bar hides the
 * list and raises or drops the reader, and the reader's bar is left to the
 * letter itself. A hidden pane collapses to a rail that can bring it back.
 * The reader
 * (details, thread history, PDF, download, basket) follows the selected
 * row. Filters, selection, pane widths and the lens survive tab switches
 * and reloads; arrow keys walk the register without leaving the keyboard,
 * and hovering a row warms its trace so clicking never waits.
 */
export default function LettersWorkspace({
  meta,
  refreshNonce,
  seed,
  onNotice,
  onOpenFocus,
  detailWidth,
  onDetailWidthChange,
  basketLetterIds,
  onToggleBasket,
  onAddItems,
}: LettersWorkspaceProps) {
  const [lens, setLens] = usePersistedString<LettersLens>(
    'ed-letters-lens',
    'timeline',
    LENSES,
  );
  const [documentsMounted, setDocumentsMounted] = useState(lens === 'documents');
  const [listOpen, setListOpen] = usePersistedBool('ed-letters-list-open', true);
  const [detailOpen, setDetailOpen] = usePersistedBool('ed-letters-detail-open', true);
  const [groupBy, setGroupBy] = usePersistedString<LetterGroupMode>(
    'ed-letters-group-by',
    'party',
    GROUP_MODES,
  );

  const log = useLetterLog({ refreshNonce, onNotice });
  const {
    filters,
    setFilter,
    clearFilter,
    clearFilters,
    items,
    total,
    loading,
    error: lettersError,
    retry: retryLetters,
    summary,
  } = log;

  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [trace, setTrace] = useState<LetterTrace | null>(null);
  // Bundle listings are per letter: remember whose listing this is so a
  // slow request can never paint the previous letter's folder.
  const [browseState, setBrowseState] = useState<{
    letterId: number;
    listing: LetterLocalBrowse;
  } | null>(null);
  const [traceLoading, setTraceLoading] = useState(false);
  /** A deep link's target: hold auto-selection until its page has loaded. */
  const [pendingSelectId, setPendingSelectId] = useState<number | null>(null);

  const notifyRef = useRef(onNotice);
  notifyRef.current = onNotice;
  // Mirror of `pendingSelectId` for the trace request's error path, which
  // must not re-run whenever the guard clears itself.
  const pendingRef = useRef<number | null>(null);
  pendingRef.current = pendingSelectId;

  useEffect(() => {
    if (lens === 'documents') setDocumentsMounted(true);
  }, [lens]);

  /* Deep links ---------------------------------------------------------- */

  useEffect(() => {
    if (!seed || seed.nonce === 0) return;
    if (seed.lens) setLens(seed.lens);
    if (seed.id !== undefined) {
      // Opening one specific letter wins over any filter hiding it.
      setPendingSelectId(seed.id);
      setSelectedId(seed.id);
      clearFilters();
      setFilter('text', '');
    }
    if (seed.text !== undefined) {
      setFilter('text', seed.text);
      setFilter('sheet', seed.sheet ?? '');
    }
  }, [seed, setLens, setFilter, clearFilters]);

  /* Selection ------------------------------------------------------------ */

  // Keep the selection inside the result set once a request settles; a
  // pending deep link waits for the page that contains its letter.
  useEffect(() => {
    if (loading) return;
    if (selectedId !== null && items.some((letter) => letter.id === selectedId)) {
      if (pendingSelectId === selectedId) setPendingSelectId(null);
      return;
    }
    if (pendingSelectId !== null) return;
    setSelectedId(items[0]?.id ?? null);
  }, [items, loading, selectedId, pendingSelectId]);

  useEffect(() => {
    if (selectedId === null) {
      setTrace(null);
      setBrowseState(null);
      return;
    }
    let cancelled = false;
    setTraceLoading(true);
    getLetterTrace(selectedId)
      .then((next) => {
        if (cancelled) return;
        setTrace(next);
        if (next.letter.local.kind === 'folder') {
          return getLetterLocalBrowse(selectedId).then((listing) => {
            if (!cancelled) setBrowseState({ letterId: selectedId, listing });
          });
        }
        setBrowseState(null);
        return undefined;
      })
      .catch((error: unknown) => {
        if (cancelled) return;
        // The row this deep link pointed at is gone: fall back to the
        // register's own first row instead of holding the selection open.
        if (pendingRef.current === selectedId) setPendingSelectId(null);
        notifyRef.current(
          error instanceof Error ? error.message : 'Could not load the letter trace.',
          'error',
        );
      })
      .finally(() => {
        if (!cancelled) setTraceLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [selectedId, refreshNonce]);

  /* Keyboard: walk the register ------------------------------------------ */

  useEffect(() => {
    if (lens === 'documents') return;
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (event.ctrlKey || event.metaKey || event.altKey) return;
      if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp') return;
      if (items.length === 0) return;
      event.preventDefault();
      const index = items.findIndex((letter) => letter.id === selectedId);
      const delta = event.key === 'ArrowDown' ? 1 : -1;
      const nextIndex =
        index < 0 ? 0 : Math.min(items.length - 1, Math.max(0, index + delta));
      const next = items[nextIndex];
      if (next && next.id !== selectedId) {
        setSelectedId(next.id);
        prefetchLetterTrace(next.id);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lens, items, selectedId]);

  /* Derived -------------------------------------------------------------- */

  const threads = useMemo(() => buildLetterThreads(items), [items]);
  const selectedLetter = useMemo(() => {
    const fromItems = items.find((letter) => letter.id === selectedId) ?? null;
    if (trace && trace.letter.id === selectedId) return trace.letter;
    return fromItems;
  }, [items, selectedId, trace]);
  const activeTrace = trace && trace.letter.id === selectedId ? trace : null;
  const browse =
    browseState && browseState.letterId === selectedId ? browseState.listing : null;
  const threadCount = selectedLetter ? (threads.get(selectedLetter.id)?.letters.length ?? 1) : 0;

  const sheets = meta.letters_sheets?.length ? meta.letters_sheets : (summary?.sheets ?? []);
  const statusOptions = summary ? Object.keys(summary.by_status).sort() : [];
  const chips = activeFilterChips(filters);
  const filterCount = structuralFilterCount(filters);

  const selectLetter = useCallback(
    (letter: LetterItem) => {
      setSelectedId(letter.id);
      // Choosing a letter is a request to see it: a reader the user had
      // dismissed comes back instead of silently swallowing the click.
      setDetailOpen(true);
    },
    [setDetailOpen],
  );

  const openLocal = useCallback(
    (url: string) => {
      void openLocalResource(url, (message) => notifyRef.current(message, 'error'));
    },
    [],
  );

  /* PDF search hit -> the register row that carries the same letter no. */
  const openFromDocumentSearch = useCallback(
    (letterNo: string) => {
      setFilter('text', letterNo);
      setFilter('sheet', '');
      setLens('timeline');
    },
    [setFilter, setLens],
  );

  const splitOpen = lens !== 'documents';

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col gap-1.5">
      <WorkspaceToolbar
        title="Letters"
        meta={
          <span className="flex flex-wrap items-center gap-x-1.5">
            <span>
              {loading
                ? 'Loading the register…'
                : summary && total !== summary.total
                  ? `${total.toLocaleString()} of ${summary.total.toLocaleString()} letters`
                  : `${total.toLocaleString()} letter${total === 1 ? '' : 's'}`}
            </span>
            {summary && summary.pending > 0 && (
              <button
                type="button"
                onClick={() => setFilter('pendingOnly', !filters.pendingOnly)}
                aria-pressed={filters.pendingOnly}
                title={
                  filters.pendingOnly
                    ? 'Show every letter again'
                    : `Show only the ${summary.pending} letters still pending`
                }
                className="cursor-pointer rounded-full border-0 bg-transparent px-1 py-px text-[11.5px] font-semibold text-accent-red hover:bg-header"
              >
                {summary.pending} pending
                {summary.stale > 0 ? ` · ${summary.stale} stale (≥${meta.stale_days} d)` : ''}
              </button>
            )}
          </span>
        }
        count={filterCount}
        search={
          <SearchInput
            value={filters.text}
            onChange={(value) => setFilter('text', value)}
            loading={loading}
            placeholder="Filter these letters — letter no, subject, sender, recipient, tags, remarks…"
            ariaLabel="Filter these letters"
            clearLabel="Clear the letter filter"
            className="flex-1"
          />
        }
          filters={
            <>
              <label className="flex min-w-[172px] flex-col gap-1 text-[11.5px] font-semibold text-muted-foreground">
                Sheet
                <Select
                  value={filters.sheet || ALL}
                  onValueChange={(value) => setFilter('sheet', value === ALL ? '' : value)}
                >
                  <SelectTrigger className="w-full" aria-label="Sheet">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All sheets</SelectItem>
                    {sheets.map((name) => {
                      const count = summary?.by_sheet[name] ?? 0;
                      return (
                        <SelectItem key={name} value={name}>
                          {name}
                          {count > 0 ? ` (${count})` : ''}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </label>

              <label className="flex min-w-[172px] flex-col gap-1 text-[11.5px] font-semibold text-muted-foreground">
                Direction
                <Select
                  value={filters.direction || ALL}
                  onValueChange={(value) => setFilter('direction', value === ALL ? '' : value)}
                >
                  <SelectTrigger className="w-full" aria-label="Direction">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {DIRECTIONS.map((option) => (
                      <SelectItem key={option.label} value={option.value || ALL}>
                        {option.label}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              <label className="flex min-w-[172px] flex-col gap-1 text-[11.5px] font-semibold text-muted-foreground">
                Status
                <Select
                  value={filters.status || ALL}
                  onValueChange={(value) => setFilter('status', value === ALL ? '' : value)}
                >
                  <SelectTrigger className="w-full" aria-label="Status">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All statuses</SelectItem>
                    {statusOptions.map((option) => (
                      <SelectItem key={option} value={option}>
                        {capitalize(option)}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              <label className="flex min-w-[172px] flex-col gap-1 text-[11.5px] font-semibold text-muted-foreground">
                LOT
                <Select
                  value={filters.lot || ALL}
                  onValueChange={(value) => setFilter('lot', value === ALL ? '' : value)}
                >
                  <SelectTrigger className="w-full" aria-label="LOT">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value={ALL}>All LOTs</SelectItem>
                    {LOTS.map((option) => (
                      <SelectItem key={option} value={option}>
                        {option}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </label>

              <div className="mt-1 flex flex-wrap gap-1.5">
                <label className={chipClass(filters.hasLink)}>
                  <Checkbox
                    checked={filters.hasLink}
                    onCheckedChange={(checked) => setFilter('hasLink', checked === true)}
                  />
                  Has Drive link
                </label>
                <label className={chipClass(filters.hasLocal)}>
                  <Checkbox
                    checked={filters.hasLocal}
                    onCheckedChange={(checked) => setFilter('hasLocal', checked === true)}
                  />
                  Has local copy
                </label>
              </div>
            </>
          }
      >
        <span className="hidden text-[11.5px] whitespace-nowrap text-muted-foreground min-[1240px]:inline">
          {loading ? 'Searching…' : `${items.length.toLocaleString()} shown`}
        </span>
        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={items.length === 0}
          title={`Add the ${items.length} letter(s) currently loaded (of ${total.toLocaleString()} matching) to the basket`}
          onClick={() => onAddItems?.(items.map(letterBasketItem))}
        >
          <Layers size={13} aria-hidden="true" />
          Add {items.length} shown
        </Button>

        {/* Lens switch: two icons, no tab bar — the register is the page. */}
        <div
          className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-bar p-[3px]"
          role="group"
          aria-label="Letters lens"
        >
          <button
            type="button"
            aria-pressed={lens === 'timeline'}
            title="Timeline — dated correspondence with threads"
            aria-label="Timeline"
            onClick={() => setLens('timeline')}
            className={cn(
              'inline-flex size-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent transition-colors',
              lens === 'timeline'
                ? 'bg-card text-primary shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-muted-foreground hover:text-ink',
            )}
          >
            <ListTree size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={lens === 'documents'}
            title="Search inside the letter PDFs"
            aria-label="PDF search"
            onClick={() => setLens('documents')}
            className={cn(
              'inline-flex size-6 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent transition-colors',
              lens === 'documents'
                ? 'bg-card text-primary shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                : 'text-muted-foreground hover:text-ink',
            )}
          >
            <FileSearch size={14} aria-hidden="true" />
          </button>
        </div>
      </WorkspaceToolbar>

      {chips.length > 0 && (
        <div className="flex flex-wrap items-center gap-1 px-0.5">
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              onClick={() => clearFilter(chip.key)}
              title={`Remove the ${chip.label} filter`}
              className={cn(chipClass(true), 'gap-1 pr-2')}
            >
              {chip.label}
              <X size={12} aria-hidden="true" />
            </button>
          ))}
          <button
            type="button"
            onClick={clearFilters}
            className="cursor-pointer rounded-md border-0 bg-transparent px-1.5 py-0.5 text-[11.5px] text-accent-blue hover:bg-header"
          >
            Clear all
          </button>
        </div>
      )}

      {lettersError && (
        <ViewError
          message={lettersError}
          onRetry={retryLetters}
          className="shrink-0"
        />
      )}

      {/* Register: timeline + reader, each pane owning its own bar. */}
      <div className={cn('contents', !splitOpen && 'hidden')}>
        <div
          className={cn(
            'grid min-h-0 flex-1 gap-0 max-[960px]:grid-cols-1',
            listOpen && detailOpen
              ? 'grid-cols-[minmax(160px,1fr)_12px_clamp(180px,var(--detail-width,580px),calc(100%-172px))] max-[960px]:grid-rows-[2fr_3fr]'
              : detailOpen
                ? 'grid-cols-[36px_minmax(0,1fr)]'
                : 'grid-cols-[minmax(0,1fr)_36px]',
          )}
          style={{ '--detail-width': `${detailWidth}px` } as CSSProperties}
        >
          {listOpen ? (
            <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[18px] border border-border bg-card">
              <PaneBar
                label={groupBy === 'party' ? 'Parties' : 'Timeline'}
                meta={
                  loading
                    ? 'Loading…'
                    : items.length === total
                      ? groupBy === 'party'
                        ? 'Grouped by party'
                        : 'Newest first'
                      : `${items.length.toLocaleString()} of ${total.toLocaleString()}`
                }
                onCollapse={() => setListOpen(false)}
                collapseDisabled={!detailOpen}
                collapseTitle={
                  detailOpen ? 'Hide the letters list' : 'Show the reader first to hide the list'
                }
              >
                <div
                  className="inline-flex shrink-0 items-center gap-0.5 rounded-full bg-bar p-[2px]"
                  role="group"
                  aria-label="Group letters by"
                >
                  {(['party', 'month'] as const).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      aria-pressed={groupBy === mode}
                      onClick={() => setGroupBy(mode)}
                      className={cn(
                        'cursor-pointer rounded-full border-0 px-2 py-0.5 text-[10.5px] font-semibold transition-colors',
                        groupBy === mode
                          ? 'bg-card text-primary shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                          : 'bg-transparent text-muted-foreground hover:text-ink',
                      )}
                    >
                      {mode === 'party' ? 'Parties' : 'Month'}
                    </button>
                  ))}
                </div>
              </PaneBar>
              <LetterTimeline
                letters={items}
                loading={loading}
                selectedId={selectedId}
                onSelect={selectLetter}
                onPrefetch={prefetchLetterTrace}
                onOpenLocal={openLocal}
                onOpenFocus={onOpenFocus}
                threads={threads}
                groupBy={groupBy}
                basketIds={basketLetterIds}
                onToggleBasket={onToggleBasket ? (letter) => onToggleBasket(letterBasketItem(letter)) : undefined}
              />
            </section>
          ) : (
            <PaneRail
              label="Timeline"
              side="right"
              title="Show the timeline list"
              onExpand={() => setListOpen(true)}
            />
          )}

          {listOpen && detailOpen && (
            <PaneSplitter
              width={detailWidth}
              onResize={onDetailWidthChange}
              className="max-[960px]:hidden"
            />
          )}

          {detailOpen ? (
            <section className="flex min-h-0 min-w-0 flex-col" aria-label="Selected letter details and PDF">
              <LetterDetail
                letter={selectedLetter}
                trace={activeTrace}
                browse={browse}
                onSelect={setSelectedId}
                onOpenLocal={openLocal}
                onOpenFocus={onOpenFocus}
                inBasket={basketLetterIds?.has(selectedLetter?.id ?? -1) ?? false}
                onToggleBasket={
                  onToggleBasket
                    ? (letter) => onToggleBasket(letterBasketItem(letter))
                    : undefined
                }
                paneLabel="Reader"
                threadCount={threadCount}
                traceLoading={traceLoading}
                onCollapse={() => setDetailOpen(false)}
                collapseDisabled={!listOpen}
                collapseTitle={listOpen ? 'Hide the reader' : 'Show the list first to hide the reader'}
              />
            </section>
          ) : (
            <PaneRail
              label="Reader"
              side="left"
              title="Show the reader"
              onExpand={() => setDetailOpen(true)}
            />
          )}
        </div>
      </div>

      {/* PDF-content lens: its own workspace, mounted on first use. */}
      <div className={cn('flex min-h-0 flex-1 flex-col', splitOpen && 'hidden')}>
        {documentsMounted && (
          <Suspense fallback={<ViewSkeleton />}>
            <LetterSearchView
              sheets={sheets}
              onOpenLetter={openFromDocumentSearch}
              onNotice={onNotice}
            />
          </Suspense>
        )}
      </div>
    </div>
  );
}
