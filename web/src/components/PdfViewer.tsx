import { useCallback, useEffect, useState } from 'react';
import { Download, ExternalLink, Loader2, RefreshCw } from 'lucide-react';
import { fetchAsObjectUrl } from '../local';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';

/*
 * Shared PDF blob cache. Every preview surface (record inspector,
 * letter detail, file viewer, report, expanded dialog) used to fetch,
 * own and revoke its own object URL — so toggling Web/PDF, switching
 * siblings or reopening the same file paid the full download again.
 * Now one fetch per view URL fills the cache, concurrent callers share
 * the in-flight promise, and revisitng a preview is a cache hit with no
 * flicker. Object URLs live in the cache (bounded LRU) instead of being
 * revoked on unmount; eviction revokes.
 */
const PDF_CACHE_LIMIT = 10;
const pdfCache = new Map<string, string>();
const pdfInflight = new Map<string, Promise<string>>();

function cachePdf(url: string, objectUrl: string): string {
  pdfCache.delete(url);
  pdfCache.set(url, objectUrl);
  while (pdfCache.size > PDF_CACHE_LIMIT) {
    const oldest = pdfCache.keys().next().value as string;
    URL.revokeObjectURL(pdfCache.get(oldest) as string);
    pdfCache.delete(oldest);
  }
  return objectUrl;
}

/** Start (or join) the fetch for a PDF view URL and cache its blob URL. */
export function loadPdfObjectUrl(viewUrl: string): Promise<string> {
  const cached = pdfCache.get(viewUrl);
  if (cached) {
    // Refresh recency for LRU eviction.
    pdfCache.delete(viewUrl);
    pdfCache.set(viewUrl, cached);
    return Promise.resolve(cached);
  }
  const inflight = pdfInflight.get(viewUrl);
  if (inflight) return inflight;
  const promise = fetchAsObjectUrl(viewUrl, 'application/pdf')
    .then((objectUrl) => cachePdf(viewUrl, objectUrl))
    .finally(() => pdfInflight.delete(viewUrl));
  pdfInflight.set(viewUrl, promise);
  return promise;
}

/** Warm the cache (row hover, button hover) so the click feels instant. */
export function prefetchPdf(viewUrl: string): void {
  if (viewUrl) void loadPdfObjectUrl(viewUrl).catch(() => undefined);
}

/** Drop a cached PDF (after a failed load) so retry really refetches. */
export function invalidatePdf(viewUrl: string): void {
  const cached = pdfCache.get(viewUrl);
  if (cached) URL.revokeObjectURL(cached);
  pdfCache.delete(viewUrl);
  pdfInflight.delete(viewUrl);
}

/** Drop every cached PDF (workbooks/files changed; ids may have shifted). */
export function invalidateAllPdfs(): void {
  for (const objectUrl of pdfCache.values()) URL.revokeObjectURL(objectUrl);
  pdfCache.clear();
  pdfInflight.clear();
}

/** Fetch a PDF as a same-origin blob; cached across every preview surface. */
export function usePdfObjectUrl(viewUrl: string, enabled = true) {
  // Keep the URL and the request it belongs to together. A previous
  // implementation kept the old blob URL while the next file was loading,
  // so switching siblings could show the wrong PDF (or hide a new error).
  const [state, setState] = useState<{
    key: string;
    url: string;
    error: string;
  }>({ key: '', url: '', error: '' });
  const [attempt, setAttempt] = useState(0);
  const requestKey = enabled ? viewUrl : '';
  const current =
    state.key === requestKey ? state : { key: requestKey, url: '', error: '' };

  const retry = useCallback(() => {
    if (viewUrl) invalidatePdf(viewUrl);
    setState({ key: enabled ? viewUrl : '', url: '', error: '' });
    setAttempt((value) => value + 1);
  }, [enabled, viewUrl]);

  useEffect(() => {
    let cancelled = false;
    const key = enabled ? viewUrl : '';
    if (!key) {
      setState({ key: '', url: '', error: '' });
      return undefined;
    }

    const cached = pdfCache.get(viewUrl);
    if (cached) {
      setState({ key, url: cached, error: '' });
      return undefined;
    }

    // Clear both values before starting the request. The keyed render
    // fallback above also prevents one stale paint when the URL changes.
    setState({ key, url: '', error: '' });
    loadPdfObjectUrl(viewUrl)
      .then((nextUrl) => {
        if (!cancelled) setState({ key, url: nextUrl, error: '' });
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setState({
            key,
            url: '',
            error:
              loadError instanceof Error
                ? loadError.message
                : 'Could not load the PDF.',
          });
        }
      });
    return () => {
      cancelled = true;
    };
  }, [viewUrl, enabled, attempt]);

  return {
    url: current.url,
    error: current.error,
    loading: Boolean(requestKey) && !current.url && !current.error,
    retry,
  };
}

