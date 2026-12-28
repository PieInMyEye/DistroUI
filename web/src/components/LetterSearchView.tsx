import { WorkspaceToolbar } from './WorkspaceToolbar';
import { PaneRail } from './PaneBar';
import { PercentagePaneSplitter } from './Splitter';
import './letter-search.css';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type PointerEvent as ReactPointerEvent,
  type ReactNode,
} from 'react';
import {
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Copy,
  ExternalLink,
  FileSearch,
  FileText,
  Loader2,
  Maximize2,
  MoveHorizontal,
  PanelLeftClose,
  PanelRightClose,
  RotateCcw,
  Search,
  Square,
  X,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import {
  cancelLetterSearchIndex,
  getLetterSearchPage,
  getLetterSearchStatus,
  getLetters,
  searchLetterDocuments,
  startLetterSearchIndex,
} from '../api';
import type { LetterSearchMode } from '../api';
import type {
  LetterSearchHit,
  LetterSearchPageDetail,
  LetterSearchStatus,
  WordBox,
} from '../types';
import { cn } from '../lib/utils';
import { buildLetterThreads, dayStamp, type LetterThread } from '../lib/letterThreads';
import { Checkbox } from './ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

interface LetterSearchViewProps {
  sheets: string[];
  onOpenLetter: (letterNo: string) => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
}

const PAGE_SIZE = 30;
const DEFAULT_BROWSE_PERCENT = 32;
const DEFAULT_PDF_PERCENT = 55;

function readSavedPercent(key: string, fallback: number): number {
  try {
    const saved = Number(window.localStorage.getItem(key));
    if (Number.isFinite(saved) && saved >= 15 && saved <= 85) return saved;
  } catch {
    /* ignore storage errors */
  }
  return fallback;
}

/** Zoom steps relative to the fit mode. Index FIT_ZOOM_INDEX is "fit" (100%). */
const ZOOM_STEPS = [0.5, 0.75, 1, 1.5, 2, 3];
const FIT_ZOOM_INDEX = 2;

type FitMode = 'page' | 'width';

/** Radix Select rejects empty-string items; '' filters map to this sentinel. */
const ALL = 'all';

function escapeRegExp(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Highlight the query tokens inside plain text (plain text in, React nodes out). */
function highlightedSnippet(snippet: string, query: string) {
  const tokens = [...new Set(query.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean))];
  if (tokens.length === 0) return snippet;
  const pattern = new RegExp(`(${tokens.map(escapeRegExp).join('|')})`, 'ig');
  const parts = snippet.split(pattern);
  return parts.map((part, index) =>
    tokens.some((token) => part.toLowerCase() === token) ? (
      <mark
        key={index}
        className="rounded-[3px] bg-[rgba(245,197,66,0.5)] px-px text-inherit"
      >
        {part}
      </mark>
    ) : (
      <span key={index}>{part}</span>
    ),
  );
}

/** Words on a page whose text matches any query token (for overlay boxes). */
function hitWords(detail: LetterSearchPageDetail, query: string): WordBox[] {
  const tokens = query.toLowerCase().split(/[^a-z0-9-]+/).filter(Boolean);
  if (tokens.length === 0) return [];
  const words: WordBox[] = [];
  for (const line of detail.lines) {
    for (const word of line.words) {
      const lowered = word.text.toLowerCase();
      if (tokens.some((token) => lowered.includes(token))) words.push(word);
    }
  }
  return words;
}

/** Clipboard copy that also works on plain-http (non-secure) origins. */
async function copyText(text: string): Promise<boolean> {
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(text);
      return true;
    }
  } catch {
    /* fall through to the legacy path */
  }
  try {
    const area = document.createElement('textarea');
    area.value = text;
    area.setAttribute('readonly', '');
    area.style.position = 'fixed';
    area.style.opacity = '0';
    document.body.appendChild(area);
    area.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(area);
    return ok;
  } catch {
    return false;
  }
}

interface ToolButtonProps {
  label: string;
  title?: string;
  onClick: () => void;
  disabled?: boolean;
  active?: boolean;
  children: ReactNode;
}

function ToolButton({ label, title, onClick, disabled, active, children }: ToolButtonProps) {
  return (
    <button
      type="button"
      className={cn(
        'inline-flex h-[30px] min-w-[30px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border-0 bg-transparent px-[7px] text-[12.5px] font-normal text-[var(--text-secondary)] transition-colors duration-100',
        'enabled:hover:bg-[var(--bar-bg)] enabled:hover:text-[var(--ink)]',
        'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--primary)]',
        'disabled:cursor-default disabled:opacity-35',
        active && 'bg-[var(--link-blue-bg)] text-[var(--primary)]',
      )}
      aria-label={label}
      aria-pressed={active}
      title={title ?? label}
      disabled={disabled}
      onClick={onClick}
    >
      {children}
    </button>
  );
}

/** Shared pill button styling for the preview pane header actions. */
const LP_ACTION_CLASS =
  'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--border)] bg-card px-3 text-[13px] font-semibold leading-none no-underline text-[var(--ink)] transition-colors duration-100 hover:border-[var(--input)] hover:bg-[var(--secondary)] focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--primary)]';

/**
 * Letter Search (web only): full-text search over the text read from the
 * PDFs the letters log links to — never drawings, documents or materials.
 *
 * Preview pane: opens on the first hit automatically, keeps your zoom and
 * fit mode while you move between results, scrolls straight to the first
 * matching word, and lets you step through every match on the page.
 * Browse and preview panes are draggable; the preview defaults to 90% of
 * the workspace, and enabling text splits that area evenly. The text pane
 * can be closed to give the PDF the full preview width again.
 *
 * Shortcuts: ↑/↓ results · ←/→ pages · + / − zoom · 0 fit · Esc close · / search
 */
