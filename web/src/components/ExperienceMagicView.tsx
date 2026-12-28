import { Fragment, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowUpRight,
  Clock,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  LayoutGrid,
  List,
  Loader2,
  Package,
  PenTool,
  ScanText,
  ScrollText,
  Search,
  Table2,
  X,
} from 'lucide-react';
import { getFiles, unifiedSearch, type UnifiedSearchHit, type UnifiedSearchResult } from '../api';
import { fileBasketItem, type BasketItem } from '../basket';
import type { FileItem, Meta, PendingSummary, RecordItem } from '../types';
import { formatDate, formatSize } from '../lib/format';
import {
  EXT_CHIP_BASE,
  categoriesForSource,
  categorySourceLabel,
  extClass,
  fileSourceLabel,
  sortParams,
  type FileSource,
  type SortChoice,
} from '../lib/files';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

interface ExperienceMagicViewProps {
  meta: Meta;
  summary: PendingSummary;
  filesNonce: number;
  onOpenFile: (fileId: number, siblings?: number[]) => void;
  onOpenLibrary: (source: Exclude<FileSource, 'Letters'>) => void;
  onOpenLetters: () => void;
  onOpenPending: () => void;
  onOpenFiles: () => void;
  onOpenRecord?: (record: Pick<RecordItem, 'cfg_index' | 'file_no'>) => void;
  onOpenLetter?: (letterId: number) => void;
  onOpenExcel?: () => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
  basketFileIds?: ReadonlySet<number>;
  onToggleBasket?: (item: BasketItem) => void;
  onAddItems?: (items: BasketItem[]) => void;
}

const PAGE_SIZE = 60;
const CHIP_LIMIT = 5;

type MagicView = 'grid' | 'table' | 'list';

const VIEW_OPTIONS: { id: MagicView; label: string; Icon: typeof LayoutGrid }[] = [
  { id: 'grid', label: 'Grid', Icon: LayoutGrid },
  { id: 'table', label: 'Table', Icon: Table2 },
  { id: 'list', label: 'List', Icon: List },
];

/** Preferred section order for the per-source sections; anything else follows A–Z. */
const SOURCE_ORDER = ['Drawings', 'Documents', 'Materials', 'Letters'];

const LIBRARY_SHORTCUTS = [
  { source: 'Letters', label: 'Letters', Icon: ScrollText },
  { source: 'Drawings', label: 'Drawings', Icon: PenTool },
  { source: 'Documents', label: 'Documents', Icon: FileText },
  { source: 'Materials', label: 'Materials', Icon: Package },
] as const;

const RECENT_KEY = 'ed-recent-searches';
const QUICK_QUERIES = ['Rev.2', 'LOT-1', 'Pending', 'Bridge', 'Submittal'] as const;

function readRecentSearches(): string[] {
  try {
    const raw = window.localStorage.getItem(RECENT_KEY);
    const parsed = raw ? (JSON.parse(raw) as unknown) : [];
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string' && item.trim() !== '').slice(0, 5)
      : [];
  } catch {
    return [];
  }
}

function saveRecentSearch(term: string): string[] {
  const clean = term.trim();
  if (!clean) return readRecentSearches();
  const next = [clean, ...readRecentSearches().filter((item) => item.toLowerCase() !== clean.toLowerCase())].slice(0, 5);
  try {
    window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
  } catch {
    /* optional persistence */
  }
  return next;
}

const CHIP_BTN_CLASS =
  'cursor-pointer rounded-md border px-3 py-1.5 text-[13px] transition-colors duration-150';

function chipClass(active: boolean): string {
  return cn(
    CHIP_BTN_CLASS,
    active
      ? 'border-primary bg-primary font-semibold text-primary-foreground'
      : 'border-border bg-card text-secondary-foreground hover:border-faint',
  );
}

const PILL_BASE =
  'inline-flex max-w-[180px] items-center gap-1 overflow-hidden whitespace-nowrap rounded-md border border-border bg-header px-2.5 py-1 align-middle text-xs font-semibold text-secondary-foreground no-underline transition-colors hover:border-current hover:text-ink';

/**
 * Find files (web only): one left-aligned search box over the whole
 * indexed file tree. Until something is searched the page shows only
 * the search bar and compact library shortcuts — no fetch, no results. Typing searches by
 * name/folder (FTS) and by workbook log text (record descriptions and
 * comments, letter subjects — via the API's include_workbook union,
 * which resolves each matched row's linked files); matching files
 * appear below as a discovery grid, each labelled with its source
 * (Drawings / Documents / Materials / Letters). Source chips
 * (multi-select) restrict the search to the chosen categories — e.g.
 * letters only — and extension chips from the live facets narrow it
 * further. Results render as a grid, a table, or a compact list
 * (the choice persists) — always organised under per-source sections
 * (Drawings, Documents, Materials, Letters, …) — and clicking a file
 * opens the in-browser viewer.
 * Folder/root browsing stays in the Dashboard's Files browser; the desktop
 * app has no equivalent view.
 */
