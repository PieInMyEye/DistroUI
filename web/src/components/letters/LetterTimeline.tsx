import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  ChevronDown,
  ChevronRight,
  Link2,
  Loader2,
  MessageSquare,
} from 'lucide-react';
import type { LetterItem } from '../../types';
import { cn } from '../../lib/utils';
import { formatDuration, splitStatus } from '../../lib/format';
import {
  connectionLabel,
  dayStamp,
  groupLettersByMonth,
  groupLettersByParty,
  letterParty,
  type LetterThread,
} from '../../lib/letterThreads';
import { Checkbox } from '../ui/checkbox';

export type LetterGroupMode = 'party' | 'month';

export interface LetterTimelineProps {
  letters: LetterItem[];
  loading: boolean;
  selectedId: number | null;
  onSelect: (letter: LetterItem) => void;
  /** Warm a letter's trace before the click lands (hover / keyboard step). */
  onPrefetch?: (letterId: number) => void;
  onOpenLocal: (url: string) => void;
  /** Open the letter's full-screen studio report page. */
  onOpenFocus?: (letter: LetterItem) => void;
  threads: ReadonlyMap<number, LetterThread>;
  groupBy?: LetterGroupMode;
  basketIds?: ReadonlySet<number>;
  onToggleBasket?: (letter: LetterItem) => void;
  /** Row id attribute prefix, so the workspace can scroll a deep link into view. */
  rowIdPrefix?: string;
}

/** Rows drawn before "show more" (the timeline's own virtual window). */
const ROW_PAGE = 250;
/** Thread members listed inline before the panel stops and counts the rest. */
const THREAD_PAGE = 20;

const RAIL_DOT_SELECTED = 'border-primary bg-primary';
const RAIL_DOT_IDLE = 'border-faint bg-card group-hover:border-accent-blue';

/**
 * The register as a timeline: one month band per bucket, one dated row
 * per letter, and the correspondence thread inline behind a chip.
 *
 * A row is a `role="option"` element rather than a button so the Drive
 * link, the download and the basket checkbox can live inside it without
 * nesting interactive elements. Date stamps, month bands and thread
 * membership are computed locally from the loaded page — opening a
 * letter, or its thread, never waits for the server.
 */
