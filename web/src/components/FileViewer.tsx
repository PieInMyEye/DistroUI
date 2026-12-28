import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  ExternalLink,
  FileText,
  GripHorizontal,
  Maximize2,
  Minimize2,
  X,
} from 'lucide-react';
import { getFile } from '../api';
import type { FileItem } from '../types';
import { formatDateTime, formatSize } from '../lib/format';
import { isNativeKeyTarget } from '../lib/keyboard';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { PdfFrame, PdfStatus, usePdfObjectUrl } from './PdfViewer';

interface FileViewerProps {
  fileId: number | null;
  siblings?: number[];
  onNavigate?: (fileId: number) => void;
  onClose: () => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
  /** Open the single-page report for this file (#file/{id}). */
  onOpenReport?: (fileId: number) => void;
}

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp']);
const VIDEO_EXTS = new Set(['mp4', 'webm', 'mov', 'm4v']);
const AUDIO_EXTS = new Set(['mp3', 'wav', 'ogg', 'm4a']);
const TEXT_EXTS = new Set(['txt', 'md', 'log', 'csv', 'json', 'xml']);

type ProbeState =
  | { kind: 'loading' }
  | { kind: 'ready' }
  | { kind: 'error'; detail: string };

/** Drag-resized viewer size, remembered across opens. */
const VIEWER_SIZE_STORAGE_KEY = 'ed-viewer-size';

interface ViewerSize {
  width: number;
  height: number;
}

function clampViewerSize(width: number, height: number): ViewerSize {
  // Leave room for the overlay padding on every viewport, including small
  // laptop and mobile screens. Never let the old minimum size overflow.
  const maxWidth = Math.max(1, window.innerWidth - 16);
  const maxHeight = Math.max(1, window.innerHeight - 16);
  return {
    width: Math.min(maxWidth, Math.max(Math.min(560, maxWidth), Math.round(width))),
    height: Math.min(maxHeight, Math.max(Math.min(400, maxHeight), Math.round(height))),
  };
}

function initialViewerSize(): ViewerSize {
  try {
    const saved = JSON.parse(
      window.localStorage.getItem(VIEWER_SIZE_STORAGE_KEY) ?? 'null',
    ) as ViewerSize | null;
    if (saved && Number.isFinite(saved.width) && Number.isFinite(saved.height)) {
      return clampViewerSize(saved.width, saved.height);
    }
  } catch {
    /* storage unavailable/corrupt: fall through to the default size */
  }
  return clampViewerSize(
    Math.min(1380, window.innerWidth - 16),
    window.innerHeight - 16,
  );
}

/**
 * In-browser file viewer. The server streams bytes by indexed id; this
 * component probes the view URL first so a moved or locked file reports
 * its real message instead of a broken frame. PDFs are fetched in embed
 * mode and previewed from a blob: URL (download managers never see a
 * .pdf URL), and sibling navigation walks the same folder's files.
 */