interface PdfFrameProps {
  url: string;
  name: string;
  className?: string;
  /** Keep the browser's page/zoom controls when a reading view needs them. */
  showControls?: boolean;
}

export function PdfFrame({ url, name, className, showControls = false }: PdfFrameProps) {
  // Track the URL that finished loading rather than a boolean. When a
  // sibling or bundle PDF changes, the new frame starts hidden until its
  // own load event instead of inheriting the previous frame's state.
  const [loadedUrl, setLoadedUrl] = useState('');
  const loaded = loadedUrl === url;
  return (
    <iframe
      key={url}
      className={cn(
        'block min-h-0 w-full flex-1 rounded-lg border border-border bg-card transition-opacity duration-200',
        !loaded && 'opacity-0',
        className,
      )}
      src={`${url}#view=FitH&navpanes=0&toolbar=${showControls ? '1' : '0'}`}
      title={`PDF: ${name}`}
      loading="lazy"
      onLoad={() => setLoadedUrl(url)}
    />
  );
}

interface PdfStatusProps {
  loading: boolean;
  error: string;
  onRetry: () => void;
  className?: string;
}

export function PdfStatus({ loading, error, onRetry, className }: PdfStatusProps) {
  if (error) {
    return (
      <div
        role="alert"
        className={cn(
          'flex min-h-0 flex-1 flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-accent-red bg-danger-bg p-6 text-center text-[13px] text-accent-red',
          className,
        )}
      >
        <span>{error}</span>
        <Button type="button" size="sm" variant="outline" onClick={onRetry}>
          <RefreshCw size={13} aria-hidden="true" /> Retry
        </Button>
      </div>
    );
  }
  return (
    <div
      role="status"
      className={cn(
        'flex min-h-0 flex-1 items-center justify-center gap-2 rounded-lg border border-dashed border-border p-6 text-center text-[13px] text-muted-foreground',
        className,
      )}
    >
      {loading ? (
        <>
          <Loader2 size={15} className="animate-spin" aria-hidden="true" />
          Loading PDF…
        </>
      ) : (
        'PDF preview is unavailable.'
      )}
    </div>
  );
}

interface ExpandedPdfDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  url: string;
  /** Server inline URL for navigation; blob URLs are only for the iframe. */
  viewUrl: string;
  name: string;
  downloadUrl?: string;
  loading: boolean;
  error: string;
  onRetry: () => void;
}

/** A near-full-viewport reading view with an explicit native-browser escape. */
export function ExpandedPdfDialog({
  open,
  onOpenChange,
  url,
  viewUrl,
  name,
  downloadUrl,
  loading,
  error,
  onRetry,
}: ExpandedPdfDialogProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="flex h-[calc(100dvh-2rem)] max-h-[calc(100dvh-2rem)] w-[calc(100vw-2rem)] max-w-[calc(100vw-2rem)] flex-col gap-0 overflow-hidden rounded-xl p-0">
        <DialogHeader className="shrink-0 space-y-0 border-b border-border px-4 py-3 pr-12">
          <DialogTitle className="truncate text-sm">{name}</DialogTitle>
          <DialogDescription className="text-xs">Expanded PDF preview</DialogDescription>
        </DialogHeader>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 px-3 pt-3">
          <Button asChild size="sm" variant="outline">
            <a href={viewUrl} target="_blank" rel="noreferrer">
              <ExternalLink size={13} aria-hidden="true" /> Open in browser
            </a>
          </Button>
          {downloadUrl && (
            <Button asChild size="sm" variant="outline">
              <a href={downloadUrl}>
                <Download size={13} aria-hidden="true" /> Download
              </a>
            </Button>
          )}
        </div>
        <div className="flex min-h-0 flex-1 flex-col p-3 pt-2">
          {url ? (
            <PdfFrame url={url} name={name} showControls />
          ) : (
            <PdfStatus loading={loading} error={error} onRetry={onRetry} />
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