export default function LetterTimeline({
  letters,
  loading,
  selectedId,
  onSelect,
  onPrefetch,
  onOpenLocal: _onOpenLocal,
  onOpenFocus,
  threads,
  groupBy = 'party',
  basketIds,
  onToggleBasket,
  rowIdPrefix = 'letter-row',
}: LetterTimelineProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const [openThreads, setOpenThreads] = useState<Set<number>>(() => new Set());
  // The register can hold well over a thousand rows; the timeline draws a
  // window of them and grows it on demand (or to follow the selection),
  // so first paint stays fast and a deep link is never off-screen.
  const [rowLimit, setRowLimit] = useState(ROW_PAGE);
  const selectedIndex = useMemo(
    () => letters.findIndex((letter) => letter.id === selectedId),
    [letters, selectedId],
  );
  const windowEnd = Math.max(rowLimit, selectedIndex + 1);
  const visibleLetters = useMemo(
    () => (windowEnd >= letters.length ? letters : letters.slice(0, windowEnd)),
    [letters, windowEnd],
  );
  const groups = useMemo(() => {
    if (groupBy === 'party') {
      return groupLettersByParty(visibleLetters, threads);
    }
    return groupLettersByMonth(visibleLetters).map((g) => ({
      ...g,
      connectedCount: g.letters.filter((letter) => {
        const thread = threads.get(letter.id);
        return (thread ? thread.letters.length > 1 : false) || (letter.in_response_to?.length ?? 0) > 0;
      }).length,
    }));
  }, [visibleLetters, groupBy, threads]);
  const remaining = letters.length - visibleLetters.length;

  // Keep the keyboard/deep-link selection on screen without yanking the
  // list around when the user is reading a different part of it.
  useEffect(() => {
    if (selectedId === null) return;
    const row = scrollRef.current?.querySelector<HTMLElement>(
      `[data-letter-id="${selectedId}"]`,
    );
    row?.scrollIntoView({ block: 'nearest' });
  }, [selectedId]);

  const toggleThread = (letterId: number) => {
    setOpenThreads((current) => {
      const next = new Set(current);
      if (next.has(letterId)) next.delete(letterId);
      else next.add(letterId);
      return next;
    });
  };

  if (letters.length === 0) {
    return (
      <div className="flex h-full flex-col items-center justify-center gap-1 p-8 text-center">
        {loading ? (
          <p className="m-0 flex items-center gap-2 text-xs text-muted-foreground">
            <Loader2 size={14} className="animate-[spin_0.9s_linear_infinite]" aria-hidden="true" />
            Loading the register…
          </p>
        ) : (
          <>
            <p className="m-0 text-sm font-semibold text-secondary-foreground">
              No letters match
            </p>
            <p className="m-0 text-xs text-muted-foreground">
              Try clearing a filter or two — the pending count still applies.
            </p>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      ref={scrollRef}
      className="min-h-0 flex-1 overflow-y-auto [scrollbar-gutter:stable]"
      aria-busy={loading}
    >
      {groups.map((group) => (
        <section key={group.key} aria-label={group.label}>
          <h3 className="sticky top-0 z-[2] m-0 flex items-center gap-2 border-b border-border bg-card/95 px-3 py-1.5 text-[11px] font-semibold tracking-wide text-muted-foreground uppercase backdrop-blur-sm">
            <span className="truncate text-ink">{group.label}</span>
            <span className="rounded-full bg-chip px-1.5 py-px text-[10px] font-semibold tabular-nums text-secondary-foreground">
              {group.letters.length}
            </span>
            {group.connectedCount > 0 && (
              <span className="inline-flex items-center gap-1 rounded-full border border-[var(--pill-blue-border)] bg-link-blue px-1.5 py-px text-[10px] font-semibold normal-case tabular-nums text-accent-blue">
                <Link2 size={12} aria-hidden="true" />
                {group.connectedCount} connected
              </span>
            )}
          </h3>
          <ul className="m-0 list-none p-0" role="listbox" aria-label={`${group.label} letters`}>
            {group.letters.map((letter) => {
              const selected = letter.id === selectedId;
              const stamp = dayStamp(letter.date_ad);
              const thread = threads.get(letter.id);
              const others = thread ? thread.letters.filter((item) => item.id !== letter.id) : [];
              const externalRefs = (letter.in_response_to ?? []).filter(
                (ref) => !others.some((item) => item.letter_no.toLowerCase() === ref.toLowerCase()),
              );
              const hasConnections = others.length > 0 || externalRefs.length > 0;
              const threadOpen = openThreads.has(letter.id);
              const party = letterParty(letter);
              const isIncoming = letter.direction.toLowerCase().startsWith('in');
              return (
                <li key={letter.id} className="relative flex gap-2 pr-2">
                  {/* Date gutter: the timeline's "when". */}
                  <div className="flex w-[54px] shrink-0 flex-col items-end pt-2.5 text-right">
                    <span className="text-[13px] leading-tight font-semibold tabular-nums text-ink">
                      {stamp ? stamp.day : '—'}
                    </span>
                    <span className="text-[9.5px] leading-tight font-semibold tracking-[0.06em] text-faint uppercase">
                      {stamp ? `${stamp.month} ${stamp.year}` : 'no date'}
                    </span>
                  </div>

                  {/* Rail: one dot per letter, one line through the month. */}
                  <div className="relative flex w-4 shrink-0 justify-center" aria-hidden="true">
                    <span className="absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-border" />
                    <span
                      className={cn(
                        'relative z-[1] mt-3.5 size-2.5 shrink-0 rounded-full border-2 transition-colors',
                        selected ? RAIL_DOT_SELECTED : RAIL_DOT_IDLE,
                      )}
                    />
                  </div>

                  {/* The letter itself. */}
                  <div
                    role="option"
                    aria-selected={selected}
                    aria-label={`${letter.letter_no || `Row ${letter.row_number}`} — ${letter.subject}`}
                    tabIndex={0}
                    data-letter-id={letter.id}
                    id={`${rowIdPrefix}-${letter.id}`}
                    onMouseEnter={() => onPrefetch?.(letter.id)}
                    onFocus={() => onPrefetch?.(letter.id)}
                    onClick={() => onSelect(letter)}
                    onDoubleClick={() => onOpenFocus?.(letter)}
                    onKeyDown={(event) => {
                      // Arrow stepping is the workspace's (one handler for
                      // both lenses); Enter/Space is this row's own.
                      if (event.key !== 'Enter' && event.key !== ' ') return;
                      event.preventDefault();
                      onSelect(letter);
                    }}
                    className={cn(
                      'group my-0.5 min-w-0 flex-1 cursor-pointer rounded-lg border border-transparent px-2.5 py-2 transition-colors outline-offset-1',
                      'hover:border-border hover:bg-header focus-visible:outline-2 focus-visible:outline-[var(--focus-ring)]',
                      selected &&
                        'border-[var(--pill-blue-border)] bg-link-blue shadow-[inset_3px_0_0_var(--accent-blue)] hover:bg-link-blue',
                      '[content-visibility:auto] [contain-intrinsic-size:auto_72px]',
                    )}
                  >
                    <div className="flex min-w-0 items-center gap-2">
                      <span className="min-w-0 flex-1 truncate text-[12.5px] leading-5 font-semibold text-ink">
                        {letter.letter_no || `Row ${letter.row_number}`}
                      </span>
                      <span className="shrink-0 text-right">
                        {letter.pending && letter.pending_days >= 0 ? (
                          <span
                            className={cn(
                              'inline-flex items-center rounded-full px-2 py-px text-[10.5px] font-semibold tabular-nums whitespace-nowrap',
                              letter.is_stale
                                ? 'bg-danger-bg text-accent-red'
                                : 'bg-folder-amber text-accent-amber',
                            )}
                            title={letter.status_raw || letter.status}
                          >
                            Pending · {formatDuration(letter.pending_days)}
                          </span>
                        ) : (
                          <span
                            className="text-[11px] font-semibold text-muted-foreground whitespace-nowrap"
                            title={letter.status_raw || letter.status}
                          >
                            {splitStatus(letter.status_raw || letter.status).stage || '—'}
                          </span>
                        )}
                      </span>
                    </div>

                    <p className="mt-0.5 mb-0 line-clamp-2 text-[12.5px] leading-snug text-secondary-foreground">
                      {letter.subject || '(no subject)'}
                    </p>

                    <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-1 text-[10.5px] text-muted-foreground">
                      <span className="rounded-[4px] bg-header px-1 py-px font-semibold text-secondary-foreground">
                        {letter.direction ? (isIncoming ? 'In' : 'Out') : '—'}
                      </span>
                      {groupBy === 'month' && party && (
                        <span className="font-semibold text-secondary-foreground">{party}</span>
                      )}

                      {hasConnections && (
                        <button
                          type="button"
                          aria-expanded={threadOpen}
                          onClick={(event) => {
                            event.stopPropagation();
                            toggleThread(letter.id);
                          }}
                          title={
                            threadOpen
                              ? 'Hide connections'
                              : others.length > 0
                                ? `Show ${others.length} connected letter${others.length === 1 ? '' : 's'}`
                                : `Referenced: ${externalRefs.join(', ')}`
                          }
                          className={cn(
                            'inline-flex cursor-pointer items-center gap-1 rounded-full border px-1.5 py-px text-[10px] font-semibold transition-colors',
                            threadOpen
                              ? 'border-[var(--pill-blue-border)] bg-link-blue text-accent-blue'
                              : 'border-[var(--pill-blue-border)] bg-link-blue/60 text-accent-blue hover:bg-link-blue',
                          )}
                        >
                          <MessageSquare size={12} aria-hidden="true" />
                          {others.length > 0
                            ? `Thread · ${others.length + 1}`
                            : `Ref · ${externalRefs[0]}`}
                          {threadOpen ? (
                            <ChevronDown size={12} aria-hidden="true" />
                          ) : (
                            <ChevronRight size={12} aria-hidden="true" />
                          )}
                        </button>
                      )}

                      <span
                        className="ml-auto flex items-center gap-1.5"
                        onClick={(event) => event.stopPropagation()}
                      >
                        {onOpenFocus && (
                          <button
                            type="button"
                            aria-label={`Open full page for ${letter.letter_no || `letter ${letter.id}`}`}
                            title="Open full page"
                            onMouseEnter={() => onPrefetch?.(letter.id)}
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenFocus(letter);
                            }}
                            className="inline-flex size-6 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-muted-foreground transition-colors hover:bg-card hover:text-primary"
                          >
                            <ArrowUpRight size={14} aria-hidden="true" />
                          </button>
                        )}
                        {onToggleBasket && (
                          <span className="inline-flex opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100 has-[[data-state=checked]]:opacity-100 pointer-coarse:opacity-100">
                            <Checkbox
                              aria-label={`Add letter ${letter.letter_no} to the basket`}
                              checked={basketIds?.has(letter.id) ?? false}
                              onClick={(event) => event.stopPropagation()}
                              onCheckedChange={() => onToggleBasket(letter)}
                              title={basketIds?.has(letter.id) ? 'Remove from basket' : 'Add to basket'}
                            />
                          </span>
                        )}
                      </span>
                    </div>

                    {threadOpen && hasConnections && (
                      <div className="mt-2 rounded-lg border border-border bg-card p-1.5">
                        <p className="m-0 px-1 pb-1 text-[10px] font-semibold tracking-wide text-faint uppercase">
                          Connections · newest first
                        </p>
                        {others.length > 0 && (
                          <ul className="m-0 list-none p-0">
                            {others.slice(0, THREAD_PAGE).map((related) => (
                              <li key={related.id}>
                                <button
                                  type="button"
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onSelect(related);
                                  }}
                                  className="flex w-full cursor-pointer items-baseline gap-1.5 rounded-md border-0 bg-transparent px-1.5 py-1 text-left text-[11.5px] text-foreground hover:bg-header"
                                  title={`${related.date_ad || 'No date'} · ${letterParty(related)} · ${related.subject}`}
                                >
                                  <span className="shrink-0 rounded bg-chip px-1 py-px text-[9.5px] font-semibold text-secondary-foreground">
                                    {connectionLabel(letter, related)}
                                  </span>
                                  <span className="shrink-0 font-semibold">{related.letter_no}</span>
                                  <span className="shrink-0 text-[10.5px] text-accent-blue">
                                    {letterParty(related)}
                                  </span>
                                  <span className="min-w-0 flex-1 truncate text-muted-foreground">
                                    {related.subject}
                                  </span>
                                  <span className="shrink-0 tabular-nums text-[10.5px] text-faint">
                                    {related.date_ad || 'No date'}
                                  </span>
                                </button>
                              </li>
                            ))}
                          </ul>
                        )}
                        {externalRefs.length > 0 && (
                          <p className="m-0 px-1.5 pt-1 text-[10.5px] text-muted-foreground">
                            References: {externalRefs.join(', ')}
                          </p>
                        )}
                        {others.length > THREAD_PAGE && (
                          <p className="m-0 px-1.5 pt-1 text-[10.5px] text-muted-foreground">
                            … and {(others.length - THREAD_PAGE).toLocaleString()} more in this
                            chain — filter the register by the letter number to see them all.
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </section>
      ))}
      {remaining > 0 && (
        <div className="flex justify-center px-3 py-3">
          <button
            type="button"
            onClick={() => setRowLimit(windowEnd + ROW_PAGE)}
            className="cursor-pointer rounded-full border border-border bg-card px-3 py-1 text-[11.5px] font-semibold text-secondary-foreground transition-colors hover:border-faint hover:text-ink"
          >
            Show {Math.min(ROW_PAGE, remaining).toLocaleString()} more ·{' '}
            {remaining.toLocaleString()} older letter{remaining === 1 ? '' : 's'} left
          </button>
        </div>
      )}
    </div>
  );
}