export default function LetterSearchView({
  sheets,
  onOpenLetter,
  onNotice,
}: LetterSearchViewProps) {
  const [status, setStatus] = useState<LetterSearchStatus | null>(null);
  const [search, setSearch] = useState('');
  const [debounced, setDebounced] = useState('');
  const [lot, setLot] = useState('');
  const [sheet, setSheet] = useState('');
  const [review, setReview] = useState('');
  const [mode, setMode] = useState<LetterSearchMode>(() => {
    try {
      const saved = window.localStorage.getItem('ed-lsearch-mode');
      return saved === 'all' || saved === 'any' ? saved : 'phrase';
    } catch {
      return 'phrase';
    }
  });
  const [forceUnwarp, setForceUnwarp] = useState(false);
  const [items, setItems] = useState<LetterSearchHit[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [detail, setDetail] = useState<LetterSearchPageDetail | null>(null);
  const [detailHit, setDetailHit] = useState<LetterSearchHit | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [starting, setStarting] = useState(false);
  const [fitMode, setFitMode] = useState<FitMode>('width');
  const [zoomIdx, setZoomIdx] = useState(FIT_ZOOM_INDEX);
  const [showText, setShowText] = useState(false);
  const [listOpen, setListOpen] = useState(true);
  const [browsePercent, setBrowsePercent] = useState(() =>
    readSavedPercent('ed-lsearch-browse-pct', DEFAULT_BROWSE_PERCENT),
  );
  const [pdfPercent, setPdfPercent] = useState(() =>
    readSavedPercent('ed-lsearch-pdf-pct', DEFAULT_PDF_PERCENT),
  );
  useEffect(() => {
    try {
      window.localStorage.setItem('ed-lsearch-browse-pct', String(browsePercent));
    } catch {
      /* ignore */
    }
  }, [browsePercent]);
  useEffect(() => {
    try {
      window.localStorage.setItem('ed-lsearch-pdf-pct', String(pdfPercent));
    } catch {
      /* ignore */
    }
  }, [pdfPercent]);
  const [copied, setCopied] = useState(false);
  const [activeMatch, setActiveMatch] = useState(0);
  const [loadedUrl, setLoadedUrl] = useState('');
  const [failedUrl, setFailedUrl] = useState('');
  const [panning, setPanning] = useState(false);
  const [searchNonce, setSearchNonce] = useState(0);
  /** Filter key for which the user closed the preview (no auto-reopen). */
  const [dismissedKey, setDismissedKey] = useState('');
  const wasRunning = useRef(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const requestRef = useRef(0);
  const smoothScrollRef = useRef(false);
  const panRef = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  const keyHandlerRef = useRef<(event: KeyboardEvent) => void>(() => undefined);

  const filterKey = `${debounced}|${lot}|${sheet}|${review}|${mode}`;

  const loadStatus = useCallback(async () => {
    try {
      setStatus(await getLetterSearchStatus());
    } catch (loadError) {
      onNotice(
        loadError instanceof Error ? loadError.message : 'Could not load letter-search status.',
        'error',
      );
    }
  }, [onNotice]);

  useEffect(() => {
    void loadStatus();
  }, [loadStatus]);

  // Poll while an index job runs; refresh results when it finishes.
  const jobRunning = status?.job?.state === 'running';
  useEffect(() => {
    if (!jobRunning) return undefined;
    const timer = window.setInterval(() => void loadStatus(), 2000);
    return () => window.clearInterval(timer);
  }, [jobRunning, loadStatus]);

  /*
   * A hit names a letter, not a correspondence: load the register once so a
   * result can say how many letters share its thread and jump to them. The
   * list itself stays in relevance order — threading it would reorder the
   * results, and the register is where a thread is read.
   */
  const [threads, setThreads] = useState<Map<number, LetterThread>>(new Map());
  useEffect(() => {
    let cancelled = false;
    getLetters({ sort: 'date_desc' })
      .then((page) => {
        if (!cancelled) setThreads(buildLetterThreads(page.items));
      })
      .catch(() => {
        /* the chip is context; results still work without it */
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (jobRunning) {
      wasRunning.current = true;
    } else if (wasRunning.current) {
      wasRunning.current = false;
      void loadStatus();
      setSearchNonce((value) => value + 1);
    }
  }, [jobRunning, loadStatus]);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebounced(search.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [search]);

  useEffect(() => {
    try {
      window.localStorage.setItem('ed-lsearch-mode', mode);
    } catch {
      /* storage is optional */
    }
  }, [mode]);

  useEffect(() => {
    if (!debounced) {
      setItems([]);
      setTotal(0);
      setError(null);
      return undefined;
    }
    let cancelled = false;
    setLoading(true);
    searchLetterDocuments({ q: debounced, lot, sheet, review, mode, limit: PAGE_SIZE })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setTotal(page.total);
        setError(null);
      })
      .catch((fetchError: unknown) => {
        if (!cancelled) {
          setError(fetchError instanceof Error ? fetchError.message : 'Search failed.');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [debounced, lot, sheet, review, mode, searchNonce]);

  const openDetail = useCallback(async (hit: LetterSearchHit, pageNo?: number) => {
    const requestId = requestRef.current + 1;
    requestRef.current = requestId;
    setDetailHit(hit);
    setDetailLoading(true);
    setDetailError(null);
    try {
      const next = await getLetterSearchPage(hit.document_id, pageNo ?? hit.page_no);
      if (requestId !== requestRef.current) return; // a newer request superseded this one
      setDetail(next);
      setActiveMatch(0);
    } catch (loadError) {
      if (requestId !== requestRef.current) return;
      setDetail(null);
      setDetailError(loadError instanceof Error ? loadError.message : 'Could not load that page.');
    } finally {
      if (requestId === requestRef.current) setDetailLoading(false);
    }
  }, []);

  const closeDetail = useCallback(() => {
    requestRef.current += 1; // cancel anything in flight
    setDismissedKey(filterKey);
    setDetailHit(null);
    setDetail(null);
    setDetailError(null);
    setDetailLoading(false);
  }, [filterKey]);

  // Auto-preview: the first hit of a new search opens on its own, so a
  // click is never needed just to see the page. Clicking any card (or
  // pressing ↑/↓) switches the preview; closing it sticks for that query.
  useEffect(() => {
    if (items.length === 0) {
      // No results left: do not leave a stale page on screen.
      if (!loading && detailHit) {
        requestRef.current += 1;
        setDetailHit(null);
        setDetail(null);
        setDetailError(null);
        setDetailLoading(false);
      }
      return;
    }
    if (dismissedKey === filterKey) return;
    if (detailHit && items.some((hit) => hit.chunk_id === detailHit.chunk_id)) return;
    void openDetail(items[0]);
  }, [items, loading, filterKey, dismissedKey, detailHit, openDetail]);

  const overlayWords = useMemo(
    () => (detail ? hitWords(detail, debounced) : []),
    [detail, debounced],
  );
  const matchCount = overlayWords.length;
  const activeIdx = matchCount > 0 ? Math.min(activeMatch, matchCount - 1) : -1;
  const detailKey = detail ? `${detail.document_id}:${detail.page_no}` : '';

  // Bring the active match to the centre of the stage. With no match, a new
  // page starts at the top-left. Re-centres after zoom / fit changes too.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage || !detailKey) return undefined;
    const smooth = smoothScrollRef.current;
    smoothScrollRef.current = false;
    const frame = window.requestAnimationFrame(() => {
      const target =
        activeIdx >= 0
          ? stage.querySelector<HTMLElement>(`[data-match="${activeIdx}"]`)
          : null;
      if (!target) {
        stage.scrollTo({ top: 0, left: 0 });
        return;
      }
      const stageBox = stage.getBoundingClientRect();
      const box = target.getBoundingClientRect();
      const left = stage.scrollLeft + (box.left - stageBox.left) - (stage.clientWidth - box.width) / 2;
      const top = stage.scrollTop + (box.top - stageBox.top) - (stage.clientHeight - box.height) / 2;
      stage.scrollTo({
        left: Math.max(0, left),
        top: Math.max(0, top),
        behavior: smooth ? 'smooth' : 'auto',
      });
    });
    return () => window.cancelAnimationFrame(frame);
  }, [detailKey, activeIdx, matchCount, fitMode, zoomIdx]);

  const startIndex = async (force: boolean) => {
    setStarting(true);
    try {
      await startLetterSearchIndex({ force, force_unwarp: forceUnwarp || undefined });
      onNotice(force ? 'Re-indexing every letter PDF…' : 'Indexing letter PDFs…');
      await loadStatus();
    } catch (startError) {
      onNotice(
        startError instanceof Error ? startError.message : 'Could not start indexing.',
        'error',
      );
    } finally {
      setStarting(false);
    }
  };

  const stopIndex = async () => {
    try {
      await cancelLetterSearchIndex();
      onNotice('Stopping after the current page…', 'info');
    } catch (cancelError) {
      onNotice(
        cancelError instanceof Error ? cancelError.message : 'Could not stop indexing.',
        'error',
      );
    }
  };

  const engines = status?.engines;
  const enginesReady = Boolean(engines?.liteparse || engines?.paddleocr);
  const job = status?.job ?? null;
  const showDetail = detailHit !== null && (detail !== null || detailLoading || detailError !== null);
  const toggleText = () => {
    if (!showText) setPdfPercent(DEFAULT_PDF_PERCENT);
    setShowText(!showText);
  };
  const indexedPct =
    status && status.candidate_pdfs > 0
      ? Math.round((status.indexed_documents / status.candidate_pdfs) * 100)
      : 0;
  const jobPct =
    job && job.total > 0
      ? Math.round(((job.done + job.skipped + job.failed) / job.total) * 100)
      : 0;
  const selectedIndex = detailHit
    ? items.findIndex((hit) => hit.chunk_id === detailHit.chunk_id)
    : -1;
  const zoom = ZOOM_STEPS[zoomIdx] ?? 1;
  const isFit = zoomIdx === FIT_ZOOM_INDEX;
  const pageAspect =
    detail && detail.width_pt > 0 && detail.height_pt > 0
      ? detail.width_pt / detail.height_pt
      : 0.7071;
  const pageStyle = {
    ['--lp-ar' as string]: pageAspect,
    ['--lp-zoom' as string]: zoom,
  } as CSSProperties;
  const zoomLabel = isFit ? (fitMode === 'page' ? 'Fit page' : 'Fit width') : `${Math.round(zoom * 100)}%`;
  const pannable = !(fitMode === 'page' && zoomIdx <= FIT_ZOOM_INDEX);
  const pageReady = Boolean(detail && loadedUrl === detail.image_url);
  const pageFailed = Boolean(detail && failedUrl === detail.image_url);

  const goResult = (delta: number) => {
    if (items.length === 0) return;
    const next = Math.min(items.length - 1, Math.max(0, selectedIndex + delta));
    if (next !== selectedIndex || selectedIndex < 0) void openDetail(items[next]);
  };

  const goPage = (delta: number) => {
    if (!detail || !detailHit) return;
    const next = detail.page_no + delta;
    if (next < 1 || next > detail.page_count) return;
    void openDetail(detailHit, next);
  };

  const goMatch = (delta: number) => {
    if (matchCount === 0) return;
    smoothScrollRef.current = true;
    setActiveMatch((value) => {
      const current = Math.min(value, matchCount - 1);
      return (current + delta + matchCount) % matchCount;
    });
  };

  const stepZoom = (delta: number) =>
    setZoomIdx((value) => Math.min(ZOOM_STEPS.length - 1, Math.max(0, value + delta)));

  const fitTo = (mode: FitMode) => {
    setFitMode(mode);
    setZoomIdx(FIT_ZOOM_INDEX);
  };

  const copyExtractedText = async () => {
    if (!detail?.text) return;
    const ok = await copyText(detail.text);
    if (ok) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } else {
      onNotice('Could not copy the text.', 'error');
    }
  };

  // Drag to pan when the page is larger than the frame (mouse only).
  const onPanStart = (event: ReactPointerEvent<HTMLDivElement>) => {
    const stage = stageRef.current;
    if (!stage || event.pointerType !== 'mouse' || event.button !== 0) return;
    const box = stage.getBoundingClientRect();
    // Ignore presses on the scrollbars so they keep working.
    if (
      event.clientX > box.left + stage.clientWidth ||
      event.clientY > box.top + stage.clientHeight
    ) {
      return;
    }
    if (stage.scrollWidth <= stage.clientWidth && stage.scrollHeight <= stage.clientHeight) return;
    panRef.current = {
      x: event.clientX,
      y: event.clientY,
      left: stage.scrollLeft,
      top: stage.scrollTop,
    };
    stage.setPointerCapture(event.pointerId);
    setPanning(true);
  };

  const onPanMove = (event: ReactPointerEvent<HTMLDivElement>) => {
    const start = panRef.current;
    const stage = stageRef.current;
    if (!start || !stage) return;
    stage.scrollLeft = start.left - (event.clientX - start.x);
    stage.scrollTop = start.top - (event.clientY - start.y);
  };

  const onPanEnd = () => {
    if (!panRef.current) return;
    panRef.current = null;
    setPanning(false);
  };

  // Keyboard shortcuts. The handler is refreshed every render so it always
  // sees current state; the listener itself is attached once.
  useEffect(() => {
    keyHandlerRef.current = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const typing = Boolean(
        target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable),
      );
      if (typing || event.ctrlKey || event.metaKey || event.altKey) return;

      if (event.key === '/') {
        event.preventDefault();
        inputRef.current?.focus();
        return;
      }
      if (event.key === 'Escape' && detailHit) {
        closeDetail();
        return;
      }
      if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && items.length > 0) {
        event.preventDefault();
        const current = detailHit
          ? items.findIndex((hit) => hit.chunk_id === detailHit.chunk_id)
          : -1;
        const delta = event.key === 'ArrowDown' ? 1 : -1;
        const next = Math.min(items.length - 1, Math.max(0, current + delta));
        if (items[next]) void openDetail(items[next]);
        return;
      }
      if (!detail || !detailHit) return;
      if (event.key === 'ArrowLeft' || event.key === 'ArrowRight') {
        event.preventDefault();
        goPage(event.key === 'ArrowRight' ? 1 : -1);
      } else if (event.key === '+' || event.key === '=') {
        event.preventDefault();
        stepZoom(1);
      } else if (event.key === '-' || event.key === '_') {
        event.preventDefault();
        stepZoom(-1);
      } else if (event.key === '0') {
        event.preventDefault();
        setZoomIdx(FIT_ZOOM_INDEX);
      }
    };
  });

  useEffect(() => {
    const listener = (event: KeyboardEvent) => keyHandlerRef.current(event);
    window.addEventListener('keydown', listener);
    return () => window.removeEventListener('keydown', listener);
  }, []);

  const headerTitle = detailHit ? detailHit.letter_no || detailHit.filename : '';
  const headerMeta = detailHit
    ? [detailHit.date_ad, detailHit.sheet, detailHit.lot].filter(Boolean)
    : [];

  const pageVisual = detail ? (
    <>
      {!pageReady && !pageFailed && (
        <span
          aria-hidden="true"
          className="absolute inset-0 animate-[lp-shimmer_1.3s_linear_infinite] bg-[linear-gradient(100deg,var(--bar-bg)_30%,var(--secondary)_50%,var(--bar-bg)_70%)] [background-size:200%_100%]"
        />
      )}
      {pageFailed ? (
        <span className="absolute inset-0 flex flex-col items-center justify-center gap-2 text-[13px] text-[var(--faint)]">
          <FileText size={20} aria-hidden="true" />
          Page image unavailable
        </span>
      ) : (
        <img
          key={detail.image_url}
          className="absolute inset-0 block size-full object-contain pointer-events-none select-none [-webkit-user-drag:none]"
          src={detail.image_url}
          alt={`Letter page ${detail.page_no}`}
          draggable={false}
          onLoad={() => setLoadedUrl(detail.image_url)}
          onError={() => setFailedUrl(detail.image_url)}
        />
      )}
      {pageReady &&
        overlayWords.map((word, index) => (
          <span
            key={index}
            data-match={index}
            className={cn(
              'pointer-events-none absolute rounded-[2px] mix-blend-multiply',
              index === activeIdx
                ? 'bg-[rgba(249,115,22,0.32)] shadow-[0_0_0_2px_var(--accent-amber),0_0_0_7px_rgba(234,88,12,0.16)]'
                : 'bg-[rgba(250,204,21,0.4)] shadow-[0_0_0_1px_rgba(202,138,4,0.55)]',
            )}
            style={{
              left: `${word.x * 100}%`,
              top: `${word.y * 100}%`,
              width: `${Math.max(word.w * 100, 0.6)}%`,
              height: `${Math.max(word.h * 100, 0.8)}%`,
            }}
          />
        ))}
    </>
  ) : null;

  return (
    <div
      className={cn(
        'flex min-h-0 flex-1 flex-col gap-1 overflow-hidden',
        'max-[1100px]:overflow-y-auto',
      )}
    >
      <WorkspaceToolbar
        count={[lot, sheet, review].filter(Boolean).length}
        search={
        <div className="group flex h-8 min-w-36 flex-1 items-center gap-2 rounded-full border border-[var(--divider-soft)] bg-card px-3.5 py-[9px] transition-shadow duration-150 focus-within:border-accent-blue focus-within:shadow-[0_0_0_3px_color-mix(in_srgb,var(--accent-blue)_18%,transparent)]">
          <span
            className="inline-flex shrink-0 text-faint transition-colors duration-200 group-focus-within:text-accent-blue"
            aria-hidden="true"
          >
            {loading ? (
              <Loader2 size={15} className="animate-[spin_0.9s_linear_infinite]" aria-hidden="true" />
            ) : (
              <Search size={15} aria-hidden="true" />
            )}
          </span>
          <input
            ref={inputRef}
            type="search"
            value={search}
            placeholder="Search inside letter PDFs — a name, clause, reference or phrase…"
            aria-label="Search inside letter PDFs"
            className="min-w-0 flex-1 border-0 bg-transparent text-xs text-inherit outline-none placeholder:text-faint [&::-webkit-search-cancel-button]:hidden"
            onChange={(event) => setSearch(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === 'Escape' && search) setSearch('');
            }}
          />
          {search && (
            <button
              type="button"
              className="flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-muted-foreground transition-colors duration-150 hover:bg-header hover:text-ink"
              aria-label="Clear search"
              onClick={() => setSearch('')}
            >
              <X size={14} aria-hidden="true" />
            </button>
          )}
          <Select
            value={mode}
            onValueChange={(value) => setMode(value as LetterSearchMode)}
          >
            <SelectTrigger
              className="h-6 w-[112px] shrink-0 gap-1 rounded-md border-0 border-l border-border bg-transparent px-2 text-[11px] font-normal text-secondary-foreground shadow-none"
              aria-label="Match mode"
              title="Exact phrase: the words must appear together · All words: every word must appear · Any words: loosest match"
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="phrase">Exact phrase</SelectItem>
              <SelectItem value="all">All words</SelectItem>
              <SelectItem value="any">Any words</SelectItem>
            </SelectContent>
          </Select>
        </div>
        }
        filters={<>
          <Select value={lot || ALL} onValueChange={(value) => setLot(value === ALL ? '' : value)}>
            <SelectTrigger className="h-8" aria-label="Filter by LOT">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All LOTs</SelectItem>
              <SelectItem value="LOT-1">LOT-1</SelectItem>
              <SelectItem value="LOT-2">LOT-2</SelectItem>
              <SelectItem value="BGC">BGC (both)</SelectItem>
            </SelectContent>
          </Select>
          <Select
            value={sheet || ALL}
            onValueChange={(value) => setSheet(value === ALL ? '' : value)}
          >
            <SelectTrigger className="h-8" aria-label="Filter by sheet">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>All sheets</SelectItem>
              {sheets.map((name) => (
                <SelectItem key={name} value={name}>
                  {name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <Select
            value={review || ALL}
            onValueChange={(value) => setReview(value === ALL ? '' : value)}
          >
            <SelectTrigger className="h-8" aria-label="Filter by review state">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={ALL}>Any confidence</SelectItem>
              <SelectItem value="clear">Reviewed / confident only</SelectItem>
              <SelectItem value="open">Needs review only</SelectItem>
            </SelectContent>
          </Select>
        </>}
      >
        <Popover>
          <PopoverTrigger asChild>
            <button className="cursor-pointer rounded-md px-2 py-1 text-xs hover:bg-accent">
              {jobRunning ? 'Indexing…' : 'PDF index'}
            </button>
          </PopoverTrigger>
          <PopoverContent align="end" className="max-h-[75dvh] w-[min(90vw,540px)] overflow-auto p-1">
        <div className="flex flex-col gap-1.5 rounded-lg border border-border bg-card px-3.5 py-2">
          <div className="flex flex-wrap items-center gap-2.5 text-[13px] text-muted-foreground">
            <span className="inline-flex items-center gap-2">
              <strong className="text-[15px] text-ink">
                {status ? status.indexed_documents.toLocaleString() : '—'}
              </strong>
              <span className="text-[13px] font-semibold text-muted-foreground">
                /{status ? status.candidate_pdfs.toLocaleString() : '—'} PDFs indexed
              </span>
              <span
                role="presentation"
                className="inline-block h-1.5 w-[90px] overflow-hidden rounded-full bg-border align-middle"
              >
                <span
                  className="block h-full rounded-full bg-accent-blue transition-[width] duration-400"
                  style={{ width: `${indexedPct}%` }}
                />
              </span>
            </span>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <span>
              <strong className="text-[15px] text-ink">
                {status ? status.pages.toLocaleString() : '—'}
              </strong>{' '}
              pages
            </span>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <span>
              <strong className="text-[15px] text-ink">
                {status ? status.pending_pdfs.toLocaleString() : '—'}
              </strong>{' '}
              pending
            </span>
            <span className="h-4 w-px bg-border" aria-hidden="true" />
            <span>
              <strong className="text-[15px] text-ink">
                {status ? status.review_open.toLocaleString() : '—'}
              </strong>{' '}
              to review
            </span>
            {status && status.skipped_nonpdf > 0 && (
              <>
                <span className="h-4 w-px bg-border" aria-hidden="true" />
                <span
                  title="Letter rows whose local copy is a zip/other file, not a PDF"
                >
                  <strong className="text-[15px] text-ink">
                    {status.skipped_nonpdf.toLocaleString()}
                  </strong>{' '}
                  non-PDF skipped
                </span>
              </>
            )}
            <span className="ml-auto">
              {job?.state === 'running' ? (
                <span
                  role="status"
                  className="inline-flex flex-wrap items-center gap-2"
                >
                  <Loader2
                    size={14}
                    className="animate-[spin_0.9s_linear_infinite]"
                    aria-hidden="true"
                  />
                  <span
                    className="max-w-[420px] truncate text-[12.5px]"
                    title={job.current_file || undefined}
                  >
                    Indexing {job.done + job.skipped + job.failed} of {job.total}
                    {job.current_file ? ` · ${job.current_file}` : ''}
                  </span>
                  <span
                    role="presentation"
                    className="inline-block h-1.5 w-[120px] overflow-hidden rounded-full bg-border"
                  >
                    <span
                      className="block h-full rounded-full bg-accent-blue transition-[width] duration-400"
                      style={{ width: `${jobPct}%` }}
                    />
                  </span>
                  <button
                    type="button"
                    className="inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--divider-soft)] bg-secondary px-3.5 text-[12.5px] font-normal text-secondary-foreground hover:bg-card hover:text-ink"
                    onClick={() => void stopIndex()}
                  >
                    <Square size={13} aria-hidden="true" /> Stop
                  </button>
                </span>
              ) : (
                <span className="inline-flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={!enginesReady || starting || !status?.enabled}
                    title={
                      enginesReady
                        ? 'Index every letter PDF the log points at (unchanged files are skipped)'
                        : 'Install the OCR engines first: uv sync --extra docsearch'
                    }
                    onClick={() => void startIndex(false)}
                    className="inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-primary bg-primary px-3.5 text-[12.5px] font-normal text-primary-foreground hover:brightness-110 disabled:cursor-default disabled:opacity-50"
                  >
                    {starting ? 'Starting…' : 'Index letter PDFs'}
                  </button>
                  <button
                    type="button"
                    disabled={!enginesReady || starting || !status?.enabled}
                    title="Re-read every letter PDF, even unchanged ones"
                    onClick={() => void startIndex(true)}
                    className="inline-flex h-7 cursor-pointer items-center justify-center gap-1.5 rounded-full border border-[var(--divider-soft)] bg-secondary px-3.5 text-[12.5px] font-normal text-secondary-foreground hover:bg-card hover:text-ink disabled:cursor-default disabled:opacity-50"
                  >
                    <RotateCcw size={13} aria-hidden="true" /> Re-index all
                  </button>
                  <label
                    className="inline-flex cursor-pointer items-center gap-1.5 text-[13px]"
                    title="Straighten every page before reading it (slower)"
                  >
                    <Checkbox
                      checked={forceUnwarp}
                      onCheckedChange={(checked) => setForceUnwarp(checked === true)}
                    />
                    Force straightening
                  </label>
                </span>
              )}
            </span>
          </div>
          {!enginesReady && engines && (
            <p className="m-0 text-[12.5px] text-muted-foreground">
              Search is not set up on the server yet. Run{' '}
              <code>uv sync --extra docsearch</code> once, restart the API, then index.
            </p>
          )}
          {status && !status.enabled && (
            <p className="m-0 text-[12.5px] text-muted-foreground">
              Letter search is disabled (LETTER_SEARCH_ENABLED=0).
            </p>
          )}
        </div>
          </PopoverContent>
        </Popover>
          {debounced && (
            <span className="ml-auto text-[12.5px] text-muted-foreground" aria-live="polite">
              {loading
                ? 'Searching…'
                : `${total.toLocaleString()} unique letter${total === 1 ? '' : 's'}`}
            </span>
          )}
      </WorkspaceToolbar>

      {error && (
        <div
          role="alert"
          className="mb-3 flex items-center justify-between gap-3 rounded-lg border border-[var(--pill-red-border)] bg-danger-bg px-3.5 py-2.5"
        >
          <span className="text-accent-red">{error}</span>
        </div>
      )}

      <div
        className={cn(
          'letter-search-workspace w-full min-h-0 flex-1',
          !showDetail
            ? 'letter-search-workspace--single'
            : listOpen
              ? 'letter-search-workspace--split'
              : 'letter-search-workspace--list-collapsed',
        )}
        style={
          {
            '--ls-browse-fr': `${browsePercent}fr`,
            '--ls-preview-fr': `${100 - browsePercent}fr`,
          } as CSSProperties
        }
      >
        {showDetail && !listOpen ? (
          <PaneRail
            label="Results"
            side="right"
            title="Show results list"
            onExpand={() => setListOpen(true)}
          />
        ) : (
        <section
          aria-label="Letter search results"
          className={cn(
            'flex min-h-0 min-w-0 flex-col gap-0.5 overflow-y-auto pr-1.5 pb-3.5 pl-0.5 [scrollbar-gutter:stable]',
            !showDetail && 'mx-auto w-full max-w-[820px]',
          )}
        >
          {showDetail && (
            <div className="sticky top-0 z-[1] -mb-px flex h-7 shrink-0 items-center gap-2 bg-[var(--background)] pl-0.5">
              <span className="text-[10.5px] font-semibold tracking-[0.08em] text-[var(--faint)] uppercase">
                Results
              </span>
              <span className="min-w-0 flex-1 truncate text-[11px] text-[var(--faint)]">
                {selectedIndex >= 0 ? `previewing ${selectedIndex + 1} of ${items.length}` : ''}
              </span>
              <ToolButton label="Hide results" title="Hide results list" onClick={() => setListOpen(false)}>
                <PanelLeftClose size={14} aria-hidden="true" />
              </ToolButton>
            </div>
          )}
          {items.length === 0 ? (
            <div className="flex flex-col items-center gap-2 rounded-lg border border-border bg-card px-5.5 py-[34px] text-center">
              {loading ? (
                <>
                  <div className="h-[92px] w-full animate-[ls-pulse_1.2s_ease-in-out_infinite] rounded-lg bg-[linear-gradient(90deg,var(--border)_25%,transparent_50%,var(--border)_75%)] [background-size:200%_100%]" />
                  <div className="h-[92px] w-full animate-[ls-pulse_1.2s_ease-in-out_infinite] rounded-lg bg-[linear-gradient(90deg,var(--border)_25%,transparent_50%,var(--border)_75%)] [background-size:200%_100%]" />
                  <div className="h-[92px] w-full animate-[ls-pulse_1.2s_ease-in-out_infinite] rounded-lg bg-[linear-gradient(90deg,var(--border)_25%,transparent_50%,var(--border)_75%)] [background-size:200%_100%]" />
                </>
              ) : debounced ? (
                <>
                  <FileSearch size={28} className="text-muted-foreground" aria-hidden="true" />
                  <p className="m-0 text-[15px] font-semibold">No letters match “{debounced}”</p>
                  <p className="m-0 max-w-[520px] text-sm text-muted-foreground">
                    {status && status.indexed_documents === 0
                      ? 'Index the letter PDFs above first — searching happens inside the extracted text.'
                      : 'Try fewer words, a different spelling, or clear the filters.'}
                  </p>
                </>
              ) : (
                <>
                  <FileSearch size={28} className="text-muted-foreground" aria-hidden="true" />
                  <p className="m-0 text-[15px] font-semibold">
                    Search inside the letters themselves
                  </p>
                  <p className="m-0 max-w-[520px] text-sm text-muted-foreground">
                    Names, clause numbers, amounts and places as they appear on the page —
                    one best-matching page per unique letter previews automatically. Use the
                    preview page controls to navigate the rest of the document.
                  </p>
                </>
              )}
            </div>
          ) : (
            items.map((hit, index) => {
              const selected = detailHit?.chunk_id === hit.chunk_id;
              const stamp = dayStamp(hit.date_ad);
              return (
                <article
                  key={hit.chunk_id}
                  role="button"
                  tabIndex={0}
                  aria-pressed={selected}
                  aria-label={`Preview ${hit.letter_no || hit.filename}, matching page ${hit.page_no}`}
                  title={`${hit.filename}${hit.subject ? ` — ${hit.subject}` : ''}`}
                  data-letter-id={hit.letter_id >= 0 ? hit.letter_id : undefined}
                  onClick={() => void openDetail(hit)}
                  onKeyDown={(event) => {
                    if (event.target === event.currentTarget && (event.key === 'Enter' || event.key === ' ')) {
                      event.preventDefault();
                      void openDetail(hit);
                    }
                  }}
                  className={cn(
                    'group flex min-w-0 flex-1 cursor-pointer gap-2 pr-2',
                    'focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent-blue',
                  )}
                >
                  {/* Date gutter, same grammar as the timeline rows. */}
                  <span className="flex w-[46px] shrink-0 flex-col items-end pt-2.5 text-right">
                    <span className="text-[12.5px] leading-tight font-semibold tabular-nums text-ink">
                      {stamp ? stamp.day : '—'}
                    </span>
                    <span className="text-[9px] leading-tight font-semibold tracking-[0.06em] text-faint uppercase">
                      {stamp ? `${stamp.month} ${stamp.year}` : 'no date'}
                    </span>
                  </span>

                  {/* Rail: the result's place in the list. */}
                  <span className="relative flex w-3.5 shrink-0 justify-center" aria-hidden="true">
                    <span className="absolute top-0 bottom-0 left-1/2 w-px -translate-x-1/2 bg-border" />
                    <span
                      className={cn(
                        'relative z-[1] mt-3.5 size-2.5 shrink-0 rounded-full border-2 transition-colors',
                        selected ? 'border-primary bg-primary' : 'border-faint bg-card group-hover:border-accent-blue',
                      )}
                    />
                  </span>

                  {/* The letter itself: number + rank, subject, the hit, its facts. */}
                  <span
                    className={cn(
                      'my-0.5 flex min-w-0 flex-1 flex-col gap-0.5 rounded-lg border border-transparent px-2.5 py-1.5 transition-colors',
                      'group-hover:border-border group-hover:bg-header',
                      selected &&
                        'border-[var(--pill-blue-border)] bg-link-blue shadow-[inset_3px_0_0_var(--accent-blue)] group-hover:bg-link-blue',
                    )}
                  >
                    <span className="flex min-w-0 items-center gap-2">
                      <span
                        className={cn(
                          'min-w-0 flex-1 truncate text-[12.5px] leading-5 font-semibold',
                          selected ? 'text-accent-blue' : 'text-ink',
                        )}
                      >
                        {hit.letter_no || hit.filename}
                      </span>
                      <span className="shrink-0 text-[10px] tabular-nums text-muted-foreground">
                        {index + 1}/{items.length}
                      </span>
                    </span>

                    <span className="line-clamp-1 text-[12px] leading-snug text-secondary-foreground">
                      {hit.subject || '(no subject)'}
                    </span>

                    <span className="line-clamp-2 text-[11.5px] leading-snug text-muted-foreground">
                      {highlightedSnippet(hit.snippet, debounced)}
                    </span>

                    <span className="mt-0.5 flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 text-[10px] text-muted-foreground">
                      {hit.direction && (
                        <span className="rounded-[4px] bg-chip px-1 py-px font-semibold text-secondary-foreground">
                          {hit.direction.toLowerCase().startsWith('in') ? 'In' : 'Out'}
                        </span>
                      )}
                      {hit.lot && <span>{hit.lot}</span>}
                      {hit.sheet && <span className="truncate">· {hit.sheet}</span>}
                      {hit.date_ad && <span className="tabular-nums">· {hit.date_ad}</span>}
                      {(() => {
                        const chain = threads.get(hit.letter_id);
                        if (!chain || chain.letters.length < 2 || hit.letter_id < 0) return null;
                        return (
                          <button
                            type="button"
                            onClick={(event) => {
                              event.stopPropagation();
                              onOpenLetter(hit.letter_no);
                            }}
                            title={`Open this letter's thread (${chain.letters.length} letters) in the register`}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-border bg-card px-1.5 py-px text-[9.5px] font-semibold text-secondary-foreground transition-colors hover:border-faint hover:text-ink"
                          >
                            Thread · {chain.letters.length}
                          </button>
                        );
                      })()}
                      <span className="ml-auto shrink-0 rounded-full bg-chip px-1.5 py-px font-semibold tabular-nums text-secondary-foreground">
                        Page {hit.page_no}
                      </span>
                    </span>
                  </span>
                </article>
              );
            })
          )}
        </section>
        )}

        {showDetail && listOpen && (
          <PercentagePaneSplitter
            value={browsePercent}
            defaultValue={DEFAULT_BROWSE_PERCENT}
            min={15}
            max={85}
            onResize={setBrowsePercent}
            label="Resize letter search results and PDF preview"
          />
        )}

        {showDetail && detailHit && (
          <aside
            aria-label="Letter page preview"
            className="letter-search-preview flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border border-[var(--border)] bg-card text-[var(--ink)] max-[800px]:overflow-y-auto"
          >
            <header className="flex h-9 shrink-0 items-center gap-2 border-b border-border px-2.5">
              <h3
                className="m-0 min-w-0 shrink truncate text-[12.5px] leading-tight font-semibold tracking-[-0.012em] text-[var(--ink)]"
                title={headerTitle}
              >
                {headerTitle}
              </h3>
              <span
                className="hidden min-w-0 flex-1 truncate text-[11px] text-[var(--faint)] min-[760px]:block"
                title={[detailHit.subject, ...headerMeta].filter(Boolean).join(' · ')}
              >
                {[detailHit.subject, ...headerMeta].filter(Boolean).join(' · ')}
              </span>
              <div className="ml-auto flex shrink-0 items-center gap-1.5">
                {detailHit.view_url && detail && (
                  <a
                    className={LP_ACTION_CLASS}
                    href={`${detailHit.view_url}#page=${detail.page_no}`}
                    target="_blank"
                    rel="noreferrer"
                  >
                    Open PDF <ExternalLink size={13} aria-hidden="true" />
                  </a>
                )}
                {detailHit.letter_id >= 0 && detailHit.letter_no && (
                  <button
                    type="button"
                    className={LP_ACTION_CLASS}
                    onClick={() => onOpenLetter(detailHit.letter_no)}
                  >
                    Open letter
                  </button>
                )}
                <ToolButton
                  label="Hide preview"
                  title="Hide the preview (Esc)"
                  onClick={() => {
                    setListOpen(true);
                    closeDetail();
                  }}
                >
                  <PanelRightClose size={14} aria-hidden="true" />
                </ToolButton>
              </div>
            </header>

            {!detail ? (
              <div
                role={detailError ? 'alert' : 'status'}
                className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2.5 bg-[var(--secondary)] p-8 text-center text-[13px] text-[var(--faint)]"
              >
                {detailError ? (
                  <>
                    <FileText size={24} aria-hidden="true" />
                    <p className="m-0 max-w-[360px]">{detailError}</p>
                    <button
                      type="button"
                      className={cn(LP_ACTION_CLASS, 'mt-1')}
                      onClick={() => void openDetail(detailHit)}
                    >
                      <RotateCcw size={13} aria-hidden="true" /> Try again
                    </button>
                  </>
                ) : (
                  <>
                    <Loader2
                      size={20}
                      className="animate-[spin_0.9s_linear_infinite]"
                      aria-hidden="true"
                    />
                    <p className="m-0 max-w-[360px]">Loading page…</p>
                  </>
                )}
              </div>
            ) : (
              <>
                <div
                  role="toolbar"
                  aria-label="Preview controls"
                  className="flex shrink-0 items-center gap-1.5 overflow-x-auto border-b border-[var(--border)] bg-[var(--secondary)] px-2 py-1"
                >
                  <div className="flex items-center gap-1.5">
                  <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-card p-0.5" role="group" aria-label="Results">
                    <ToolButton
                      label="Previous result"
                      title="Previous result (↑)"
                      disabled={selectedIndex <= 0}
                      onClick={() => goResult(-1)}
                    >
                      <ChevronUp size={15} aria-hidden="true" />
                    </ToolButton>
                    <span
                      className="min-w-[48px] px-1.5 text-center text-[12.5px] whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
                      title="Result"
                    >
                      {selectedIndex >= 0 ? selectedIndex + 1 : '–'} of {items.length}
                    </span>
                    <ToolButton
                      label="Next result"
                      title="Next result (↓)"
                      disabled={selectedIndex < 0 || selectedIndex >= items.length - 1}
                      onClick={() => goResult(1)}
                    >
                      <ChevronDown size={15} aria-hidden="true" />
                    </ToolButton>
                  </div>

                  {detail.page_count > 1 && (
                    <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-card p-0.5" role="group" aria-label="Pages">
                      <ToolButton
                        label="Previous page"
                        title="Previous page (←)"
                        disabled={detail.page_no <= 1}
                        onClick={() => goPage(-1)}
                      >
                        <ChevronLeft size={15} aria-hidden="true" />
                      </ToolButton>
                      <span
                        className="min-w-[48px] px-1.5 text-center text-[12.5px] whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
                        title="Page"
                      >
                        Page {detail.page_no}/{detail.page_count}
                      </span>
                      <ToolButton
                        label="Next page"
                        title="Next page (→)"
                        disabled={detail.page_no >= detail.page_count}
                        onClick={() => goPage(1)}
                      >
                        <ChevronRight size={15} aria-hidden="true" />
                      </ToolButton>
                    </div>
                  )}

                  <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-card p-0.5" role="group" aria-label="Matches on this page">
                    <ToolButton
                      label="Previous match"
                      disabled={matchCount < 2}
                      onClick={() => goMatch(-1)}
                    >
                      <ChevronLeft size={15} aria-hidden="true" />
                    </ToolButton>
                    <span
                      className="min-w-[96px] px-1.5 text-center text-[12.5px] whitespace-nowrap tabular-nums text-[var(--text-secondary)]"
                      title="Matching words on this page, shown with yellow boxes"
                    >
                      {matchCount === 0
                        ? 'No highlights'
                        : `${activeIdx + 1} of ${matchCount} match${matchCount === 1 ? '' : 'es'}`}
                    </span>
                    <ToolButton label="Next match" disabled={matchCount < 2} onClick={() => goMatch(1)}>
                      <ChevronRight size={15} aria-hidden="true" />
                    </ToolButton>
                  </div>

                  </div>

                  <div className="ml-auto flex flex-wrap items-center gap-2">
                  <div className="inline-flex items-center gap-0.5 rounded-full border border-[var(--border)] bg-card p-0.5" role="group" aria-label="Zoom">
                    <ToolButton
                      label="Fit page"
                      title="Fit the whole page in the frame"
                      active={fitMode === 'page' && isFit}
                      onClick={() => fitTo('page')}
                    >
                      <Maximize2 size={15} aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                      label="Fit width"
                      title="Fit the page width to the frame"
                      active={fitMode === 'width' && isFit}
                      onClick={() => fitTo('width')}
                    >
                      <MoveHorizontal size={15} aria-hidden="true" />
                    </ToolButton>
                    <ToolButton
                      label="Zoom out"
                      title="Zoom out (−)"
                      disabled={zoomIdx <= 0}
                      onClick={() => stepZoom(-1)}
                    >
                      <ZoomOut size={15} aria-hidden="true" />
                    </ToolButton>
                    <span className="min-w-[64px] px-1.5 text-center text-[12.5px] whitespace-nowrap tabular-nums text-[var(--text-secondary)]">
                      {zoomLabel}
                    </span>
                    <ToolButton
                      label="Zoom in"
                      title="Zoom in (+)"
                      disabled={zoomIdx >= ZOOM_STEPS.length - 1}
                      onClick={() => stepZoom(1)}
                    >
                      <ZoomIn size={15} aria-hidden="true" />
                    </ToolButton>
                  </div>

                  <button
                    type="button"
                    aria-pressed={showText}
                    aria-label={showText ? 'Hide extracted text' : 'Show extracted text'}
                    title={showText ? 'Close the extracted text pane' : 'Show extracted text beside the PDF'}
                    onClick={toggleText}
                    className={cn(
                      'inline-flex h-8 cursor-pointer items-center gap-1.5 whitespace-nowrap rounded-lg border bg-card px-3 text-[13px] font-semibold leading-none text-[var(--ink)] transition-colors duration-100',
                      showText
                        ? 'border-[var(--pill-blue-border)] bg-[var(--link-blue-bg)] text-[var(--primary)]'
                        : 'border-[var(--border)] hover:border-[var(--input)] hover:bg-[var(--secondary)]',
                      'focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--primary)]',
                    )}
                  >
                    <FileText size={14} aria-hidden="true" /> {showText ? 'Hide text' : 'Text'}
                  </button>
                  </div>
                </div>

                <div
                  className={cn(
                    'letter-search-preview-content min-h-0 flex-1',
                    showText
                      ? 'letter-search-preview-content--split'
                      : 'letter-search-preview-content--single',
                  )}
                  style={
                    {
                      '--ls-pdf-fr': `${showText ? pdfPercent : 100}fr`,
                      '--ls-text-fr': `${showText ? 100 - pdfPercent : 0}fr`,
                    } as CSSProperties
                  }
                >
                  <div className="relative flex min-h-0 min-w-0 flex-1">
                    <div
                      ref={stageRef}
                      onPointerDown={onPanStart}
                      onPointerMove={onPanMove}
                      onPointerUp={onPanEnd}
                      onPointerCancel={onPanEnd}
                      className={cn(
                        'min-h-[320px] min-w-0 flex-1 overflow-auto p-5 [container-type:size] [overscroll-behavior:contain] bg-[var(--bar-bg)] transition-opacity duration-150',
                        pannable ? 'cursor-grab' : 'cursor-auto',
                        panning && 'cursor-grabbing select-none',
                        detailLoading && 'opacity-[0.55]',
                      )}
                    >
                      <div
                        style={pageStyle}
                        className={cn(
                          'relative mx-auto flex-none isolate select-none rounded-[2px] bg-card shadow-[0_1px_3px_rgba(15,23,42,0.14),0_10px_28px_rgba(15,23,42,0.1)]',
                          'aspect-[var(--lp-ar,0.7071)] w-[calc(min(100cqw,1000px)*var(--lp-zoom,1))]',
                          fitMode === 'page' &&
                            'w-[calc(min(100cqw,calc(100cqh*var(--lp-ar,0.7071)))*var(--lp-zoom,1))]',
                        )}
                      >
                        {pageVisual}
                      </div>
                    </div>
                    {detailLoading && (
                      <div
                        role="status"
                        className="pointer-events-none absolute top-3 left-1/2 z-[3] inline-flex -translate-x-1/2 items-center gap-2 rounded-full bg-[rgba(15,23,42,0.88)] px-3 py-1.5 text-xs text-white"
                      >
                        <Loader2
                          size={14}
                          className="animate-[spin_0.9s_linear_infinite]"
                          aria-hidden="true"
                        />
                        Loading page…
                      </div>
                    )}
                  </div>

                  {showText && (
                    <PercentagePaneSplitter
                      value={pdfPercent}
                      defaultValue={DEFAULT_PDF_PERCENT}
                      min={15}
                      max={85}
                      onResize={setPdfPercent}
                      label="Resize PDF preview and extracted text"
                    />
                  )}

                  {showText && (
                    <section
                      aria-label="Extracted text"
                      className="letter-search-text-panel flex min-h-0 min-w-0 flex-col border-l border-[var(--border)] bg-card max-[800px]:border-t max-[800px]:border-l-0"
                    >
                      <div className="flex items-center justify-between border-b border-[var(--border)] px-2 py-1.5 pl-3.5 text-[12.5px] font-semibold text-[var(--faint)]">
                        <span>Extracted text</span>
                        <button
                          type="button"
                          disabled={!detail.text}
                          onClick={() => void copyExtractedText()}
                          className="inline-flex h-[30px] min-w-[30px] cursor-pointer items-center justify-center gap-1.5 rounded-[8px] border-0 bg-transparent px-[7px] text-[12.5px] font-normal text-[var(--text-secondary)] transition-colors duration-100 enabled:hover:bg-[var(--bar-bg)] enabled:hover:text-[var(--ink)] disabled:cursor-default disabled:opacity-35"
                        >
                          {copied ? (
                            <Check size={14} aria-hidden="true" />
                          ) : (
                            <Copy size={14} aria-hidden="true" />
                          )}
                          {copied ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                      <pre className="m-0 flex-1 overflow-auto p-3.5 font-mono text-[12.5px] leading-[1.65] break-words whitespace-pre-wrap text-[var(--ink)]">
                        {detail.text
                          ? highlightedSnippet(detail.text, debounced)
                          : '(no text was extracted from this page)'}
                      </pre>
                    </section>
                  )}
                </div>
              </>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}
