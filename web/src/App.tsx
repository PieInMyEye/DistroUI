import { Suspense, lazy, startTransition, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Clock,
  FileSearch,
  FileSpreadsheet,
  FileText,
  LayoutDashboard,
  Maximize2,
  Minimize2,
  Moon,
  Package,
  PanelLeftClose,
  PanelLeftOpen,
  PenTool,
  ScrollText,
  Search,
  Settings,
  ShoppingBasket,
  Sun,
} from 'lucide-react';
import {
  getMeta,
  getPendingSummary,
  invalidateFileCache,
  invalidateLetterCache,
} from './api';
import { invalidateAllPdfs } from './components/PdfViewer';
import type { LetterItem, Meta, PendingSummary, RecordItem, StaleItem } from './types';
import { basketKey, mergeBasketItems, type BasketItem } from './basket';
import { cn } from './lib/utils';
import {
  FILE_SOURCES,
  categoryIndexForSource,
  categorySourceLabel,
  type FileSource,
} from './lib/files';
import CommandPalette from './components/CommandPalette';
import ExcelDialog from './components/ExcelDialog';
import ExperienceMagicView from './components/ExperienceMagicView';
import FileViewer from './components/FileViewer';
import FileFocusPage, { type FocusTarget } from './components/FileFocusPage';
import SelectionPanel from './components/SelectionPanel';
import ViewSkeleton from './components/ViewSkeleton';
import { useNotify } from './components/ToastHost';
import { Button } from './components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from './components/ui/dropdown-menu';
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from './components/ui/tooltip';
import { useDetailWidth } from './useDetailWidth';
import type { LettersSeed } from './components/LettersWorkspace';
import type { PendingSeed } from './components/PendingView';
import type { SearchSeed } from './components/SearchView';

/*
 * Every view except the landing page loads on first visit: the first
 * paint ships the shell + Find files only, and the heavy chunks
 * (charts, tables, letter search) arrive behind a skeleton exactly when
 * the user opens them.
 */
const DashboardView = lazy(() => import('./components/DashboardView'));
const FilesView = lazy(() => import('./components/FilesView'));
const LettersWorkspace = lazy(() => import('./components/LettersWorkspace'));
const PendingView = lazy(() => import('./components/PendingView'));
const SearchView = lazy(() => import('./components/SearchView'));

type Tab =
  | 'experience'
  | 'dashboard'
  | 'pending'
  | 'files'
  | 'letters'
  | 'search';

type Theme = 'light' | 'dark';
type Density = 'comfortable' | 'compact';

interface ViewerState {
  fileId: number;
  siblings: number[];
}

const NAV_ITEMS: { tab: Tab; label: string; Icon: typeof LayoutDashboard }[] = [
  { tab: 'experience', label: 'Find files', Icon: FileSearch },
  { tab: 'dashboard', label: 'Overview', Icon: LayoutDashboard },
  { tab: 'pending', label: 'Pending', Icon: Clock },
];

type LibraryItem = {
  label: string;
  Icon: typeof LayoutDashboard;
  source: FileSource;
};

const LIBRARY_ITEMS: LibraryItem[] = [
  { label: 'Letters', Icon: ScrollText, source: 'Letters' },
  { label: 'Drawings', Icon: PenTool, source: 'Drawings' },
  { label: 'Documents', Icon: FileText, source: 'Documents' },
  { label: 'Materials', Icon: Package, source: 'Materials' },
];

function isFileSource(value: string): value is FileSource {
  return (FILE_SOURCES as readonly string[]).includes(value);
}

const SIDEBAR_ITEM_CLASS =
  'group relative flex w-full cursor-pointer items-center gap-2.5 rounded-[8px] border border-transparent px-2.5 py-[7px] text-left text-[13px] tracking-[-0.012em] text-secondary-foreground transition-colors hover:bg-foreground/[0.055] hover:text-ink';

const SIDEBAR_ITEM_ACTIVE_CLASS =
  'border-border bg-card font-semibold text-ink hover:bg-card';

const SIDEBAR_ITEM_COLLAPSED_CLASS =
  'mx-auto size-9 justify-center gap-0 p-0';

/** Pending/stale count shown as tabular text when expanded or a crisp dot when collapsed. */
function SidebarBadge({
  pending,
  stale,
  collapsed,
  active,
}: {
  pending: number;
  stale: number;
  collapsed: boolean;
  active: boolean;
}) {
  if (pending <= 0) return null;
  if (collapsed) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'pointer-events-none absolute top-[5px] right-[5px] size-[7px] rounded-full ring-2',
          active ? 'ring-card' : 'ring-sidebar',
          stale > 0 ? 'bg-accent-red' : 'bg-accent-blue',
        )}
      />
    );
  }
  return (
    <span className="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] font-semibold whitespace-nowrap tabular-nums text-muted-foreground">
      <span>{pending}</span>
      {stale > 0 && (
        <span className="text-accent-red">&middot; {stale}</span>
      )}
    </span>
  );
}

