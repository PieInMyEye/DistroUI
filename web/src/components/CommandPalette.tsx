import { useEffect, useRef, useState } from 'react';
import {
  Clock,
  CornerDownLeft,
  FileText,
  Loader2,
  PenTool,
  ScanText,
  ScrollText,
  Search,
  X,
} from 'lucide-react';
import * as DialogPrimitive from '@radix-ui/react-dialog';
import { unifiedSearch, type UnifiedSearchHit } from '../api';
import { cn } from '../lib/utils';
import { Dialog, DialogOverlay, DialogPortal, DialogTitle } from './ui/dialog';

interface CommandPaletteProps {
  open: boolean;
  onClose: () => void;
  onOpenRecord: (record: { cfg_index: number; file_no: string }) => void;
  onOpenFile: (fileId: number) => void;
  onOpenLetter?: (letterId: number) => void;
}

const RECENT_KEY = 'ed-recent-searches';
const MAX_RECENT = 6;

const FILTERS = [
  { id: 'all', label: 'All' },
  { id: 'record', label: 'Records' },
  { id: 'letter', label: 'Letters' },
  { id: 'file', label: 'Files' },
  { id: 'ocr', label: 'Letter text' },
] as const;

const KIND_META: Record<UnifiedSearchHit['kind'], { label: string; Icon: typeof FileText }> = {
  record: { label: 'Record', Icon: PenTool },
  letter: { label: 'Letter', Icon: ScrollText },
  file: { label: 'File', Icon: FileText },
  ocr: { label: 'Text match', Icon: ScanText },
};

function readRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.trim() !== '').slice(0, MAX_RECENT)
      : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): string[] {
  const clean = term.trim();
  if (!clean) return readRecentSearches();
  const next = [clean, ...readRecentSearches().filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, MAX_RECENT);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* optional persistence */
  }
  return next;
}

/**
 * Global Ctrl+K / Cmd+K instant search palette backed by `/api/search`
 * across records, letters, files, and letter OCR text.
 */