export default function ExperienceMagicView({
  meta,
  summary,
  filesNonce,
  onOpenFile,
  onOpenLibrary,
  onOpenLetters,
  onOpenPending,
  onOpenFiles,
  onOpenRecord,
  onOpenLetter,
  onOpenExcel,
  onNotice,
  basketFileIds,
  onToggleBasket,
  onAddItems,
}: ExperienceMagicViewProps) {
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [ext, setExt] = useState('');
  const [selectedSources, setSelectedSources] = useState<string[]>([]);
  const [sortChoice, setSortChoice] = useState<SortChoice>('relevance');
  const [items, setItems] = useState<FileItem[]>([]);
  const [total, setTotal] = useState(0);
  const [extensionsFacet, setExtensionsFacet] = useState<Record<string, number>>({});
  const [categoriesFacet, setCategoriesFacet] = useState<Record<string, number>>({});
  const [loading, setLoading] = useState(false);
  const [appending, setAppending] = useState(false);
  // Home-only strip: the freshest files on disk, fetched while the hero
  // is idle so the landing page is never an empty void.
  const [recent, setRecent] = useState<FileItem[]>([]);
  const [recentLoading, setRecentLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [showAllTypes, setShowAllTypes] = useState(false);
  const [unified, setUnified] = useState<UnifiedSearchResult | null>(null);
  const [unifiedKind, setUnifiedKind] = useState<'all' | 'record' | 'letter' | 'file' | 'ocr'>('all');
  const [unifiedLoading, setUnifiedLoading] = useState(false);
  const [recentQueries, setRecentQueries] = useState<string[]>(() => readRecentSearches());
  const [view, setView] = useState<MagicView>(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem('ed-magic-view');
    } catch {
      /* use the default list when storage is unavailable */
    }
    // A persisted 'grouped' from the earlier four-view layout falls
    // back to list: technical file names compare best in a row layout.
    // Every view is grouped by source.
    return saved === 'table' || saved === 'list' || saved === 'grid' ? saved : 'list';
  });
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      window.localStorage.setItem('ed-magic-view', view);
    } catch {
      /* the selected view still works for this session */
    }
  }, [view]);

  // Land with the cursor in the box (fine pointers only — touch devices
  // keep the keyboard down until the user taps).
  useEffect(() => {
    if (window.matchMedia?.('(pointer: fine)')?.matches) {
      inputRef.current?.focus();
    }
  }, []);

  // Pressing "/" anywhere in this tab jumps back to the search box
  // (the mounted-but-hidden pane on other tabs must not steal it).
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== '/' || event.ctrlKey || event.metaKey || event.altKey) return;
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
      if (!inputRef.current?.offsetParent) return;
      event.preventDefault();
      inputRef.current.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  const { sort, descending } = sortParams(sortChoice);

  // Selected sources (Drawings, Letters, …) expand to the raw index
  // categories behind them; the joined key keeps effect deps stable.
  const selectedCategories = useMemo(
    () => [
      ...new Set(
        selectedSources.flatMap((source) =>
          categoriesForSource(source, Object.keys(categoriesFacet)),
        ),
      ),
    ],
    [selectedSources, categoriesFacet],
  );
  const categoriesKey = selectedCategories.join('\n');

  // Recently-modified strip for the idle home state (refetches when the
  // file index changes, so the list never goes stale).
  useEffect(() => {
    if (debounced || ext || selectedSources.length > 0) return;
    let cancelled = false;
    setRecentLoading(true);
    getFiles({ sort: 'mtime', descending: true, limit: 8, offset: 0 })
      .then((page) => {
        if (!cancelled) setRecent(page.items);
      })
      .catch(() => {
        if (!cancelled) setRecent([]);
      })
      .finally(() => {
        if (!cancelled) setRecentLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, ext, selectedSources, filesNonce]);

  // Unified inverted-index search across records, letters, files, and OCR text.
  useEffect(() => {
    if (!debounced) {
      setUnified(null);
      setUnifiedLoading(false);
      return;
    }
    let cancelled = false;
    setUnifiedLoading(true);
    unifiedSearch({
      q: debounced,
      kind: unifiedKind === 'all' ? undefined : unifiedKind,
      limit: 12,
    })
      .then((res) => {
        if (!cancelled) setUnified(res);
      })
      .catch(() => {
        if (!cancelled) setUnified(null);
      })
      .finally(() => {
        if (!cancelled) setUnifiedLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, unifiedKind, filesNonce]);

  const openUnifiedHit = (hit: UnifiedSearchHit) => {
    if (hit.kind === 'file') {
      onOpenFile(hit.id);
    } else if (hit.kind === 'letter') {
      onOpenLetter?.(hit.id);
    } else if (hit.kind === 'record') {
      onOpenRecord?.({ cfg_index: hit.cfg_index ?? 0, file_no: hit.ref || hit.title });
    } else if (hit.kind === 'ocr') {
      if (hit.letter_id) onOpenLetter?.(hit.letter_id);
      else onOpenLetters();
    }
  };

  useEffect(() => {
    // Nothing searched yet (no query, no type/source filter): hero-only
    // empty state — clear any previous results and don't fetch at all.
    if (!debounced && !ext && selectedSources.length === 0) {
      setItems([]);
      setTotal(0);
      setExtensionsFacet({});
      setCategoriesFacet({});
      setError(null);
      setLoading(false);
      return;
    }
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFiles({
      q: debounced,
      ext,
      categories: categoriesKey ? categoriesKey.split('\n') : undefined,
      includeWorkbook: true,
      includeLogDetails: true,
      sort,
      descending,
      limit: PAGE_SIZE,
      offset: 0,
    })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setTotal(page.total);
        setExtensionsFacet(page.extensions);
        setCategoriesFacet(page.categories);
        setError(null);
      })
      .catch((fetchError: unknown) => {
        if (!cancelled) {
          const message =
            fetchError instanceof Error ? fetchError.message : 'Could not load files.';
          setError(message);
          setItems([]);
          setTotal(0);
          onNotice(message, 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [
    debounced,
    ext,
    categoriesKey,
    selectedSources,
    sort,
    descending,
    filesNonce,
    retryNonce,
    onNotice,
  ]);

  const loadMore = async () => {
    if (appending || items.length >= total) return;
    setAppending(true);
    try {
      const page = await getFiles({
        q: debounced,
        ext,
        categories: selectedCategories.length > 0 ? selectedCategories : undefined,
        includeWorkbook: true,
        includeLogDetails: true,
        sort,
        descending,
        limit: PAGE_SIZE,
        offset: items.length,
      });
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setTotal(page.total);
    } catch (loadError) {
      onNotice(loadError instanceof Error ? loadError.message : 'Could not load more files.', 'error');
    } finally {
      setAppending(false);
    }
  };

  const clearSearch = () => {
    setSearch('');
    setDebounced('');
    inputRef.current?.focus();
  };

  const clearAll = () => {
    setExt('');
    setSelectedSources([]);
    clearSearch();
  };

  const toggleSource = (source: string) => {
    setSelectedSources((current) =>
      current.includes(source)
        ? current.filter((entry) => entry !== source)
        : [...current, source],
    );
  };

  // Enter (or the ↑ button): flush a pending debounce first; open top
  // unified match or top file match and remember the query.
  const submitSearch = () => {
    const query = search.trim();
    if (!query) return;
    setRecentQueries(saveRecentSearch(query));
    if (query !== debounced) {
      setDebounced(query);
      return;
    }
    const topUnified = unified?.items[0];
    if (topUnified) {
      openUnifiedHit(topUnified);
      return;
    }
    const first = items[0];
    if (first) {
      onOpenFile(first.id, items.map((item) => item.id));
    }
  };

  const applyQuickQuery = (term: string) => {
    setSearch(term);
    setDebounced(term);
    setRecentQueries(saveRecentSearch(term));
    inputRef.current?.focus();
  };

  const removeRecentQuery = (term: string) => {
    const next = recentQueries.filter((item) => item !== term);
    setRecentQueries(next);
    try {
      window.localStorage.setItem(RECENT_KEY, JSON.stringify(next));
    } catch {
      /* optional persistence */
    }
  };

  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.key === 'Enter') {
      event.preventDefault();
      submitSearch();
    } else if (event.key === 'Escape' && search) {
      clearSearch();
    } else if (event.key === 'ArrowDown') {
      const firstResult = inputRef.current
        ?.closest('[data-magic-pane]')
        ?.querySelector<HTMLElement>('[data-magic-name]');
      if (firstResult) {
        event.preventDefault();
        firstResult.focus();
      }
    }
  };

  const allExtOptions = Object.entries(extensionsFacet).sort(
    (a, b) => b[1] - a[1],
  );
  const extOptions = showAllTypes ? allExtOptions : allExtOptions.slice(0, CHIP_LIMIT);
  const hiddenExts = allExtOptions.slice(CHIP_LIMIT);
  const hiddenExtFiles = hiddenExts.reduce((sum, [, count]) => sum + count, 0);

  // Facet categories grouped by source (Drawings = Transmittal of
  // Drawings + Approved, Letters = Correspondence, …), busiest first.
  // A selected source stays listed (at zero) even when the current
  // query has no files in it, so its chip can never vanish mid-filter.
  const sourceCounts = new Map<string, number>();
  for (const [raw, count] of Object.entries(categoriesFacet)) {
    const source = categorySourceLabel(raw);
    sourceCounts.set(source, (sourceCounts.get(source) ?? 0) + count);
  }
  for (const source of selectedSources) {
    if (!sourceCounts.has(source)) sourceCounts.set(source, 0);
  }
  const sourceOptions = [...sourceCounts.entries()].sort(
    (a, b) => b[1] - a[1] || a[0].localeCompare(b[0]),
  );

  const baseHeading = debounced
    ? `Results for “${debounced}”`
    : ext
      ? `.${ext} files`
      : 'All files';
  const heading =
    selectedSources.length > 0
      ? `${baseHeading} (${selectedSources.join(', ')})`
      : baseHeading;

  // Hero-only empty state: nothing searched, nothing to show.
  const isEmpty = !debounced && !ext && selectedSources.length === 0;

  /** Pending/stale counts for one library — same maths as the sidebar. */
  const libraryCounts = (source: FileSource): { pending: number; stale: number } => {
    if (source === 'Letters') {
      return { pending: summary.letters_pending, stale: summary.letters_stale };
    }
    const indexes = meta.categories
      .filter((category) => categorySourceLabel(category.display_name) === source)
      .map((category) => String(category.index));
    return {
      pending: indexes.reduce((sum, index) => sum + (summary.by_category?.[index] ?? 0), 0),
      stale: indexes.reduce((sum, index) => sum + (summary.stale_by_category?.[index] ?? 0), 0),
    };
  };

  const openItem = (item: FileItem) =>
    onOpenFile(item.id, items.map((entry) => entry.id));

  const renderBasketCheckbox = (item: FileItem) =>
    onToggleBasket ? (
      <Checkbox
        aria-label={`Add ${item.name} to basket`}
        checked={basketFileIds?.has(item.id) ?? false}
        onClick={(event) => event.stopPropagation()}
        onCheckedChange={() => onToggleBasket(fileBasketItem(item))}
        title={basketFileIds?.has(item.id) ? 'Remove from basket' : 'Add to basket'}
      />
    ) : null;

  const renderDrivePill = (item: FileItem) =>
    item.drive_url ? (
      <a
        className={PILL_BASE}
        href={item.drive_url}
        target="_blank"
        rel="noreferrer"
        title="Open in Google Drive (new tab)"
        onClick={(event) => event.stopPropagation()}
      >
        <ExternalLink size={12} aria-hidden="true" />
        Drive
      </a>
    ) : null;

  const renderGroupHead = (source: string, count: number) => (
    <h4 className="mb-2.5 mt-0 flex items-baseline gap-2 text-sm text-ink">
      <span>{source}</span>
      <span className="text-[12.5px] font-normal whitespace-nowrap text-muted-foreground">
        {count} shown
      </span>
      <span className="flex-1 self-center border-t border-border" aria-hidden="true" />
    </h4>
  );

  // Highlight the query words inside names and snippets so users can see
  // *why* a result matched (#25) without opening it.
  const queryWords = useMemo(
    () =>
      debounced
        .trim()
        .split(/\s+/)
        .filter(Boolean)
        .map((word) => word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')),
    [debounced],
  );
  const highlight = (text: string): React.ReactNode => {
    if (queryWords.length === 0) return text;
    const pattern = new RegExp(`(${queryWords.join('|')})`, 'ig');
    return text.split(pattern).map((part, index) =>
      index % 2 === 1 ? (
        <mark
          key={index}
          className="rounded-[3px] bg-[var(--warning-bg)] px-0.5 text-inherit"
        >
          {part}
        </mark>
      ) : (
        part
      ),
    );
  };
  /** Display name without the extension: the type chip already states it. */
  const displayName = (item: FileItem): string =>
    item.ext && item.name.toLowerCase().endsWith(`.${item.ext.toLowerCase()}`)
      ? item.name.slice(0, item.name.length - item.ext.length - 1)
      : item.name;

  const renderDescription = (item: FileItem) => {
    const descriptions = item.log_descriptions ?? [];
    if (!descriptions.length) return null;
    const words = debounced.toLocaleLowerCase().split(/\s+/).filter(Boolean);
    const matching = descriptions.find((description) => words.length && words.every((word) => description.toLocaleLowerCase().includes(word)));
    const ordered = matching ? [matching, ...descriptions.filter((description) => description !== matching)] : descriptions;
    return <p className="m-0 line-clamp-2 whitespace-normal text-xs leading-relaxed text-secondary-foreground" title={ordered.join(' / ')}>{highlight(ordered.join(' / '))}</p>;
  };

  const renderRevisions = (item: FileItem) => {
    const revs = item.revisions ?? [];
    if (!revs.length) return null;
    return (
      <span className="inline-flex shrink-0 flex-wrap items-center gap-1">
        {revs.slice(0, 3).map((rev) => (
          <span
            key={rev}
            className="inline-flex items-center rounded-md border border-border bg-header px-1.5 py-0.5 text-[10.5px] font-semibold tabular-nums text-ink"
          >
            {rev}
          </span>
        ))}
        {revs.length > 3 && (
          <span className="text-[10.5px] text-muted-foreground">+{revs.length - 3}</span>
        )}
      </span>
    );
  };

  const renderCard = (item: FileItem) => (
    <article
      key={item.id}
      onClick={() => openItem(item)}
      className="flex cursor-pointer flex-col gap-3 rounded-lg border border-border bg-card p-4 transition-colors hover:border-accent-blue"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex min-w-0 items-center gap-1.5">
          <span className={cn(EXT_CHIP_BASE, extClass(item.ext))}>.{item.ext || '—'}</span>
          {renderRevisions(item)}
        </span>
        {renderBasketCheckbox(item)}
      </div>
      <button
        type="button"
        data-magic-name
        className="line-clamp-2 min-h-[2.8em] cursor-pointer overflow-hidden border-0 bg-transparent p-0 text-left text-[inherit] leading-[1.4] font-semibold overflow-wrap-anywhere text-ink hover:text-accent-blue hover:underline"
        title={item.name}
        onClick={(event) => {
          event.stopPropagation();
          openItem(item);
        }}
      >
        {highlight(displayName(item))}
      </button>
      <div className="min-h-[2.75em]">{renderDescription(item)}</div>
      <p
        className="m-0 overflow-hidden text-[13px] text-muted-foreground text-ellipsis whitespace-nowrap"
        title={`${item.root} / ${item.folder || 'top level'}`}
      >
        {item.root} / {item.folder || 'top level'}
      </p>
      <p className="m-0 overflow-hidden text-[13px] text-muted-foreground text-ellipsis whitespace-nowrap">
        {formatDate(item.modified)}<span className="ml-2">{formatSize(item.size)}</span>
      </p>
      <div className="mt-auto flex items-center justify-end gap-2 pt-1">
        {renderDrivePill(item)}
      </div>
    </article>
  );

  const renderListRow = (item: FileItem) => (
    <div
      key={item.id}
      onClick={() => openItem(item)}
      className="flex cursor-pointer items-center gap-2.5 border-b border-row-border px-3 py-3 transition-colors hover:bg-header"
    >
      {renderBasketCheckbox(item)}
      <span className={cn(EXT_CHIP_BASE, extClass(item.ext))}>.{item.ext || '—'}</span>
      <div className="flex min-w-0 flex-1 flex-col gap-px">
        <span className="flex min-w-0 items-center gap-1.5">
          <button
            type="button"
            data-magic-name
            className="line-clamp-1 min-h-0 cursor-pointer overflow-hidden border-0 bg-transparent p-0 text-left text-[inherit] leading-[1.4] font-semibold text-ink hover:text-accent-blue hover:underline"
            title={item.name}
            onClick={(event) => {
              event.stopPropagation();
              openItem(item);
            }}
          >
            {highlight(displayName(item))}
          </button>
          {renderRevisions(item)}
        </span>
        {renderDescription(item)}
        <span
          className="overflow-hidden text-[13px] text-muted-foreground text-ellipsis whitespace-nowrap"
          title={`${item.root} / ${item.folder || 'top level'}`}
        >
          {item.root} / {item.folder || 'top level'}
        </span>
      </div>
      <span className="ml-auto flex shrink-0 items-center gap-2">
        <span className="text-[13px] whitespace-nowrap text-muted-foreground max-[760px]:hidden">
          {formatDate(item.modified)}<span className="ml-2">{formatSize(item.size)}</span>
        </span>
        {renderDrivePill(item)}
      </span>
    </div>
  );

  const renderTableRow = (item: FileItem) => (
    <TableRow
      key={item.id}
      data-row
      className="cursor-pointer odd:bg-zebra even:bg-card hover:bg-accent"
      onClick={() => openItem(item)}
    >
      {onToggleBasket && (
        <TableCell className="w-9 border-b border-row-border px-2.5 py-2.5 text-center dense:py-1.5">
          {renderBasketCheckbox(item)}
        </TableCell>
      )}
      <TableCell className="max-w-none overflow-hidden border-b border-row-border px-2.5 py-2.5 text-ellipsis whitespace-nowrap dense:py-1.5 dense:text-[13px]">
        <span className="flex min-w-0 items-center gap-2">
          <span className={cn(EXT_CHIP_BASE, extClass(item.ext))}>.{item.ext || '—'}</span>
          <button
            type="button"
            data-magic-name
            className="block min-w-0 flex-1 truncate border-0 bg-transparent p-0 text-left text-[inherit] font-semibold cursor-pointer text-ink hover:text-accent-blue hover:underline"
            title={item.name}
            onClick={(event) => {
              event.stopPropagation();
              openItem(item);
            }}
          >
            {highlight(displayName(item))}
          </button>
          {renderRevisions(item)}
        </span>
        {renderDescription(item)}
      </TableCell>
      <TableCell
        className="max-w-none overflow-hidden border-b border-row-border px-2.5 py-2.5 text-muted-foreground text-ellipsis whitespace-nowrap dense:py-1.5 dense:text-[13px]"
        title={`${item.root} — ${item.folder || 'top level'}`}
      >
        {item.folder || '—'}
      </TableCell>
      <TableCell className="border-b border-row-border px-2.5 py-2.5 dense:py-1.5 dense:text-[13px]">
        {formatSize(item.size)}
      </TableCell>
      <TableCell className="border-b border-row-border px-2.5 py-2.5 text-muted-foreground dense:py-1.5 dense:text-[13px]">
        {formatDate(item.modified)}
      </TableCell>
      <TableCell className="border-b border-row-border px-2.5 py-2.5 dense:py-1.5 dense:text-[13px]">
        {renderDrivePill(item) ?? <span className="text-muted-foreground">—</span>}
      </TableCell>
    </TableRow>
  );

  // Loaded items grouped under their source, preferred sources first.
  // Every view renders through these sections.
  const groupedBySource = (() => {
    const groups = new Map<string, FileItem[]>();
    for (const item of items) {
      const source = fileSourceLabel(item);
      const group = groups.get(source);
      if (group) group.push(item);
      else groups.set(source, [item]);
    }
    const ordered = [
      ...SOURCE_ORDER.filter((source) => groups.has(source)),
      ...[...groups.keys()].filter((source) => !SOURCE_ORDER.includes(source)).sort(),
    ];
    return ordered.map((source) => ({ source, items: groups.get(source) ?? [] }));
  })();

  return (
    <div
      data-magic-pane
      className="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto pr-0.5"
    >
      <section
        className={cn(
          'magic-rise mx-auto w-[min(1080px,100%)] px-2 text-left',
          isEmpty ? 'pt-12 pb-8 sm:pt-16' : 'pt-3 pb-2',
        )}
      >
        <div className="max-w-[760px]">
          <h2 className="m-0 text-[clamp(28px,4vw,40px)] leading-[1.08] font-semibold tracking-[-0.026em] text-ink">
            Find a document.
          </h2>
          <p className="mt-3 mb-6 max-w-[560px] text-[15px] leading-relaxed text-muted-foreground">
            Search drawings, files, and correspondence in one place.
          </p>

          <div className="group flex w-full items-center gap-2 rounded-xl border border-input bg-card px-3 py-1.5 shadow-[0_1px_2px_rgba(0,0,0,0.04)] transition-[border-color,box-shadow] focus-within:border-accent-blue focus-within:ring-4 focus-within:ring-accent/45">
            <span
              className="inline-flex shrink-0 text-faint transition-colors group-focus-within:text-accent-blue"
              aria-hidden="true"
            >
              {loading || unifiedLoading ? (
                <Loader2 size={18} className="animate-[spin_0.9s_linear_infinite]" aria-hidden="true" />
              ) : (
                <Search size={18} aria-hidden="true" />
              )}
            </span>
            <input
              ref={inputRef}
              type="search"
              value={search}
              placeholder="Search by file name, number, subject, party, or letter text…"
              aria-label="Search files, folders, and log entries"
              className="min-w-0 flex-1 border-0 bg-transparent py-2.5 text-[15px] text-ink outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
              onChange={(event) => setSearch(event.target.value)}
              onKeyDown={onKeyDown}
            />
            {!search && (
              <kbd
                aria-hidden="true"
                className="hidden shrink-0 rounded-[5px] border border-border bg-secondary px-1.5 py-0.5 text-[11px] leading-none text-faint group-focus-within:hidden sm:inline-block"
              >
                /
              </kbd>
            )}
            {search && (
              <button
                type="button"
                className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted-foreground transition-colors hover:bg-muted hover:text-ink"
                aria-label="Clear search"
                title="Clear search (Esc)"
                onClick={clearSearch}
              >
                <X size={15} aria-hidden="true" />
              </button>
            )}
            <span className="h-5 w-px shrink-0 bg-border max-[520px]:hidden" aria-hidden="true" />
            <Select
              value={unifiedKind}
              onValueChange={(value) =>
                setUnifiedKind(value as 'all' | 'record' | 'letter' | 'file' | 'ocr')
              }
            >
              <SelectTrigger
                aria-label="Search scope"
                className="h-8 w-[108px] shrink-0 gap-1 rounded-lg border-0 bg-transparent px-2 text-[12.5px] font-semibold text-secondary-foreground shadow-none hover:bg-muted max-[520px]:hidden"
              >
                <SelectValue />
              </SelectTrigger>
              <SelectContent align="end">
                <SelectItem value="all">All items</SelectItem>
                <SelectItem value="record">Records</SelectItem>
                <SelectItem value="letter">Letters</SelectItem>
                <SelectItem value="file">Files</SelectItem>
                <SelectItem value="ocr">Letter text</SelectItem>
              </SelectContent>
            </Select>
            <button
              type="button"
              disabled={!search.trim()}
              aria-label="Open top match"
              title="Open top match (Enter)"
              onClick={submitSearch}
              className={cn(
                'flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-lg border transition-colors',
                search.trim()
                  ? 'border-primary bg-primary text-primary-foreground hover:bg-primary-hover'
                  : 'cursor-default border-border bg-secondary text-faint opacity-70',
              )}
            >
              <ArrowUpRight size={16} aria-hidden="true" />
            </button>
          </div>

          {isEmpty && (
            <div className="mt-3 flex flex-wrap items-center gap-x-2 gap-y-1.5 text-[12px] text-muted-foreground">
              {recentQueries.length > 0 ? (
                <>
                  <span className="inline-flex items-center gap-1 text-faint">
                    <Clock size={12} aria-hidden="true" />
                    Recent:
                  </span>
                  {recentQueries.map((term) => (
                    <span
                      key={term}
                      className="group/chip inline-flex items-center gap-0.5 rounded-full border border-border bg-card pl-2.5 pr-1 py-0.5 transition-colors hover:border-input"
                    >
                      <button
                        type="button"
                        onClick={() => applyQuickQuery(term)}
                        className="cursor-pointer border-0 bg-transparent p-0 text-[12px] text-secondary-foreground hover:text-ink"
                      >
                        {term}
                      </button>
                      <button
                        type="button"
                        aria-label={`Remove recent search ${term}`}
                        onClick={() => removeRecentQuery(term)}
                        className="inline-flex size-4 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-faint hover:bg-muted hover:text-ink"
                      >
                        <X size={12} aria-hidden="true" />
                      </button>
                    </span>
                  ))}
                </>
              ) : (
                <>
                  <span className="text-faint">Try:</span>
                  {QUICK_QUERIES.map((term) => (
                    <button
                      key={term}
                      type="button"
                      onClick={() => applyQuickQuery(term)}
                      className="cursor-pointer rounded-full border border-border bg-card px-2.5 py-0.5 text-[12px] text-secondary-foreground transition-colors hover:border-input hover:text-ink"
                    >
                      {term}
                    </button>
                  ))}
                </>
              )}
            </div>
          )}
        </div>

        {isEmpty && (
          <div className="mt-8 flex flex-col gap-9">
            <section
              aria-label="Browse document libraries"
              className="grid grid-cols-2 gap-2.5 max-[560px]:grid-cols-1 sm:grid-cols-4"
            >
              {LIBRARY_SHORTCUTS.map(({ source, label, Icon }) => {
                const counts = libraryCounts(source);
                return (
                  <button
                    key={source}
                    type="button"
                    className="group flex cursor-pointer flex-col items-start gap-2 rounded-xl border border-border bg-card p-4 text-left transition-colors duration-150 hover:border-[var(--input)]"
                    onClick={() => (source === 'Letters' ? onOpenLetters() : onOpenLibrary(source))}
                  >
                    <span className="flex items-center gap-2.5 text-[13.5px] font-semibold text-ink">
                      <span className="flex size-7 shrink-0 items-center justify-center rounded-md bg-link-blue text-accent-blue transition-colors group-hover:bg-primary group-hover:text-primary-foreground">
                        <Icon size={15} aria-hidden="true" />
                      </span>
                      {label}
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] font-normal">
                      {counts.pending > 0 ? (
                        <span className="rounded-full bg-chip px-2 py-0.5 tabular-nums text-secondary-foreground">
                          {counts.pending} pending
                        </span>
                      ) : (
                        <span className="text-muted-foreground">nothing pending</span>
                      )}
                      {counts.stale > 0 && (
                        <span className="rounded-full border border-accent-red/25 bg-danger-bg px-2 py-0.5 tabular-nums text-accent-red">
                          {counts.stale} stale
                        </span>
                      )}
                    </span>
                  </button>
                );
              })}
            </section>

            <section aria-label="Recently modified files" className="flex flex-col gap-3">
              <div className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1">
                <div>
                  <h2 className="m-0 text-[15px] font-semibold tracking-[-0.01em] text-ink">
                    Recently modified
                  </h2>
                  <p className="mt-0.5 mb-0 text-[12.5px] text-muted-foreground">
                    Fresh from the indexed folders — click one to open it.
                  </p>
                </div>
                <div className="flex items-center gap-4 text-[13px]">
                  <button
                    type="button"
                    onClick={onOpenPending}
                    className="cursor-pointer border-0 bg-transparent p-0 font-normal text-accent-blue hover:underline"
                  >
                    {summary.stale + summary.letters_stale > 0
                      ? `${summary.stale + summary.letters_stale} stale items need attention`
                      : 'Open the pending board'}
                  </button>
                  <button
                    type="button"
                    onClick={onOpenFiles}
                    className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-normal text-accent-blue hover:underline"
                  >
                    Browse all files
                    <ArrowUpRight size={13} aria-hidden="true" />
                  </button>
                  {onOpenExcel && (
                    <button
                      type="button"
                      onClick={onOpenExcel}
                      className="inline-flex cursor-pointer items-center gap-1 border-0 bg-transparent p-0 font-normal text-accent-blue hover:underline"
                    >
                      <FileSpreadsheet size={13} aria-hidden="true" />
                      Import / Export Excel
                    </button>
                  )}
                </div>
              </div>
              {recentLoading && recent.length === 0 ? (
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {[0, 1, 2, 3].map((placeholder) => (
                    <div key={placeholder} className="skeleton h-[96px] rounded-xl" />
                  ))}
                </div>
              ) : recent.length > 0 ? (
                <div className="grid gap-2.5 sm:grid-cols-2 lg:grid-cols-4">
                  {recent.map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      className="group flex cursor-pointer flex-col gap-1.5 overflow-hidden rounded-xl border border-border bg-card p-4 text-left transition-colors duration-150 hover:border-[var(--input)]"
                      onClick={() => onOpenFile(item.id, recent.map((entry) => entry.id))}
                      title={item.rel_path}
                    >
                      <span className="flex items-center gap-2">
                        <span className={cn(EXT_CHIP_BASE, extClass(item.ext))}>{item.ext}</span>
                        <span className="min-w-0 flex-1 truncate text-[13px] font-semibold text-ink">
                          {item.name}
                        </span>
                        {item.revisions?.[0] && (
                          <span className="shrink-0 rounded-md border border-border bg-header px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink">
                            {item.revisions[0]}
                          </span>
                        )}
                      </span>
                      <span className="truncate text-[11.5px] text-muted-foreground">{item.root}</span>
                      <span className="flex items-center justify-between gap-2 text-[11px] text-faint">
                        <span className="min-w-0 truncate">{item.folder}</span>
                        <span className="shrink-0 tabular-nums">{formatDate(item.modified)}</span>
                      </span>
                    </button>
                  ))}
                </div>
              ) : (
                <p className="m-0 rounded-xl border border-dashed border-border bg-card px-4 py-6 text-center text-[13px] text-muted-foreground">
                  No indexed files yet — run Sync Links or check the file index roots.
                </p>
              )}
            </section>
          </div>
        )}

        <div
          className={cn(
            'mt-4 flex flex-wrap justify-start gap-2',
            isEmpty && 'hidden',
          )}
          aria-label="Filter by source"
          hidden={isEmpty}
        >
          <button
            type="button"
            className={chipClass(selectedSources.length === 0)}
            onClick={() => setSelectedSources([])}
          >
            All sources
          </button>
          {sourceOptions.map(([source, count]) => (
            <button
              key={source}
              type="button"
              className={chipClass(selectedSources.includes(source))}
              aria-pressed={selectedSources.includes(source)}
              title={`Show only ${source} files`}
              onClick={() => toggleSource(source)}
            >
              {source} <span className="ml-1 text-muted-foreground">{count.toLocaleString()}</span>
            </button>
          ))}
        </div>

        <div
          className={cn(
            'mt-2 flex flex-wrap justify-start gap-2',
            isEmpty && 'hidden',
          )}
          aria-label="Filter by file type"
          hidden={isEmpty}
        >
          <button
            type="button"
            className={chipClass(ext === '')}
            onClick={() => setExt('')}
          >
            All types
          </button>
          {extOptions.map(([value, count]) => (
            <button
              key={value}
              type="button"
              className={chipClass(ext === value)}
              aria-pressed={ext === value}
              onClick={() => setExt(ext === value ? '' : value)}
            >
              .{value} <span className="ml-1 text-muted-foreground">{count.toLocaleString()}</span>
            </button>
          ))}
          {hiddenExts.length > 0 && (
            <button
              type="button"
              className={cn(CHIP_BTN_CLASS, 'border-border bg-card text-secondary-foreground hover:border-faint')}
              aria-expanded={showAllTypes}
              title={
                showAllTypes
                  ? 'Show only the most common file types again'
                  : `Reveal ${hiddenExts.length} more file ${hiddenExts.length === 1 ? 'type' : 'types'} for this query`
              }
              onClick={() => setShowAllTypes((value) => !value)}
            >
              {showAllTypes
                ? 'Fewer types'
                : `More types (${hiddenExtFiles.toLocaleString()} file${hiddenExtFiles === 1 ? '' : 's'})`}
            </button>
          )}
        </div>
      </section>

      {debounced && (unified || unifiedLoading) && (
        <section
          aria-label="Unified workspace matches"
          className="mx-auto w-[min(1080px,100%)] px-2 pt-1"
        >
          <div className="rounded-xl border border-border bg-card p-3.5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <span className="mr-1 text-[13px] font-semibold text-ink">Instant matches</span>
                {([
                  ['all', 'All'],
                  ['record', 'Records'],
                  ['letter', 'Letters'],
                  ['file', 'Files'],
                  ['ocr', 'Letter text'],
                ] as const).map(([key, label]) => {
                  const count =
                    key === 'all'
                      ? unified
                        ? Object.values(unified.counts).reduce((a, b) => a + b, 0)
                        : 0
                      : (unified?.counts?.[key] ?? 0);
                  return (
                    <button
                      key={key}
                      type="button"
                      onClick={() => setUnifiedKind(key)}
                      className={cn(
                        'cursor-pointer rounded-full border px-2.5 py-0.5 text-[12px] transition-colors',
                        unifiedKind === key
                          ? 'border-primary bg-primary font-semibold text-primary-foreground'
                          : 'border-border bg-header text-secondary-foreground hover:border-faint',
                      )}
                    >
                      {label}
                      {unified ? <span className="ml-1 opacity-75 tabular-nums">{count}</span> : null}
                    </button>
                  );
                })}
              </div>
              <span className="text-[11.5px] text-muted-foreground tabular-nums">
                {unifiedLoading ? 'Searching…' : unified ? `${unified.tookMs.toFixed(1)} ms` : ''}
              </span>
            </div>
            {unified && unified.items.length > 0 ? (
              <div className="grid grid-cols-1 gap-1.5 sm:grid-cols-2">
                {unified.items.slice(0, 8).map((hit) => {
                  const Icon =
                    hit.kind === 'letter'
                      ? ScrollText
                      : hit.kind === 'record'
                        ? PenTool
                        : hit.kind === 'ocr'
                          ? ScanText
                          : FileText;
                  return (
                    <button
                      key={`${hit.kind}-${hit.id}-${hit.ref}`}
                      type="button"
                      onClick={() => openUnifiedHit(hit)}
                      className="flex cursor-pointer items-start gap-2.5 rounded-lg border border-border bg-background px-3 py-2 text-left transition-colors hover:border-accent-blue hover:bg-header"
                    >
                      <span className="mt-0.5 flex size-6 shrink-0 items-center justify-center rounded-md bg-link-blue text-accent-blue">
                        <Icon size={13} aria-hidden="true" />
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-center gap-1.5">
                          <span className="truncate text-[13px] font-semibold text-ink">
                            {highlight(hit.title)}
                          </span>
                          {hit.ref && (
                            <span className="shrink-0 rounded bg-chip px-1.5 py-0.5 text-[10.5px] font-semibold text-secondary-foreground">
                              {hit.ref}
                            </span>
                          )}
                        </span>
                        <span className="block truncate text-[11.5px] text-muted-foreground">
                          {hit.snippet || hit.subtitle}
                        </span>
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : !unifiedLoading ? (
              <p className="m-0 py-1 text-[12.5px] text-muted-foreground">
                No {unifiedKind === 'all' ? 'workspace' : unifiedKind} matches for “{debounced}”.
              </p>
            ) : null}
          </div>
        </section>
      )}

      <section
        className={cn(
          'mx-auto w-[min(1080px,100%)] px-2 pt-1.5 pb-5',
          isEmpty && 'hidden',
        )}
        aria-busy={loading}
        hidden={isEmpty}
      >
        <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
          <h3 className="m-0 text-base text-ink">
            {heading}
            <span className="ml-2 text-[13px] font-normal text-muted-foreground" aria-live="polite">
              {loading
                ? 'Searching…'
                : `${total.toLocaleString()} file${total === 1 ? '' : 's'}`}
            </span>
          </h3>
          <div className="flex flex-wrap items-center gap-2">
            {onAddItems && (
              <Button
                type="button"
                size="sm"
                variant="outline"
                disabled={items.length === 0}
                title={`Adds the ${items.length} file(s) currently loaded — not all ${total.toLocaleString()} matches. Use Load more to fetch the rest first.`}
                onClick={() => onAddItems(items.map(fileBasketItem))}
              >
                Add {items.length.toLocaleString()} shown
              </Button>
            )}
            <div
              className="inline-flex overflow-hidden rounded-full border border-border bg-card"
              role="group"
              aria-label="Result view"
            >
              {VIEW_OPTIONS.map(({ id, label, Icon }) => (
                <button
                  key={id}
                  type="button"
                  aria-pressed={view === id}
                  aria-label={`${label} view`}
                  title={`${label} view`}
                  onClick={() => setView(id)}
                  className={cn(
                    'inline-flex cursor-pointer items-center border-0 px-2.5 py-1.5 text-[13px]',
                    view === id
                      ? 'bg-primary font-semibold text-primary-foreground'
                      : 'bg-transparent text-secondary-foreground hover:bg-header hover:text-ink',
                  )}
                >
                  <Icon size={15} aria-hidden="true" />
                </button>
              ))}
            </div>
            <Select value={sortChoice} onValueChange={(value) => setSortChoice(value as SortChoice)}>
              <SelectTrigger className="h-8 max-w-[220px]" aria-label="Sort files">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="relevance">Best match</SelectItem>
                <SelectItem value="newest">Newest first</SelectItem>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="oldest">Oldest first</SelectItem>
                <SelectItem value="largest">Largest first</SelectItem>
                <SelectItem value="smallest">Smallest first</SelectItem>
              </SelectContent>
            </Select>
          </div>
        </div>

        {error && (
          <div
            role="alert"
            className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[var(--pill-red-border)] bg-danger-bg px-3.5 py-2.5"
          >
            <span className="text-accent-red">{error}</span>
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => setRetryNonce((value) => value + 1)}
            >
              Retry
            </Button>
          </div>
        )}

        {items.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-lg border border-border bg-card px-5 py-9 text-center">
            {loading ? (
              <p className="m-0 text-sm text-muted-foreground">Searching…</p>
            ) : error ? (
              <p className="m-0 text-sm text-muted-foreground">
                Could not load files — use Retry above.
              </p>
            ) : debounced || ext || selectedSources.length > 0 ? (
              <>
                <p className="m-0 text-sm text-muted-foreground">
                  No files match{debounced ? ` “${debounced}”` : ''}
                  {ext ? ` of type .${ext}` : ''}
                  {selectedSources.length > 0
                    ? ` in ${selectedSources.join(', ')}`
                    : ''}{' '}
                  — try fewer words or a different term.
                </p>
                <Button type="button" variant="outline" onClick={clearAll}>
                  Clear search
                </Button>
              </>
            ) : (
              <p className="m-0 text-sm text-muted-foreground">No files are indexed yet.</p>
            )}
          </div>
        ) : (
          <>
            {view === 'table' ? (
              <div className="overflow-hidden rounded-lg border border-border bg-card">
                <Table
                  wrapperClassName="max-h-[min(62vh,640px)]"
                  className="w-full table-fixed border-collapse text-sm"
                >
                  <colgroup>
                    {onToggleBasket && <col style={{ width: 52 }} />}
                    <col style={{ width: '40%' }} />
                    <col style={{ width: '27%' }} />
                    <col style={{ width: '12%' }} />
                    <col style={{ width: '13%' }} />
                    <col style={{ width: '12%' }} />
                  </colgroup>
                  <TableHeader>
                    <TableRow className="hover:bg-transparent">
                      {onToggleBasket && (
                        <TableHead
                          className="sticky top-0 z-1 w-9 bg-header text-center text-[13px] font-semibold text-secondary-foreground"
                          title="Add to basket"
                        >
                          Basket
                        </TableHead>
                      )}
                      <TableHead className="sticky top-0 z-1 bg-header text-[11px] font-semibold tracking-[0.02em] text-muted-foreground uppercase">Name</TableHead>
                      <TableHead className="sticky top-0 z-1 bg-header text-[11px] font-semibold tracking-[0.02em] text-muted-foreground uppercase">Folder</TableHead>
                      <TableHead className="sticky top-0 z-1 bg-header text-[11px] font-semibold tracking-[0.02em] text-muted-foreground uppercase">Size</TableHead>
                      <TableHead className="sticky top-0 z-1 bg-header text-[11px] font-semibold tracking-[0.02em] text-muted-foreground uppercase">Modified</TableHead>
                      <TableHead className="sticky top-0 z-1 bg-header text-[11px] font-semibold tracking-[0.02em] text-muted-foreground uppercase">Drive</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {groupedBySource.map((group) => (
                      <Fragment key={group.source}>
                        <TableRow className="cursor-default hover:bg-transparent [&>td]:border-b [&>td]:border-border [&>td]:bg-header">
                          <TableCell colSpan={onToggleBasket ? 6 : 5} className="max-w-none">
                            <span className="font-semibold text-ink">{group.source}</span>{' '}
                            <span className="text-[12.5px] font-normal text-muted-foreground">
                              {group.items.length} shown
                            </span>
                          </TableCell>
                        </TableRow>
                        {group.items.map((item) => renderTableRow(item))}
                      </Fragment>
                    ))}
                  </TableBody>
                </Table>
              </div>
            ) : view === 'list' ? (
              groupedBySource.map((group, index) => (
                <section key={group.source} className={cn(index > 0 && 'mt-[22px]')}>
                  {renderGroupHead(group.source, group.items.length)}
                  <div className="flex flex-col gap-2">
                    {group.items.map((item) => renderListRow(item))}
                  </div>
                </section>
              ))
            ) : (
              groupedBySource.map((group, index) => (
                <section key={group.source} className={cn(index > 0 && 'mt-[22px]')}>
                  {renderGroupHead(group.source, group.items.length)}
                  <div className="grid grid-cols-[repeat(auto-fill,minmax(320px,1fr))] gap-3 max-[600px]:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
                    {group.items.map((item) => renderCard(item))}
                  </div>
                </section>
              ))
            )}

            {items.length < total && (
              <div className="flex items-center justify-center gap-3.5 pt-4.5 pb-1">
                <span className="text-sm text-muted-foreground">
                  Showing {items.length.toLocaleString()} of {total.toLocaleString()}
                </span>
                <Button type="button" variant="outline" disabled={appending} onClick={loadMore}>
                  {appending ? 'Loading…' : 'Load more'}
                </Button>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