/** Shared nav button with optional right-side tooltip when the rail is collapsed. */
function SidebarNavItem({
  label,
  Icon,
  active,
  collapsed,
  pending = 0,
  stale = 0,
  tooltipText,
  ariaLabel,
  onClick,
}: {
  label: string;
  Icon: typeof LayoutDashboard;
  active: boolean;
  collapsed: boolean;
  pending?: number;
  stale?: number;
  tooltipText: string;
  ariaLabel: string;
  onClick: () => void;
}) {
  const button = (
    <button
      type="button"
      aria-label={ariaLabel}
      aria-current={active ? 'page' : undefined}
      title={collapsed ? undefined : pending > 0 ? tooltipText : undefined}
      onClick={onClick}
      className={cn(
        SIDEBAR_ITEM_CLASS,
        collapsed && SIDEBAR_ITEM_COLLAPSED_CLASS,
        active && SIDEBAR_ITEM_ACTIVE_CLASS,
      )}
    >
      <Icon
        size={16}
        aria-hidden="true"
        className={cn(
          'shrink-0 transition-colors',
          active
            ? 'text-accent-blue'
            : 'text-muted-foreground group-hover:text-ink',
        )}
      />
      {!collapsed && <span className="min-w-0 truncate">{label}</span>}
      <SidebarBadge
        pending={pending}
        stale={stale}
        collapsed={collapsed}
        active={active}
      />
    </button>
  );

  if (!collapsed) return button;
  return (
    <Tooltip>
      <TooltipTrigger asChild>{button}</TooltipTrigger>
      <TooltipContent side="right" sideOffset={10} className="font-normal">
        <div className="flex items-center gap-2">
          <span className="font-semibold text-ink">{label}</span>
          {pending > 0 && (
            <span className="text-[11px] tabular-nums text-muted-foreground">
              {pending} pending
              {stale > 0 && (
                <span className="text-accent-red"> &middot; {stale} stale</span>
              )}
            </span>
          )}
        </div>
      </TooltipContent>
    </Tooltip>
  );
}

/* First-paint shell: mirrors the real layout so the swap cannot jump. */
function BootSkeleton() {
  return (
    <div className="grid h-full min-h-0 grid-rows-[44px_minmax(0,1fr)]">
      <div className="flex h-11 items-center gap-2 bg-nav px-3" aria-hidden="true">
        <span className="size-4 rounded-[4px] bg-white/25" />
        <span className="skeleton h-3 w-20 rounded" />
      </div>
      <div className="grid min-h-0 grid-cols-[224px_minmax(0,1fr)] max-[880px]:grid-cols-[64px_minmax(0,1fr)]">
        <aside
          className="flex min-h-0 flex-col gap-2 border-r border-border bg-sidebar px-2.5 py-3"
          aria-hidden="true"
        >
          {[0, 1, 2, 3, 4, 5].map((row) => (
            <div key={row} className="skeleton h-7 rounded-[8px]" />
          ))}
        </aside>
        <div className="flex min-h-0 min-w-0 flex-col gap-3 px-6 py-4 max-[600px]:px-3">
          <div className="skeleton h-7 w-52 rounded-md" />
          <ViewSkeleton className="px-0" />
        </div>
      </div>
    </div>
  );
}

/**
 * Web shell: sidebar navigation, a ⌘K palette over records + files, and
 * theme/density settings. Find files leads the nav and opens first.
 * The web client is read-only: it can select items, collect them in the
 * basket and export them, but never composes or sends email (that stays in
 * the desktop app). Dashboard Explore and the Drawings/Documents/Materials
 * sidebar shortcuts all open the same category-filtered Search view;
 * Letters has its own sidebar destination with Browse / Search /
 * Timeline sub-views. Content tabs stay mounted once visited (hidden
 * via CSS) so filters survive tab switches.
 */