export default function CommandPalette({
  open,
  onClose,
  onOpenRecord,
  onOpenFile,
  onOpenLetter,
}: CommandPaletteProps) {
  const [query, setQuery] = useState('');
  const [debounced, setDebounced] = useState('');
  const [kind, setKind] = useState<(typeof FILTERS)[number]['id']>('all');
  const [hits, setHits] = useState<UnifiedSearchHit[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [tookMs, setTookMs] = useState<number | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState(0);
  const [recent, setRecent] = useState<string[]>([]);
  const inputRef = useRef<HTMLInputElement>(null);
  const listRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setDebounced('');
    setKind('all');
    setHits([]);
    setCounts({});
    setTookMs(null);
    setError(null);
    setSelected(0);
    setRecent(readRecentSearches());
    requestAnimationFrame(() => inputRef.current?.focus());
  }, [open]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(query.trim()), 90);
    return () => window.clearTimeout(timer);
  }, [query]);

  useEffect(() => {
    if (!open || !debounced) {
      setHits([]);
      setCounts({});
      setTookMs(null);
      setLoading(false);
      setError(null);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    unifiedSearch({ q: debounced, kind, limit: 24 })
      .then((res) => {
        if (cancelled) return;
        setHits(res.items);
        setCounts(res.counts);
        setTookMs(res.tookMs);
        setSelected(0);
      })
      .catch((err) => {
        if (cancelled) return;
        setHits([]);
        setTookMs(null);
        setError(err instanceof Error ? err.message : 'Search failed.');
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, debounced, kind]);

  useEffect(() => {
    const activeEl = listRef.current?.querySelector<HTMLElement>(`[data-hit-idx="${selected}"]`);
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selected]);

  const activate = (hit: UnifiedSearchHit) => {
    if (debounced) setRecent(saveRecentSearch(debounced));
    onClose();
    if (hit.kind === 'record') {
      onOpenRecord({ cfg_index: hit.cfg_index ?? 0, file_no: hit.ref });
    } else if (hit.kind === 'file') {
      onOpenFile(hit.id);
    } else if (onOpenLetter && (hit.kind === 'letter' || hit.kind === 'ocr')) {
      onOpenLetter(hit.letter_id ?? hit.id);
    }
  };

  const applyRecent = (term: string) => {
    setQuery(term);
    setDebounced(term);
    inputRef.current?.focus();
  };

  const removeRecent = (term: string) => {
    const next = recent.filter((item) => item !== term);
    setRecent(next);
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* optional persistence */
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogPortal>
        <DialogOverlay className="bg-black/45" />
        <DialogPrimitive.Content
          aria-label="Search documents"
          onKeyDown={(e) => {
            if (e.key === 'Tab' && !e.ctrlKey && !e.metaKey && !e.altKey) {
              e.preventDefault();
              const idx = FILTERS.findIndex((f) => f.id === kind);
              const nextIdx = (idx + (e.shiftKey ? -1 : 1) + FILTERS.length) % FILTERS.length;
              setKind(FILTERS[nextIdx].id);
            } else if (e.key === 'ArrowDown' && hits.length > 0) {
              e.preventDefault();
              setSelected((i) => Math.min(hits.length - 1, i + 1));
            } else if (e.key === 'ArrowUp' && hits.length > 0) {
              e.preventDefault();
              setSelected((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && hits[selected]) {
              e.preventDefault();
              activate(hits[selected]);
            }
          }}
          className="fixed top-[12vh] left-1/2 z-50 flex w-[min(660px,94vw)] -translate-x-1/2 flex-col overflow-hidden rounded-[14px] border border-border bg-card shadow-[var(--elev-raised)] outline-none"
        >
          <DialogTitle className="sr-only">Search all documents</DialogTitle>
          <div className="flex items-center gap-2.5 border-b border-border px-3.5 py-2.5">
            {loading ? (
              <Loader2
                size={16}
                className="shrink-0 animate-[spin_0.9s_linear_infinite] text-accent-blue"
                aria-hidden="true"
              />
            ) : (
              <Search size={16} className="shrink-0 text-faint" aria-hidden="true" />
            )}
            <input
              ref={inputRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search drawings, documents, materials, letters, files, or text…"
              aria-label="Search all documents"
              className="w-full border-0 bg-transparent text-[14px] text-ink outline-none placeholder:text-faint"
            />
            {query && (
              <button
                type="button"
                aria-label="Clear search"
                onClick={() => {
                  setQuery('');
                  setDebounced('');
                  inputRef.current?.focus();
                }}
                className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted-foreground transition-colors hover:bg-muted hover:text-ink"
              >
                <X size={14} aria-hidden="true" />
              </button>
            )}
            <kbd className="shrink-0 rounded-[5px] border border-border px-1.5 py-0.5 text-[10px] text-faint">
              Esc
            </kbd>
          </div>

          <div className="flex flex-wrap items-center gap-1 border-b border-border bg-secondary px-2.5 py-1.5">
            {FILTERS.map((f) => {
              const count = f.id === 'all' ? undefined : counts[f.id];
              return (
                <button
                  key={f.id}
                  type="button"
                  onClick={() => setKind(f.id)}
                  className={cn(
                    'cursor-pointer rounded-[6px] border-0 px-2 py-1 text-[11.5px] font-semibold transition-colors',
                    kind === f.id
                      ? 'bg-primary text-primary-foreground'
                      : 'bg-transparent text-muted-foreground hover:bg-card hover:text-ink',
                  )}
                >
                  {f.label}
                  {count !== undefined && debounced ? ` (${count})` : ''}
                </button>
              );
            })}
            {tookMs !== null && debounced && (
              <span className="ml-auto text-[11px] tabular-nums text-faint">
                {tookMs.toFixed(1)} ms
              </span>
            )}
          </div>

          <div ref={listRef} className="max-h-[50vh] overflow-y-auto p-1.5">
            {!debounced ? (
              recent.length > 0 ? (
                <div className="p-1">
                  <p className="m-0 px-2 py-1 text-[10.5px] font-semibold tracking-[0.06em] text-faint uppercase">
                    Recent searches
                  </p>
                  {recent.map((term) => (
                    <div
                      key={term}
                      className="group flex items-center gap-2 rounded-[8px] px-2 py-1.5 hover:bg-secondary"
                    >
                      <button
                        type="button"
                        onClick={() => applyRecent(term)}
                        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent p-0 text-left text-[13px] text-ink"
                      >
                        <Clock size={14} className="shrink-0 text-faint" aria-hidden="true" />
                        <span className="truncate">{term}</span>
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove ${term} from recent searches`}
                        onClick={() => removeRecent(term)}
                        className="inline-flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-faint opacity-0 transition-opacity group-hover:opacity-100 hover:bg-muted hover:text-ink"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <p className="m-0 px-3 py-8 text-center text-[13px] text-muted-foreground">
                  Type a reference number, title, keyword, or letter phrase…
                </p>
              )
            ) : error ? (
              <p className="m-0 px-3 py-6 text-center text-[13px] text-accent-red">{error}</p>
            ) : loading && hits.length === 0 ? (
              <p className="m-0 px-3 py-8 text-center text-[13px] text-muted-foreground">
                Searching…
              </p>
            ) : hits.length === 0 ? (
              <p className="m-0 px-3 py-8 text-center text-[13px] text-muted-foreground">
                No matches for “{debounced}”.
              </p>
            ) : (
              hits.map((hit, idx) => {
                const { label, Icon } = KIND_META[hit.kind];
                return (
                  <button
                    key={`${hit.kind}:${hit.id}:${hit.document_id ?? 0}`}
                    data-hit-idx={idx}
                    type="button"
                    onMouseEnter={() => setSelected(idx)}
                    onClick={() => activate(hit)}
                    className={cn(
                      'flex w-full cursor-pointer items-start gap-2.5 rounded-[8px] border-0 bg-transparent px-2.5 py-2 text-left transition-colors',
                      idx === selected ? 'bg-accent text-ink' : 'hover:bg-secondary',
                    )}
                  >
                    <Icon size={15} className="mt-0.5 shrink-0 text-accent-blue" aria-hidden="true" />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2">
                        <span className="truncate text-[13px] font-semibold text-ink">
                          {hit.title}
                        </span>
                        <span className="ml-auto shrink-0 text-[11px] text-muted-foreground">
                          {label}
                        </span>
                      </div>
                      <div className="truncate text-[11.5px] text-muted-foreground">
                        {hit.ref} · {hit.subtitle}
                        {hit.lot ? ` · ${hit.lot}` : ''}
                      </div>
                      {hit.snippet && (
                        <div className="mt-0.5 line-clamp-1 text-[11px] text-faint">
                          {hit.snippet}
                        </div>
                      )}
                    </div>
                    {idx === selected && (
                      <CornerDownLeft size={13} className="mt-1 shrink-0 text-faint" aria-hidden="true" />
                    )}
                  </button>
                );
              })
            )}
          </div>

          <div className="flex items-center gap-3 border-t border-border bg-secondary px-3 py-1.5 text-[11px] text-faint">
            <span><kbd className="rounded-[4px] border border-border bg-card px-1 py-px text-[10px]">↑↓</kbd> Navigate</span>
            <span><kbd className="rounded-[4px] border border-border bg-card px-1 py-px text-[10px]">↵</kbd> Open</span>
            <span><kbd className="rounded-[4px] border border-border bg-card px-1 py-px text-[10px]">Tab</kbd> Switch scope</span>
            <span className="ml-auto"><kbd className="rounded-[4px] border border-border bg-card px-1 py-px text-[10px]">Esc</kbd> Close</span>
          </div>
        </DialogPrimitive.Content>
      </DialogPortal>
    </Dialog>
  );
}