export default function FileViewer({
  fileId,
  siblings = [],
  onNavigate,
  onClose,
  onNotice,
  onOpenReport,
}: FileViewerProps) {
  const [file, setFile] = useState<FileItem | null>(null);
  const [probe, setProbe] = useState<ProbeState>({ kind: 'loading' });
  const [attempt, setAttempt] = useState(0);
  // PDFs come from the shared cache in PdfViewer (embed-mode blob URLs,
  // so download managers cannot hijack the preview — see `local.ts`).
  const [maximized, setMaximized] = useState(false);
  const [viewerSize, setViewerSize] = useState(initialViewerSize);
  const viewerOpen = fileId !== null;
  const modalRef = useRef<HTMLDivElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);
  const viewerDragRef = useRef<{
    startX: number;
    startY: number;
    startWidth: number;
    startHeight: number;
  } | null>(null);

  useEffect(() => {
    if (fileId === null) return;
    let cancelled = false;
    const controller = new AbortController();
    setFile(null);
    setProbe({ kind: 'loading' });
    getFile(fileId)
      .then(async (loaded) => {
        if (cancelled) return;
        setFile(loaded);
        if ((loaded.ext ?? '').toLowerCase() === 'pdf') {
          // The shared usePdfObjectUrl hook below owns the embed-mode
          // fetch, its loading/error states and the cache; here the
          // metadata alone is enough to call the file ready.
          setProbe({ kind: 'ready' });
          return;
        }
        try {
          const response = await fetch(loaded.view_url, {
            headers: { Range: 'bytes=0-0' },
            signal: controller.signal,
          });
          if (cancelled) return;
          if (response.ok || response.status === 206) {
            // A server that ignores Range returns the whole file with 200.
            // Cancel that body so probing does not download a large video.
            if (response.status === 200) await response.body?.cancel();
            if (!cancelled) setProbe({ kind: 'ready' });
          } else {
            let detail = `The server returned ${response.status}.`;
            try {
              const body = (await response.json()) as { detail?: string };
              if (body.detail) detail = body.detail;
            } catch {
              /* keep the status message */
            }
            setProbe({ kind: 'error', detail });
          }
        } catch {
          if (!cancelled) {
            setProbe({
              kind: 'error',
              detail: 'Could not reach the server to read this file.',
            });
          }
        }
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setFile(null);
          setProbe({
            kind: 'error',
            detail: error instanceof Error ? error.message : 'Could not load file details.',
          });
        }
      });
    return () => {
      cancelled = true;
      controller.abort();
    };
  }, [fileId, attempt]);

  const close = useCallback(() => {
    setMaximized(false);
    onClose();
  }, [onClose]);

  // Remember a drag-resized viewer size across opens.
  useEffect(() => {
    if (!viewerSize) return;
    try {
      window.localStorage.setItem(VIEWER_SIZE_STORAGE_KEY, JSON.stringify(viewerSize));
    } catch {
      /* storage unavailable: the size just won't persist */
    }
  }, [viewerSize]);

  // Corner-drag resizing. Pointer capture keeps move/up events flowing
  // to the handle even while the cursor is over the preview frame.
  const startViewerResize = (event: React.PointerEvent<HTMLDivElement>) => {
    if (maximized || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const rect = modalRef.current?.getBoundingClientRect();
    viewerDragRef.current = {
      startX: event.clientX,
      startY: event.clientY,
      startWidth: rect?.width ?? viewerSize?.width ?? 1040,
      startHeight: rect?.height ?? viewerSize?.height ?? 700,
    };
    try {
      event.currentTarget.setPointerCapture(event.pointerId);
    } catch {
      /* capture unsupported: moves still track while over the handle */
    }
    event.currentTarget.focus({ preventScroll: true });
    event.preventDefault();
  };

  const moveViewerResize = (event: React.PointerEvent<HTMLDivElement>) => {
    const drag = viewerDragRef.current;
    if (!drag) return;
    setViewerSize(
      clampViewerSize(
        drag.startWidth + event.clientX - drag.startX,
        drag.startHeight + event.clientY - drag.startY,
      ),
    );
  };

  const endViewerResize = () => {
    viewerDragRef.current = null;
  };

  const keyViewerResize = (event: React.KeyboardEvent<HTMLDivElement>) => {
    if (maximized) return;
    const current = modalRef.current?.getBoundingClientRect();
    const base = viewerSize ?? {
      width: current?.width ?? 1040,
      height: current?.height ?? 700,
    };
    const step = event.shiftKey ? 64 : 16;
    switch (event.key) {
      case 'ArrowRight':
        setViewerSize(clampViewerSize(base.width + step, base.height));
        break;
      case 'ArrowLeft':
        setViewerSize(clampViewerSize(base.width - step, base.height));
        break;
      case 'ArrowDown':
        setViewerSize(clampViewerSize(base.width, base.height + step));
        break;
      case 'ArrowUp':
        setViewerSize(clampViewerSize(base.width, base.height - step));
        break;
      case 'Enter':
        setMaximized(true);
        break;
      default:
        return;
    }
    event.preventDefault();
  };

  const isPdf = (file?.ext ?? '').toLowerCase() === 'pdf';
  const {
    url: pdfBlobUrl,
    error: pdfError,
    loading: pdfLoading,
    retry: retryPdf,
  } = usePdfObjectUrl(file?.view_url ?? '', isPdf && fileId !== null);

  const siblingIndex = fileId === null ? -1 : siblings.indexOf(fileId);
  const step = useCallback(
    (delta: number) => {
      if (siblingIndex < 0) return;
      const next = siblings[siblingIndex + delta];
      if (next !== undefined) onNavigate?.(next);
    },
    [siblingIndex, siblings, onNavigate],
  );

  useEffect(() => {
    if (!viewerOpen) return undefined;
    const previous =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    previousFocusRef.current = previous;
    modalRef.current?.focus({ preventScroll: true });
    return () => {
      previousFocusRef.current?.focus({ preventScroll: true });
      previousFocusRef.current = null;
    };
  }, [viewerOpen]);

  useEffect(() => {
    if (fileId === null) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        close();
        return;
      }
      if (event.key === 'Tab') {
        const modal = modalRef.current;
        if (!modal) return;
        const focusable = Array.from(
          modal.querySelectorAll<HTMLElement>(
            'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), iframe, video, audio, [tabindex]:not([tabindex="-1"])',
          ),
        );
        if (focusable.length === 0) {
          event.preventDefault();
          modal.focus({ preventScroll: true });
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        const outside = !modal.contains(active);
        if (event.shiftKey && (active === first || outside)) {
          event.preventDefault();
          last?.focus({ preventScroll: true });
        } else if (!event.shiftKey && (active === last || outside)) {
          event.preventDefault();
          first?.focus({ preventScroll: true });
        }
        return;
      }
      if (
        event.ctrlKey ||
        event.metaKey ||
        event.altKey ||
        isNativeKeyTarget(event.target)
      ) {
        return;
      }
      if (event.key === 'ArrowLeft') step(-1);
      else if (event.key === 'ArrowRight') step(1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [fileId, close, step]);

  if (fileId === null) return null;

  const ext = (file?.ext ?? '').toLowerCase();
  const previewKind = IMAGE_EXTS.has(ext)
    ? 'image'
    : VIDEO_EXTS.has(ext)
      ? 'video'
      : AUDIO_EXTS.has(ext)
        ? 'audio'
        : ext === 'pdf' || TEXT_EXTS.has(ext)
          ? 'frame'
          : 'unsupported';

  return (
    <div
      className={cn(
        'fixed inset-0 z-[70] flex items-center justify-center bg-[rgba(17,24,39,0.45)]',
        maximized ? 'p-0' : 'p-2',
      )}
      role="presentation"
      onClick={close}
    >
      <div
        ref={modalRef}
        role="dialog"
        aria-modal="true"
        aria-label={file ? `File viewer: ${file.name}` : 'File viewer'}
        tabIndex={-1}
        className={cn(
          'relative flex w-[min(1380px,calc(100vw-1rem))] max-w-[calc(100vw-1rem)] flex-col rounded-[18px] border border-border bg-card p-3 shadow-pop max-[600px]:p-2',
          'h-[calc(100dvh-1rem)] max-h-[calc(100dvh-1rem)]',
          maximized && 'h-full w-full max-h-none max-w-none rounded-none',
        )}
        style={
          maximized
            ? undefined
            : { width: `${viewerSize.width}px`, height: `${viewerSize.height}px` }
        }
        onClick={(event) => event.stopPropagation()}
      >
        <div className="mb-2 flex shrink-0 flex-wrap items-start justify-between gap-2">
          <div className="min-w-0 flex-1 max-[600px]:w-full">
            <h2 className="m-0 max-w-full overflow-hidden text-[17px] font-semibold text-ink text-ellipsis whitespace-nowrap sm:max-w-[min(720px,55vw)]">
              {file ? file.name : 'Loading file…'}
            </h2>
            {file && (
              <p className="m-[3px_0_0] max-w-full overflow-hidden text-[12.5px] text-muted-foreground text-ellipsis whitespace-nowrap sm:max-w-[min(720px,55vw)]">
                {file.root} · {file.folder || 'top level'} · {formatSize(file.size)} ·{' '}
                {formatDateTime(file.modified)}
              </p>
            )}
          </div>
          <span className="inline-flex min-w-0 flex-wrap items-center justify-end gap-2 max-[600px]:w-full max-[600px]:justify-start">
            {siblings.length > 1 && (
              <span className="inline-flex items-center gap-1">
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Previous file"
                  disabled={siblingIndex <= 0}
                  onClick={() => step(-1)}
                >
                  <ChevronLeft size={16} aria-hidden="true" />
                </Button>
                <span className="min-w-[52px] text-center text-xs text-muted-foreground">
                  {siblingIndex >= 0 ? `${siblingIndex + 1} / ${siblings.length}` : ''}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="icon"
                  aria-label="Next file"
                  disabled={siblingIndex < 0 || siblingIndex >= siblings.length - 1}
                  onClick={() => step(1)}
                >
                  <ChevronRight size={16} aria-hidden="true" />
                </Button>
              </span>
            )}
            {file && (
              <>
                <Button asChild size="sm" variant="outline">
                  <a
                    href={file.view_url}
                    target="_blank"
                    rel="noreferrer"
                    title="Open the native viewer with full page controls"
                  >
                    <ExternalLink size={14} aria-hidden="true" /> Open in browser
                  </a>
                </Button>
                {onOpenReport && (
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    title="Open the single-page report: preview, linked records and letters"
                    onClick={() => onOpenReport(file.id)}
                  >
                    <FileText size={14} aria-hidden="true" /> File report
                  </Button>
                )}
                {file.drive_url && (
                  <a
                    className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-[var(--divider-soft)] bg-secondary px-3.5 text-[13px] font-normal text-secondary-foreground no-underline hover:bg-card hover:text-ink"
                    href={file.drive_url}
                    target="_blank"
                    rel="noreferrer"
                  >
                    <ExternalLink size={14} aria-hidden="true" /> Drive
                  </a>
                )}
                <a
                  className="inline-flex h-8 items-center justify-center gap-1.5 rounded-full border border-primary bg-primary px-3.5 text-[13px] font-normal text-primary-foreground no-underline hover:brightness-110"
                  href={file.download_url}
                >
                  <Download size={14} aria-hidden="true" /> Download
                </a>
              </>
            )}
            <Button
              type="button"
              variant="outline"
              size="icon"
              aria-label={maximized ? 'Restore viewer size' : 'Maximize viewer'}
              title={maximized ? 'Restore size' : 'Maximize'}
              onClick={() => setMaximized((value) => !value)}
            >
              {maximized ? <Minimize2 size={16} aria-hidden="true" /> : <Maximize2 size={16} aria-hidden="true" />}
            </Button>
            <Button type="button" variant="outline" size="icon" aria-label="Close viewer" onClick={close}>
              <X size={16} aria-hidden="true" />
            </Button>
          </span>
        </div>

        <div className="flex min-h-0 flex-1 flex-col">
          {probe.kind === 'loading' && (
            <div className="px-4 py-10 text-center text-muted-foreground">Opening file…</div>
          )}
          {probe.kind === 'error' && (
            <div className="m-auto max-w-[480px] p-6 text-center">
              <p className="text-accent-red">{probe.detail}</p>
              <Button
                type="button"
                variant="outline"
                onClick={() => {
                  setAttempt((value) => value + 1);
                  onNotice('Retrying…', 'info');
                }}
              >
                Retry
              </Button>
            </div>
          )}
          {probe.kind === 'ready' && file && previewKind === 'frame' && ext === 'pdf' && pdfBlobUrl && (
            <PdfFrame url={pdfBlobUrl} name={file.name} showControls />
          )}
          {probe.kind === 'ready' && file && previewKind === 'frame' && ext === 'pdf' && !pdfBlobUrl && (
            <PdfStatus
              loading={pdfLoading}
              error={pdfError}
              onRetry={() => {
                retryPdf();
                setAttempt((value) => value + 1);
              }}
            />
          )}
          {probe.kind === 'ready' && file && previewKind === 'frame' && ext !== 'pdf' && (
            <iframe
              className="w-full flex-1 rounded-md border border-border bg-card"
              title={file.name}
              src={file.view_url}
            />
          )}
          {probe.kind === 'ready' && file && previewKind === 'image' && (
            <img className="m-auto max-h-full max-w-full object-contain" src={file.view_url} alt={file.name} />
          )}
          {probe.kind === 'ready' && file && previewKind === 'video' && (
            <video className="m-auto max-h-full max-w-full rounded-md bg-black" controls src={file.view_url} />
          )}
          {probe.kind === 'ready' && file && previewKind === 'audio' && (
            <div className="m-auto w-[min(520px,100%)]">
              <audio className="w-full" controls src={file.view_url} />
            </div>
          )}
          {probe.kind === 'ready' && file && previewKind === 'unsupported' && (
            <div className="m-auto max-w-[480px] p-6 text-center">
              <p>
                No in-browser preview for <strong>.{ext || '—'}</strong> files.
              </p>
              <p className="text-muted-foreground">
                Download it to open in its own application
                {file.drive_url ? ', or use “Open in Drive” above.' : '.'}
              </p>
            </div>
          )}
        </div>
        {!maximized && (
          <div
            className="absolute right-0.5 bottom-0.5 z-[2] flex size-[26px] cursor-nwse-resize touch-none select-none items-center justify-center rounded-md text-faint outline-none hover:bg-header hover:text-accent-blue focus-visible:bg-header focus-visible:text-accent-blue"
            role="separator"
            aria-label="Resize viewer"
            aria-valuemin={Math.min(320, Math.max(1, window.innerWidth - 16))}
            aria-valuemax={Math.max(1, window.innerWidth - 16)}
            aria-valuenow={viewerSize.width}
            aria-valuetext={`${viewerSize.width} × ${viewerSize.height} pixels`}
            tabIndex={0}
            title="Drag to resize · Arrow keys when focused · Enter to maximize"
            onPointerDown={startViewerResize}
            onPointerMove={moveViewerResize}
            onPointerUp={endViewerResize}
            onPointerCancel={endViewerResize}
            onKeyDown={keyViewerResize}
            onDoubleClick={() => setMaximized(true)}
          >
            <GripHorizontal size={16} className="rotate-45" aria-hidden="true" />
          </div>
        )}
      </div>
    </div>
  );
}