export default function App() {
  const [meta, setMeta] = useState<Meta | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [summary, setSummary] = useState<PendingSummary>({
    pending: 0,
    stale: 0,
    letters_pending: 0,
    letters_stale: 0,
    by_category: {},
    stale_by_category: {},
  });
  const [tab, setTab] = useState<Tab>('experience');
  const [focusMode, setFocusMode] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState<boolean>(() => {
    try { return window.localStorage.getItem('ed-sidebar-collapsed') === 'true'; } catch { return false; }
  });
  const [isNarrow, setIsNarrow] = useState<boolean>(() => {
    try { return window.matchMedia('(max-width: 880px)').matches; } catch { return false; }
  });
  const effectiveCollapsed = sidebarCollapsed || isNarrow;
  const [mounted, setMounted] = useState<Record<Tab, boolean>>({
    experience: true,
    dashboard: false,
    pending: false,
    files: false,
    letters: false,
    search: false,
  });
  const [refreshNonce, setRefreshNonce] = useState(0);
  const [filesNonce, setFilesNonce] = useState(0);
  const [viewer, setViewer] = useState<ViewerState | null>(null);
  const parseFocusHash = (hash: string): FocusTarget | null => {
    const match = hash.match(/^#(file|record|letter)\/(\d+)$/);
    if (!match) return null;
    return { kind: match[1] as FocusTarget['kind'], id: Number(match[2]) };
  };
  const [focusTarget, setFocusTarget] = useState<FocusTarget | null>(() =>
    parseFocusHash(window.location.hash),
  );
  useEffect(() => {
    const sync = () => setFocusTarget(parseFocusHash(window.location.hash));
    window.addEventListener('popstate', sync);
    return () => window.removeEventListener('popstate', sync);
  }, []);
  const openFocusTarget = useCallback((next: FocusTarget) => {
    window.history.pushState({ fileFocus: true }, '', `#${next.kind}/${next.id}`);
    setFocusTarget(next);
  }, []);
  const openFocusFile = useCallback(
    (fileId: number) => openFocusTarget({ kind: 'file', id: fileId }),
    [openFocusTarget],
  );
  const openFocusRecord = useCallback(
    (record: RecordItem) => {
      const linkedFileId = record.local.files?.[0]?.id;
      openFocusTarget(
        typeof linkedFileId === 'number'
          ? { kind: 'file', id: linkedFileId }
          : { kind: 'record', id: record.id },
      );
    },
    [openFocusTarget],
  );
  const openFocusLetter = useCallback(
    (letter: LetterItem) => {
      openFocusTarget(
        typeof letter.file_id === 'number'
          ? { kind: 'file', id: letter.file_id }
          : { kind: 'letter', id: letter.id },
      );
    },
    [openFocusTarget],
  );
  const closeFocusFile = useCallback(() => {
    if (window.history.state?.fileFocus) window.history.back();
    else {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
      setFocusTarget(null);
    }
  }, []);

  const [paletteOpen, setPaletteOpen] = useState(false);
  const [excelOpen, setExcelOpen] = useState(false);
  const [basketOpen, setBasketOpen] = useState(false);
  const [basket, setBasket] = useState<BasketItem[]>([]);
  const basketRef = useRef<BasketItem[]>(basket);
  basketRef.current = basket;

  // Earlier builds persisted the basket, but its entries are snapshot ids:
  // a workbook edit while the app was closed shifts them and the SSE clear
  // never fires. Start empty (the live clear below still covers open tabs)
  // and drop the stale key.
  useEffect(() => {
    try {
      window.localStorage.removeItem('ed-basket-v1');
    } catch {
      /* storage unavailable: nothing stale to clear */
    }
  }, []);
  const [settingsOpen, setSettingsOpen] = useState(false);
  // Detail-pane width shared by the Search and Letters layouts.
  const [detailWidth, setDetailWidth] = useDetailWidth();

  const [theme, setTheme] = useState<Theme>(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem('ed-theme');
    } catch {
      /* storage can be unavailable in private or embedded contexts */
    }
    if (saved === 'light' || saved === 'dark') return saved;
    return window.matchMedia?.('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  const [density, setDensity] = useState<Density>(() => {
    let saved: string | null = null;
    try {
      saved = window.localStorage.getItem('ed-density');
    } catch {
      /* use the compact default when storage is unavailable */
    }
    return saved === 'comfortable' ? 'comfortable' : 'compact';
  });

  useEffect(() => {
    try { window.localStorage.setItem('ed-sidebar-collapsed', String(sidebarCollapsed)); } catch { /* storage is optional */ }
  }, [sidebarCollapsed]);

  useEffect(() => {
    if (typeof window.matchMedia !== 'function') return undefined;
    const mq = window.matchMedia('(max-width: 880px)');
    const onChange = (event: MediaQueryListEvent) => setIsNarrow(event.matches);
    setIsNarrow(mq.matches);
    mq.addEventListener('change', onChange);
    return () => mq.removeEventListener('change', onChange);
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    root.dataset.theme = theme;
    try {
      window.localStorage.setItem('ed-theme', theme);
    } catch {
      /* the current theme still works without persistence */
    }
    // Crossfade the palette for a beat (see globals.css .theme-anim).
    root.classList.add('theme-anim');
    const timer = window.setTimeout(() => root.classList.remove('theme-anim'), 280);
    return () => window.clearTimeout(timer);
  }, [theme]);

  useEffect(() => {
    document.documentElement.dataset.density = density;
    try {
      window.localStorage.setItem('ed-density', density);
    } catch {
      /* density still applies for this session */
    }
  }, [density]);

  const openFile = useCallback((fileId: number, siblings?: number[]) => {
    setViewer({ fileId, siblings: siblings ?? [] });
  }, []);

  // Toasts live in <ToastProvider> (see ToastHost): notify is one stable
  // function, so status messages never re-render this shell.
  const notify = useNotify();

  const toggleBasket = useCallback(
    (item: BasketItem) => {
      const key = basketKey(item);
      setBasket((current) => {
        if (current.some((entry) => basketKey(entry) === key)) {
          return current.filter((entry) => basketKey(entry) !== key);
        }
        return [...current, item];
      });
    },
    [],
  );

  const addBasketItems = useCallback(
    (items: BasketItem[]) => {
      if (items.length === 0) return;
      setBasket((current) => {
        const merged = mergeBasketItems(current, items);
        const added = merged.length - current.length;
        if (added === 0) {
          notify('Those item(s) are already in the basket.', 'info');
          return current;
        }
        notify(`Added ${added} item(s) to the basket (${merged.length} total).`);
        return merged;
      });
    },
    [notify],
  );

  const removeBasketItem = useCallback((item: BasketItem) => {
    const key = basketKey(item);
    setBasket((current) => current.filter((entry) => basketKey(entry) !== key));
  }, []);

  const clearBasket = useCallback(() => setBasket([]), []);

  const basketRecordIds = useMemo(
    () => new Set(basket.filter((item) => item.kind === 'record').map((item) => item.id)),
    [basket],
  );
  const basketLetterIds = useMemo(
    () => new Set(basket.filter((item) => item.kind === 'letter').map((item) => item.id)),
    [basket],
  );
  const basketFileIds = useMemo(
    () => new Set(basket.filter((item) => item.kind === 'file').map((item) => item.id)),
    [basket],
  );

  const refreshSummary = useCallback(async () => {
    try {
      setSummary(await getPendingSummary());
    } catch {
      /* the next action will surface real failures */
    }
  }, []);

  /* Bootstrap ------------------------------------------------------------ */
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedMeta, loadedSummary] = await Promise.allSettled([
        getMeta(),
        getPendingSummary(),
      ]);
      if (cancelled) return;
      if (loadedMeta.status === 'rejected') {
        setLoadError(
          loadedMeta.reason instanceof Error
            ? loadedMeta.reason.message
            : 'Could not reach the API server.',
        );
        return;
      }

      // Pending counts are useful, but they must not make an otherwise
      // healthy records workspace look offline.
      setMeta(loadedMeta.value);
      if (loadedSummary.status === 'fulfilled') {
        setSummary(loadedSummary.value);
      } else {
        notify('Records loaded, but pending counts could not be refreshed.', 'info');
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [notify]);

  /* Live updates over SSE -------------------------------------------------- */
  useEffect(() => {
    if (typeof EventSource === 'undefined') return undefined;
    const source = new EventSource('/api/events');
    source.addEventListener('data_loaded', () => {
      invalidateFileCache();
      invalidateLetterCache();
      invalidateAllPdfs();
      setRefreshNonce((value) => value + 1);
      void refreshSummary();
      // Snapshot ids can shift when a workbook changes, so a basket built
      // from them is cleared rather than risking the wrong rows exported.
      if (basketRef.current.length > 0) {
        setBasket([]);
        notify('Workbooks changed — selection basket cleared.', 'info');
      } else {
        notify('Workbooks changed — data refreshed.', 'info');
      }
    });
    source.addEventListener('files_updated', () => {
      invalidateFileCache();
      invalidateLetterCache();
      invalidateAllPdfs();
      setFilesNonce((value) => value + 1);
    });
    source.addEventListener('sync_done', (event) => {
      const data = JSON.parse((event as MessageEvent<string>).data) as { success: boolean };
      if (data.success) notify('Drive links synced — records refreshed.');
    });
    return () => source.close();
  }, [notify, refreshSummary]);

  useEffect(() => {
    if (!focusMode) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setFocusMode(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusMode]);

  /* ⌘K / Ctrl+K & ⌘B / Ctrl+B ------------------------------------------------ */
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.ctrlKey || event.metaKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === 'k') {
        event.preventDefault();
        setPaletteOpen((value) => !value);
        return;
      }
      if (key === 'b' && !event.shiftKey) {
        const target = event.target as HTMLElement | null;
        const tag = target?.tagName;
        if (
          tag === 'INPUT' ||
          tag === 'TEXTAREA' ||
          tag === 'SELECT' ||
          target?.isContentEditable
        ) {
          return;
        }
        event.preventDefault();
        setSidebarCollapsed((value) => !value);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const [searchSeed, setSearchSeed] = useState<SearchSeed>({ cfgIndex: -1, text: '', nonce: 0 });
  const [activeLibrarySource, setActiveLibrarySource] = useState<FileSource | null>(null);
  const [pendingSeed, setPendingSeed] = useState<PendingSeed>({ cfgIndex: -1, nonce: 0 });
  const [lettersSeed, setLettersSeed] = useState<LettersSeed>({ nonce: 0 });

  /* Navigation ------------------------------------------------------------- */

  const goToTab = useCallback((next: Tab) => {
    // Transitions keep the click itself responsive while a heavy view
    // (first-time chunk fetch + first render) is being mounted.
    startTransition(() => {
      setTab(next);
      setMounted((current) => (current[next] ? current : { ...current, [next]: true }));
    });
  }, []);

  const updateActiveLibrarySource = useCallback(
    (cfgIndex: number) => {
      const category = meta?.categories.find((item) => item.index === cfgIndex);
      const source = category ? categorySourceLabel(category.display_name) : '';
      setActiveLibrarySource(isFileSource(source) ? source : null);
    },
    [meta],
  );

  // Keep the library highlight in sync with every Dashboard/palette deep link.
  useEffect(() => {
    if (searchSeed.nonce !== 0) updateActiveLibrarySource(searchSeed.cfgIndex);
  }, [searchSeed, updateActiveLibrarySource]);

  const goPending = useCallback(
    (cfgIndex: number) => {
      setPendingSeed((seed) => ({ cfgIndex, nonce: seed.nonce + 1 }));
      goToTab('pending');
    },
    [goToTab],
  );

  /** Entering Letters always lands on the workspace's remembered lens. */
  const openLettersTab = useCallback(() => {
    goToTab('letters');
  }, [goToTab]);
  const goExplore = useCallback(
    (cfgIndex: number) => {
      setSearchSeed((seed) => ({ cfgIndex, text: '', nonce: seed.nonce + 1 }));
      goToTab('search');
    },
    [goToTab],
  );

  /** Library shortcuts use the same records Explore view as Dashboard. */
  const openLibrary = useCallback(
    (source: Exclude<FileSource, 'Letters'>) => {
      if (!meta) {
        notify('Categories are still loading.', 'info');
        return;
      }
      const cfgIndex = categoryIndexForSource(meta.categories, source);
      if (cfgIndex < 0) {
        notify(`No ${source} records category is configured.`, 'error');
        return;
      }
      setActiveLibrarySource(source);
      setSearchSeed((seed) => ({
        cfgIndex,
        text: '',
        nonce: seed.nonce + 1,
      }));
      goToTab('search');
    },
    [goToTab, meta, notify],
  );

  const openFiles = useCallback(() => goToTab('files'), [goToTab]);

  const openAllPending = useCallback(() => goPending(-1), [goPending]);

  const inspectStale = useCallback(
    (item: StaleItem) => {
      setSearchSeed((seed) => ({
        cfgIndex: item.cfg_index,
        text: item.file_no,
        nonce: seed.nonce + 1,
      }));
      goToTab('search');
    },
    [goToTab],
  );

  const goSearchStatus = useCallback(
    (status: string) => {
      setSearchSeed((seed) => ({ cfgIndex: -1, text: '', status, nonce: seed.nonce + 1 }));
      goToTab('search');
    },
    [goToTab],
  );

  /** Pending → Letters: open one chain member in the register's reader. */
  const openLetterFromPending = useCallback(
    (id: number) => {
      setLettersSeed((seed) => ({ id, lens: 'timeline', nonce: seed.nonce + 1 }));
      goToTab('letters');
    },
    [goToTab],
  );

  const goSearchLinked = useCallback(() => {
    setSearchSeed((seed) => ({ cfgIndex: -1, text: '', hasLink: true, nonce: seed.nonce + 1 }));
    goToTab('search');
  }, [goToTab]);

  const openRecordFromPalette = useCallback(
    (record: Pick<RecordItem, 'cfg_index' | 'file_no'>) => {
      setSearchSeed((seed) => ({
        cfgIndex: record.cfg_index,
        text: record.file_no,
        nonce: seed.nonce + 1,
      }));
      goToTab('search');
    },
    [goToTab],
  );

  /* Render ------------------------------------------------------------------------- */

  if (!meta) {
    if (loadError) {
      return (
        <div className="flex h-full items-center justify-center bg-background p-6">
          <section className="w-full max-w-[520px] rounded-[18px] border border-border bg-card p-7">
            <FileSearch size={24} className="mb-4 text-accent-red" aria-hidden="true" />
            <h1 className="m-0 text-[28px] leading-tight font-semibold tracking-[-0.02em] text-ink">
              DistroBGC is offline
            </h1>
            <p className="mt-3 mb-0 text-[13.5px] text-accent-red">{loadError}</p>
            <p className="mt-5 mb-2 text-[13.5px] text-muted-foreground">
              Start the API from the project folder, then reload this page:
            </p>
            <code className="block overflow-x-auto rounded-[8px] bg-muted px-3 py-2 text-[12.5px] text-secondary-foreground">
              uv run uvicorn api.app:app --port 8000
            </code>
            <Button type="button" className="mt-5" onClick={() => window.location.reload()}>
              Retry
            </Button>
          </section>
        </div>
      );
    }
    // First paint: the shell in skeleton form instead of a blank page.
    return <BootSkeleton />;
  }

  return (
    <div className="grid h-full min-h-0 grid-rows-[44px_minmax(0,1fr)]">
      {/*
       * Global nav: the one true black surface in the system. Quiet white
       * utilities only — search, basket, settings, focus — so nothing
       * competes with the content below it.
       */}
      <nav
        aria-label="Application"
        className="flex h-11 shrink-0 items-center gap-1 bg-nav px-3 text-white max-[600px]:px-2"
      >
        <button
          type="button"
          onClick={() => goToTab('experience')}
          title="DistroBGC — document control"
          className="flex min-w-0 items-center gap-2 rounded-[8px] px-1.5 py-1 transition-colors hover:bg-white/10 active:scale-[0.97]"
        >
          <FileSearch size={16} aria-hidden="true" className="shrink-0 text-white/90" />
          <span className="truncate text-[13px] font-semibold tracking-[-0.012em]">
            DistroBGC
          </span>
          <span className="hidden text-[11.5px] font-normal tracking-normal text-white/45 sm:inline">
            Document control
          </span>
        </button>

        <div className="ml-auto flex items-center gap-1">
          <Button
            type="button"
            variant="nav"
            size="sm"
            onClick={() => setPaletteOpen(true)}
            aria-label="Search all files and records (Ctrl K)"
            className="gap-2 px-2.5 max-[600px]:px-2"
          >
            <Search size={14} aria-hidden="true" />
            <span className="max-[600px]:hidden">Search all files</span>
            <kbd className="rounded-[5px] border border-white/25 px-1.5 py-px text-[10px] text-white/55 max-[600px]:hidden">
              Ctrl K
            </kbd>
          </Button>
          <Button
            type="button"
            variant="nav"
            size="icon"
            className="rounded-[8px]"
            aria-label="Import or export Excel workbooks"
            title="Import & Export Excel (.xlsx)"
            onClick={() => setExcelOpen(true)}
          >
            <FileSpreadsheet size={16} aria-hidden="true" />
          </Button>
          <Button
            type="button"
            variant="nav"
            size="icon"
            className="relative rounded-[8px]"
            aria-label={`Open selection basket (${basket.length} item(s))`}
            title={`Selection basket — ${basket.length} item${basket.length === 1 ? '' : 's'}`}
            onClick={() => setBasketOpen(true)}
          >
            <ShoppingBasket size={16} aria-hidden="true" />
            {basket.length > 0 && (
              <span className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-primary px-1 py-px text-center text-[10px] font-semibold leading-4 text-primary-foreground">
                {basket.length}
              </span>
            )}
          </Button>
          <DropdownMenu open={settingsOpen} onOpenChange={setSettingsOpen}>
            <DropdownMenuTrigger asChild>
              <Button
                type="button"
                variant="nav"
                size="icon"
                className="rounded-[8px]"
                aria-label="Settings"
                title="Settings"
              >
                <Settings size={16} aria-hidden="true" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-[236px] p-1.5">
              <DropdownMenuLabel>Appearance</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={theme}
                onValueChange={(value) => setTheme(value as Theme)}
              >
                <DropdownMenuRadioItem value="light">
                  <Sun size={14} aria-hidden="true" /> Light
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="dark">
                  <Moon size={14} aria-hidden="true" /> Dark
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
              <DropdownMenuSeparator />
              <DropdownMenuLabel>Row density</DropdownMenuLabel>
              <DropdownMenuRadioGroup
                value={density}
                onValueChange={(value) => setDensity(value as Density)}
              >
                <DropdownMenuRadioItem value="comfortable">
                  Comfort
                </DropdownMenuRadioItem>
                <DropdownMenuRadioItem value="compact">
                  Compact
                </DropdownMenuRadioItem>
              </DropdownMenuRadioGroup>
            </DropdownMenuContent>
          </DropdownMenu>
          <Button
            type="button"
            variant="nav"
            size="icon"
            className="rounded-[8px]"
            aria-pressed={focusMode}
            aria-label={focusMode ? 'Exit focus mode' : 'Enter focus mode'}
            title={focusMode ? 'Exit focus mode (Esc)' : 'Focus current tab'}
            onClick={() => setFocusMode((value) => !value)}
          >
            {focusMode ? (
              <Minimize2 size={16} aria-hidden="true" />
            ) : (
              <Maximize2 size={16} aria-hidden="true" />
            )}
          </Button>
        </div>
      </nav>

      <div
        className={cn(
          'grid min-h-0 transition-[grid-template-columns] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none',
          focusMode
            ? 'grid-cols-1'
            : effectiveCollapsed
              ? 'grid-cols-[64px_minmax(0,1fr)]'
              : 'grid-cols-[224px_minmax(0,1fr)]',
        )}
      >
        <TooltipProvider delayDuration={160} skipDelayDuration={250}>
          <aside
            id="workspace-sidebar"
            aria-label="Sidebar navigation"
            className={cn(
              'flex min-h-0 flex-col gap-1 overflow-hidden border-r border-border bg-sidebar py-3 transition-[padding] duration-200 ease-[cubic-bezier(0.2,0,0,1)] motion-reduce:transition-none',
              effectiveCollapsed ? 'px-1.5' : 'px-2.5',
              focusMode && 'hidden',
            )}
          >
            {!isNarrow && (
              <div
                className={cn(
                  'flex h-8 shrink-0 items-center pb-1',
                  effectiveCollapsed ? 'justify-center' : 'justify-between px-2',
                )}
              >
                {!effectiveCollapsed && (
                  <p className="m-0 truncate text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase">
                    Workspace
                  </p>
                )}
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setSidebarCollapsed((value) => !value)}
                      aria-expanded={!sidebarCollapsed}
                      aria-controls="workspace-sidebar"
                      aria-label={
                        sidebarCollapsed
                          ? 'Expand sidebar (Ctrl+B)'
                          : 'Collapse sidebar (Ctrl+B)'
                      }
                      className={cn(
                        'flex shrink-0 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent text-muted-foreground transition-colors hover:bg-foreground/[0.055] hover:text-ink',
                        effectiveCollapsed ? 'size-9' : 'size-7',
                      )}
                    >
                      {sidebarCollapsed ? (
                        <PanelLeftOpen size={15} aria-hidden="true" />
                      ) : (
                        <PanelLeftClose size={15} aria-hidden="true" />
                      )}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side={effectiveCollapsed ? 'right' : 'bottom'} sideOffset={8}>
                    <span>{sidebarCollapsed ? 'Expand sidebar' : 'Collapse sidebar'}</span>
                    <kbd className="ml-2 rounded-[4px] border border-border px-1 py-px text-[10px] text-muted-foreground">
                      Ctrl B
                    </kbd>
                  </TooltipContent>
                </Tooltip>
              </div>
            )}

            <div
              className={cn(
                'min-h-0 flex-1 overflow-x-hidden overflow-y-auto',
                effectiveCollapsed ? 'pr-0' : 'pr-0.5',
              )}
            >
              <nav aria-label="Views" className="flex flex-col gap-0.5">
                {NAV_ITEMS.map(({ tab: itemTab, label, Icon }) => {
                  const isPendingItem = itemTab === 'pending';
                  const pendingCount = isPendingItem
                    ? summary.pending + summary.letters_pending
                    : 0;
                  const staleCount = isPendingItem
                    ? summary.stale + summary.letters_stale
                    : 0;
                  return (
                    <SidebarNavItem
                      key={itemTab}
                      label={label}
                      Icon={Icon}
                      active={tab === itemTab}
                      collapsed={effectiveCollapsed}
                      pending={pendingCount}
                      stale={staleCount}
                      tooltipText={`${label}: ${pendingCount} pending · ${staleCount} stale (stale ≥ ${meta?.stale_days ?? '—'} days)`}
                      ariaLabel={
                        isPendingItem
                          ? `${label}: ${pendingCount} pending, ${staleCount} stale`
                          : label
                      }
                      onClick={() => goToTab(itemTab)}
                    />
                  );
                })}
              </nav>

              <div
                className={cn(
                  'my-2.5 border-t border-border',
                  effectiveCollapsed ? 'mx-auto w-6' : 'mx-2',
                )}
                aria-hidden="true"
              />
              {!effectiveCollapsed && (
                <p className="mx-2 mb-1 truncate text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase">
                  Document libraries
                </p>
              )}
              <nav aria-label="Document libraries" className="flex flex-col gap-0.5">
                {LIBRARY_ITEMS.map(({ label, Icon, source }) => {
                  const categoryIndexes = (meta?.categories ?? [])
                    .filter((category) => categorySourceLabel(category.display_name) === source)
                    .map((category) => String(category.index));
                  const pendingCount =
                    source === 'Letters'
                      ? summary.letters_pending
                      : categoryIndexes.reduce(
                          (sum, index) => sum + (summary.by_category?.[index] ?? 0),
                          0,
                        );
                  const staleCount =
                    source === 'Letters'
                      ? summary.letters_stale
                      : categoryIndexes.reduce(
                          (sum, index) => sum + (summary.stale_by_category?.[index] ?? 0),
                          0,
                        );
                  const active =
                    source === 'Letters'
                      ? tab === 'letters'
                      : tab === 'search' && activeLibrarySource === source;
                  const summaryLabel = pendingCount
                    ? `, ${pendingCount} pending${staleCount ? `, ${staleCount} stale` : ''}`
                    : '';
                  return (
                    <SidebarNavItem
                      key={label}
                      label={label}
                      Icon={Icon}
                      active={active}
                      collapsed={effectiveCollapsed}
                      pending={pendingCount}
                      stale={staleCount}
                      tooltipText={`${source === 'Letters' ? label : `Explore ${label.toLowerCase()}`}${summaryLabel}`}
                      ariaLabel={`${label}${summaryLabel}`}
                      onClick={() => {
                        if (source === 'Letters') openLettersTab();
                        else openLibrary(source);
                      }}
                    />
                  );
                })}
              </nav>
            </div>

            <div
              className={cn(
                'shrink-0 border-t border-border pt-2',
                effectiveCollapsed && 'flex justify-center',
              )}
            >
              {effectiveCollapsed ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setExcelOpen(true)}
                      aria-label="Excel import and export"
                      className={cn(
                        SIDEBAR_ITEM_CLASS,
                        SIDEBAR_ITEM_COLLAPSED_CLASS,
                        'text-muted-foreground',
                      )}
                    >
                      <FileSpreadsheet size={16} aria-hidden="true" className="shrink-0" />
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="right" sideOffset={10}>
                    Excel import / export
                  </TooltipContent>
                </Tooltip>
              ) : (
                <button
                  type="button"
                  onClick={() => setExcelOpen(true)}
                  aria-label="Excel import and export"
                  className={cn(SIDEBAR_ITEM_CLASS, 'text-[12.5px] text-muted-foreground')}
                >
                  <FileSpreadsheet size={15} aria-hidden="true" className="shrink-0" />
                  <span className="min-w-0 truncate">Excel import / export</span>
                </button>
              )}
            </div>
          </aside>
        </TooltipProvider>

        <main
          className={cn(
            'relative flex min-h-0 min-w-0 flex-col gap-2.5 px-4 py-3 max-[600px]:px-2.5',
            focusMode && 'gap-2 px-2 py-2',
          )}
        >
        {meta && (
          <>
            {mounted.dashboard && (
              <div className={cn('contents', tab !== 'dashboard' && 'hidden')}>
                <Suspense fallback={<ViewSkeleton />}>
                  <DashboardView
                    refreshNonce={refreshNonce}
                    staleDays={meta.stale_days}
                    onViewPending={goPending}
                    onExploreCategory={goExplore}
                    onInspectStale={inspectStale}
                    onSearchStatus={goSearchStatus}
                    onSearchLinked={goSearchLinked}
                    onOpenFiles={openFiles}
                    onOpenLetters={openLettersTab}
                    onNotice={notify}
                  />
                </Suspense>
              </div>
            )}
            {mounted.search && (
              <div className={cn('contents', tab !== 'search' && 'hidden')}>
                <Suspense fallback={<ViewSkeleton />}>
                  <SearchView meta={meta} refreshNonce={refreshNonce} seed={searchSeed} onNotice={notify} onOpenFile={openFile} onOpenFocus={openFocusRecord} onCategoryChange={updateActiveLibrarySource} detailWidth={detailWidth} onDetailWidthChange={setDetailWidth} basketRecordIds={basketRecordIds} onToggleBasket={toggleBasket} onAddItems={addBasketItems} title={activeLibrarySource ?? 'Records'} />
                </Suspense>
              </div>
            )}
            {mounted.pending && (
              <div className={cn('contents', tab !== 'pending' && 'hidden')}>
                <Suspense fallback={<ViewSkeleton />}>
                  <PendingView
                    meta={meta}
                    refreshNonce={refreshNonce}
                    seed={pendingSeed}
                    onNotice={notify}
                    onOpenFile={openFocusFile}
                    onOpenFocusRecord={openFocusRecord}
                    onOpenFocusLetter={openFocusLetter}
                    onOpenLetter={openLetterFromPending}
                    onAddItems={addBasketItems}
                  />
                </Suspense>
              </div>
            )}
            {mounted.letters && (
              <div className={cn('contents', tab !== 'letters' && 'hidden')}>
                <Suspense fallback={<ViewSkeleton />}>
                  <LettersWorkspace
                    meta={meta}
                    refreshNonce={refreshNonce}
                    seed={lettersSeed}
                    onNotice={notify}
                    onOpenFocus={openFocusLetter}
                    detailWidth={detailWidth}
                    onDetailWidthChange={setDetailWidth}
                    basketLetterIds={basketLetterIds}
                    onToggleBasket={toggleBasket}
                    onAddItems={addBasketItems}
                  />
                </Suspense>
              </div>
            )}
            {mounted.files && (
              <div className={cn('contents', tab !== 'files' && 'hidden')}>
                <Suspense fallback={<ViewSkeleton />}>
                  <FilesView filesNonce={filesNonce} onOpenFile={openFocusFile} onNotice={notify} basketFileIds={basketFileIds} onToggleBasket={toggleBasket} onAddItems={addBasketItems} />
                </Suspense>
              </div>
            )}
            {mounted.experience && (
              <div className={cn('contents', tab !== 'experience' && 'hidden')}>
                <ExperienceMagicView
                  meta={meta}
                  summary={summary}
                  filesNonce={filesNonce}
                  onOpenFile={openFocusFile}
                  onOpenLibrary={openLibrary}
                  onOpenLetters={openLettersTab}
                  onOpenPending={openAllPending}
                  onOpenFiles={openFiles}
                  onOpenRecord={openRecordFromPalette}
                  onOpenLetter={openLetterFromPending}
                  onOpenExcel={() => setExcelOpen(true)}
                  onNotice={notify}
                  basketFileIds={basketFileIds}
                  onToggleBasket={toggleBasket}
                  onAddItems={addBasketItems}
                />
              </div>
            )}
          </>
        )}
        </main>
      </div>

      <SelectionPanel
        open={basketOpen}
        items={basket}
        onClose={() => setBasketOpen(false)}
        onRemove={removeBasketItem}
        onClear={clearBasket}
        onOpenImport={() => setExcelOpen(true)}
        onNotice={notify}
      />

      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        onOpenRecord={openRecordFromPalette}
        onOpenFile={openFile}
        onOpenLetter={openLetterFromPending}
      />

      <ExcelDialog
        open={excelOpen}
        onClose={() => setExcelOpen(false)}
        onImported={() => {
          invalidateFileCache();
          invalidateLetterCache();
          setRefreshNonce((v) => v + 1);
          setFilesNonce((v) => v + 1);
          void refreshSummary();
        }}
        onNotice={notify}
      />

      {focusTarget !== null && (
        <FileFocusPage
          target={focusTarget}
          onBack={closeFocusFile}
          onOpenTarget={openFocusTarget}
          onOpenLetter={(id) => {
            setLettersSeed((seed) => ({ id, lens: 'timeline', nonce: seed.nonce + 1 }));
            goToTab('letters');
            closeFocusFile();
          }}
        />
      )}
      <FileViewer
        fileId={viewer?.fileId ?? null}
        siblings={viewer?.siblings ?? []}
        onNavigate={(fileId) =>
          setViewer((current) =>
            current ? { ...current, fileId } : current,
          )
        }
        onClose={() => setViewer(null)}
        onNotice={notify}
        onOpenReport={(id) => {
          setViewer(null);
          openFocusFile(id);
        }}
      />

    </div>
  );
}
