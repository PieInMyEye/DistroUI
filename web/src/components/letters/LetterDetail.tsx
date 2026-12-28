import { useEffect, useState, type ReactNode } from 'react';
import { ArrowUpRight, Check, Copy, Download, ExternalLink, Maximize2, PanelRightClose, Plus } from 'lucide-react';
import { PANE_ICON_BUTTON_CLASS } from '../PaneBar';
import type { LetterItem, LetterLocalBrowse, LetterTrace } from '../../types';
import { cn } from '../../lib/utils';
import { formatDisplayDate, splitStatus } from '../../lib/format';
import { connectionLabel, letterParty } from '../../lib/letterThreads';
import { isPdfFileName } from '../../lib/pdf';

import { LetterPendingBadge, TraceRow } from './LetterParts';
import PreviewModeToggle, { type PreviewMode } from '../PreviewModeToggle';
import {
  ExpandedPdfDialog,
  PdfFrame,
  PdfStatus,
  usePdfObjectUrl,
} from '../PdfViewer';
import { Button } from '../ui/button';
import CollapsiblePanel from '../CollapsiblePanel';
import { prefetchPdf } from '../PdfViewer';
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '../ui/select';

interface PdfSource {
  name: string;
  viewUrl: string;
  downloadUrl: string;
}

const CHIP_BASE =
  'inline-block rounded-full border px-2 py-0.5 text-xs font-semibold whitespace-nowrap';

const BAR_LABEL =
  'shrink-0 text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase';

const BAR_ICON_BUTTON =
  'inline-flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-full border border-[var(--divider-soft)] bg-secondary text-secondary-foreground transition-colors hover:bg-card hover:text-ink disabled:cursor-not-allowed disabled:opacity-40';

/** The reader's whole chrome: identity on the left, actions on the right. */
function ReaderBar({
  label,
  title,
  threadCount,
  loading,
  children,
}: {
  label: string;
  title: string;
  threadCount?: number;
  loading?: boolean;
  children?: ReactNode;
}) {
  return (
    <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 border-b border-border bg-card px-2 py-1">
      <span className={BAR_LABEL}>{label}</span>
      <span className="min-w-0 truncate text-[11.5px] font-semibold text-ink">{title}</span>
      {threadCount !== undefined && threadCount > 1 && (
        <span
          className="shrink-0 rounded-full border border-border bg-muted px-1.5 py-px text-[10px] font-semibold text-secondary-foreground"
          title={`${threadCount} letters share this correspondence thread`}
        >
          Thread · {threadCount}
        </span>
      )}
      {loading && <span className="text-[10.5px] text-muted-foreground">loading…</span>}
      <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1">{children}</div>
    </div>
  );
}

export function LetterDetail({
  letter,
  trace,
  browse,
  onSelect,
  onOpenLocal,
  onOpenFocus,
  onEdit,
  inBasket,
  onToggleBasket,
  paneLabel = 'Reader',
  threadCount = 0,
  traceLoading = false,
  onCollapse,
  collapseDisabled = false,
  collapseTitle,
}: {
  letter: LetterItem | null;
  trace: LetterTrace | null;
  browse: LetterLocalBrowse | null;
  onSelect: (id: number) => void;
  onOpenLocal: (url: string) => void;
  /** Open the letter's full-screen studio report page. */
  onOpenFocus?: (letter: LetterItem) => void;
  onEdit?: () => void;
  inBasket?: boolean;
  onToggleBasket?: (letter: LetterItem) => void;
  /** Pane name in the reader's own bar. */
  paneLabel?: string;
  /** Letters in this correspondence thread (0/1 hides the chip). */
  threadCount?: number;
  traceLoading?: boolean;
  /** Collapse this reader pane to a right-hand rail. */
  onCollapse?: () => void;
  collapseDisabled?: boolean;
  collapseTitle?: string;
}) {
  const collapseButton = onCollapse ? (
    <button
      type="button"
      onClick={onCollapse}
      disabled={collapseDisabled}
      title={collapseTitle ?? 'Hide the reader'}
      aria-label={collapseTitle ?? 'Hide the reader'}
      className={PANE_ICON_BUTTON_CLASS}
    >
      <PanelRightClose size={14} aria-hidden="true" />
    </button>
  ) : null;
  const [preferPdf, setPreferPdf] = useState(true);
  const [pdfName, setPdfName] = useState('');
  const [readingView, setReadingView] = useState(false);
  const [copiedRef, setCopiedRef] = useState(false);
  const letterId = letter?.id ?? null;

  // One PDF list: the primary local file plus every PDF in a bundle folder.
  const pdfSources: PdfSource[] = [];
  const primaryName = letter?.local.primary_file || letter?.local.label || '';
  if (
    letter?.local.view_url &&
    isPdfFileName(primaryName)
  ) {
    pdfSources.push({
      name: primaryName,
      viewUrl: letter.local.view_url,
      downloadUrl: letter.local.download_url,
    });
  }
  for (const file of browse?.files ?? []) {
    if (
      isPdfFileName(file.name) &&
      !pdfSources.some((source) => source.name === file.name)
    ) {
      pdfSources.push({
        name: file.name,
        viewUrl: file.view_url,
        downloadUrl: file.download_url,
      });
    }
  }
  const activePdf =
    pdfSources.find((source) => source.name === pdfName) ?? pdfSources[0] ?? null;
  const showPdf = preferPdf && activePdf !== null;
  const activePdfUrl = activePdf?.viewUrl ?? '';
  const {
    url: pdfBlobUrl,
    error: pdfError,
    loading: pdfLoading,
    retry: retryPdf,
  } = usePdfObjectUrl(activePdfUrl, showPdf);

  // A new letter starts from its own primary PDF, not the previous choice,
  // and any expanded reading view closes with it or with the Web pane.
  useEffect(() => {
    setPdfName('');
    setReadingView(false);
  }, [letterId]);

  useEffect(() => {
    if (!showPdf) setReadingView(false);
  }, [showPdf]);

  const changePreviewMode = (mode: PreviewMode) => {
    setPreferPdf(mode === 'pdf');
    if (mode === 'web') setReadingView(false);
  };

  if (!letter) {
    return (
      <aside className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[18px] border border-border bg-card">
        <ReaderBar label={paneLabel} title="No letter selected">
          {collapseButton}
        </ReaderBar>
        <div className="flex flex-1 items-center justify-center p-6 text-center text-[13px] text-muted-foreground">
          Select a letter to see its details and correspondence chain.
        </div>
      </aside>
    );
  }

  const number = letter.letter_no || '(no letter no.)';
  const dateText =
    [
      letter.date_ad && `${formatDisplayDate(letter.date_ad)} AD`,
      letter.date_bs && `${letter.date_bs} BS`,
    ]
      .filter(Boolean)
      .join(' · ') +
    (letter.date_source === 'BS-in-AD' ? ' (BS recorded in DATE_AD)' : '');

  const allFields: [string, string][] = [
    ['Date', dateText],
    ['Sender', letter.sender],
    ['Recipient', letter.recipient],
    ['CC', letter.cc],
    ['Tags', letter.tags.join(', ')],
    ['In reply to', letter.in_response_to.join('; ')],
    ['Drive file', letter.drive_file_name],
    ['Remarks', letter.remarks],
  ];
  const fields = allFields.filter(([, value]) => value.trim() !== '');

  return (
    <aside className="flex h-full min-h-0 w-full flex-col overflow-hidden rounded-[18px] border border-border bg-card">
      <ReaderBar
        label={paneLabel}
        title={number}
        threadCount={threadCount}
        loading={traceLoading}
      >
        <PreviewModeToggle
          value={showPdf ? 'pdf' : 'web'}
          onChange={changePreviewMode}
          pdfAvailable={activePdf !== null}
        />
        {letter.letter_no && (
          <button
            type="button"
            aria-label="Copy letter number"
            title={copiedRef ? 'Copied!' : 'Copy letter number'}
            onClick={() => {
              void navigator.clipboard?.writeText(letter.letter_no);
              setCopiedRef(true);
              window.setTimeout(() => setCopiedRef(false), 1400);
            }}
            className={BAR_ICON_BUTTON}
          >
            {copiedRef ? <Check size={12} aria-hidden="true" /> : <Copy size={12} aria-hidden="true" />}
          </button>
        )}
        {letter.drive_link && (
          <a
            href={letter.drive_link}
            target="_blank"
            rel="noreferrer"
            aria-label="Open in Google Drive"
            title="Open in Google Drive"
            className={BAR_ICON_BUTTON}
          >
            <ExternalLink size={12} aria-hidden="true" />
          </a>
        )}
        {onToggleBasket && (
          <Button
            type="button"
            size="sm"
            variant={inBasket ? 'default' : 'outline'}
            aria-pressed={inBasket ?? false}
            onClick={() => onToggleBasket(letter)}
          >
            {inBasket ? (
              <Check size={12} aria-hidden="true" />
            ) : (
              <Plus size={12} aria-hidden="true" />
            )}
            Basket
          </Button>
        )}
        {onEdit && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            title="Correct this letter and save it back into the workbook"
            onClick={onEdit}
          >
            Edit
          </Button>
        )}
        {showPdf && activePdf && (
          <>
            <button
              type="button"
              aria-label="Open full-width reading view"
              title="Full-width reading view (Esc to close)"
              onClick={() => setReadingView(true)}
              className={BAR_ICON_BUTTON}
            >
              <Maximize2 size={13} aria-hidden="true" />
            </button>
            {pdfSources.length > 1 && (
              <Select value={activePdf.name} onValueChange={setPdfName}>
                <SelectTrigger className="h-7 w-[150px] py-0 text-[12px]" aria-label="PDF file">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {pdfSources.map((source) => (
                    <SelectItem key={source.name} value={source.name}>
                      {source.name}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <a
              href={activePdf.viewUrl}
              target="_blank"
              rel="noreferrer"
              aria-label="Open PDF in browser"
              title="Open PDF in browser"
              className={BAR_ICON_BUTTON}
            >
              <ExternalLink size={13} aria-hidden="true" />
            </a>
            <a
              href={activePdf.downloadUrl}
              aria-label="Download the PDF"
              title={activePdf.name ? `Download ${activePdf.name}` : 'Download the PDF'}
              className={BAR_ICON_BUTTON}
            >
              <Download size={13} aria-hidden="true" />
            </a>
          </>
        )}
        {onOpenFocus && (
          <Button
            type="button"
            size="sm"
            variant="outline"
            onClick={() => onOpenFocus(letter)}
            title="Open full page report & preview"
            className="h-7 whitespace-nowrap px-2 text-[11.5px]"
          >
            <ArrowUpRight size={13} aria-hidden="true" />
            Open page
          </Button>
        )}
        {collapseButton}
      </ReaderBar>

      <div
        className={cn(
          'flex min-h-0 flex-col gap-2.5 overflow-y-auto p-3',
          showPdf && 'flex-1 gap-0 overflow-hidden p-0',
        )}
      >
        {!showPdf && (
          <div className="flex flex-col gap-1.5">
            <p className="m-0 text-[13.5px] leading-snug font-semibold text-ink">
              {letter.subject || '(no subject)'}
            </p>
            <div className="flex flex-wrap items-center gap-1.5 text-[12px] text-muted-foreground">
              {letter.direction && (
                <span className={cn(CHIP_BASE, 'border-[var(--pill-blue-border)] bg-link-blue text-accent-blue')}>
                  {letter.direction}
                </span>
              )}
              <span className={cn(CHIP_BASE, 'border-border bg-header text-ink')}>
                {letterParty(letter)}
              </span>
              {letter.lot && (
                <span className={cn(CHIP_BASE, 'border-border bg-muted text-secondary-foreground')}>
                  {letter.lot}
                </span>
              )}
              {letter.pending ? (
                <LetterPendingBadge letter={letter} />
              ) : (
                letter.status_raw && (
                  <span className={cn(CHIP_BASE, 'border-border bg-muted text-secondary-foreground')}>
                    {splitStatus(letter.status_raw).stage}
                    {splitStatus(letter.status_raw).with && (
                      <span className="ml-1 font-normal text-muted-foreground">
                        · With: {splitStatus(letter.status_raw).with}
                      </span>
                    )}
                  </span>
                )
              )}
              <span className="text-[11px] text-faint">
                {letter.sheet} · row {letter.row_number}
              </span>
            </div>
          </div>
        )}
        {showPdf && activePdf ? (
          <div className="flex min-h-0 flex-1 flex-col">
            <div className="flex min-h-[180px] flex-1 flex-col">
              {pdfBlobUrl ? (
                <PdfFrame
                  url={pdfBlobUrl}
                  name={activePdf.name}
                  showControls={false}
                  className="rounded-none border-0"
                />
              ) : (
                <PdfStatus
                  loading={pdfLoading}
                  error={pdfError}
                  onRetry={retryPdf}
                />
              )}
            </div>
          </div>
        ) : (
          <>
            <div className="flex min-h-[26px] flex-wrap items-center gap-2">
              {letter.local.view_url && (
                <>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    title={
                      activePdf
                        ? 'Show the PDF inside the app (no download manager)'
                        : 'Open the local file with the system viewer'
                    }
                    onMouseEnter={() => {
                      if (activePdf) prefetchPdf(activePdf.viewUrl);
                    }}
                    onFocus={() => {
                      if (activePdf) prefetchPdf(activePdf.viewUrl);
                    }}
                    onClick={() =>
                      activePdf
                        ? setPreferPdf(true)
                        : onOpenLocal(letter.local.view_url)
                    }
                  >
                    {activePdf ? 'Preview PDF' : 'View local'} ·{' '}
                    {activePdf?.name ?? letter.local.label}
                  </Button>
                  <a
                    className="inline-flex h-6 items-center justify-center gap-1.5 rounded-full border border-[var(--divider-soft)] bg-secondary px-2.5 text-[11.5px] font-normal text-secondary-foreground no-underline hover:border-faint hover:bg-header hover:text-ink"
                    href={letter.local.download_url}
                  >
                    Download
                  </a>
                </>
              )}
              {letter.local.kind === 'missing' && (
                <span className="text-muted-foreground">
                  Local copy linked in the log was not found on the server
                </span>
              )}
              {!letter.drive_link &&
                letter.local.kind !== 'missing' &&
                !letter.local.available && (
                  <span className="text-muted-foreground">
                    No Drive link or local copy resolved
                  </span>
                )}
            </div>

            {browse && browse.files.length > 0 && (
              <CollapsiblePanel
                variant="plain"
                title="Local bundle folder"
                subtitle={`${browse.label} · ${browse.files.length} files`}
                storageKey="ed-letter-bundle"
              >
                <div className="flex flex-col gap-1">
                  {browse.files.map((file) => (
                    <div
                      key={file.name}
                      className="flex items-center justify-between gap-2 text-[12.5px]"
                    >
                      <span className="min-w-0 overflow-hidden text-ellipsis whitespace-nowrap" title={file.name}>
                        {file.name}
                      </span>
                      <span className="shrink-0">
                        {file.name.toLowerCase().endsWith('.pdf') ? (
                          <button
                            type="button"
                            className="cursor-pointer border-0 bg-transparent p-0 text-[13px] text-foreground underline decoration-dotted decoration-accent-blue underline-offset-4 hover:text-accent-blue"
                            onMouseEnter={() => prefetchPdf(file.view_url)}
                            onFocus={() => prefetchPdf(file.view_url)}
                            onClick={() => {
                              setPdfName(file.name);
                              setPreferPdf(true);
                            }}
                          >
                            View
                          </button>
                        ) : (
                          <a
                            className="text-foreground underline decoration-dotted decoration-accent-blue underline-offset-4 hover:text-accent-blue"
                            href={file.view_url}
                            target="_blank"
                            rel="noreferrer"
                          >
                            View
                          </a>
                        )}{' '}
                        ·{' '}
                        <a
                          className="text-foreground underline decoration-dotted decoration-accent-blue underline-offset-4 hover:text-accent-blue"
                          href={file.download_url}
                        >
                          Download
                        </a>
                      </span>
                    </div>
                  ))}
                </div>
              </CollapsiblePanel>
            )}

            <CollapsiblePanel variant="plain" title="Letter details" storageKey="ed-letter-details" defaultOpen={false}>
            <dl className="m-0 flex flex-col">
              {fields.map(([label, value]) => (
                <div
                  key={label}
                  className="grid grid-cols-[128px_1fr] gap-2.5 border-t border-row-border py-2 text-[13px]"
                >
                  <dt className="text-muted-foreground">{label}</dt>
                  <dd className="m-0 text-foreground [word-break:break-word]">{value}</dd>
                </div>
              ))}
            </dl>
            </CollapsiblePanel>

            {trace && trace.history.length > 1 && (
              <CollapsiblePanel
                variant="plain"
                title="Correspondence history"
                subtitle={`${trace.history.length} letters in thread`}
                storageKey="ed-letter-history"
              >
                <div className="flex flex-col gap-1">
                  {trace.history.map((item) => (
                    <TraceRow
                      key={item.id}
                      letter={item}
                      current={item.id === letter.id}
                      relation={item.id === letter.id ? undefined : connectionLabel(letter, item)}
                      party={letterParty(item)}
                      onSelect={onSelect}
                    />
                  ))}
                </div>
              </CollapsiblePanel>
            )}

            {trace && trace.unresolved_refs.length > 0 && (
              <CollapsiblePanel
                variant="plain"
                title="Unresolved references"
                subtitle={`${trace.unresolved_refs.length}`}
                storageKey="ed-letter-unresolved"
                defaultOpen={false}
              >
                <div className="flex flex-col gap-0.5">
                  {trace.unresolved_refs.map((ref) => (
                    <div key={ref} className="px-2 py-1.5 text-[12.5px] text-muted-foreground">
                      ○ {ref} (not in the letters workbook)
                    </div>
                  ))}
                </div>
              </CollapsiblePanel>
            )}
          </>
        )}
      </div>
      {showPdf && activePdf && (
        <ExpandedPdfDialog
          open={readingView}
          onOpenChange={setReadingView}
          url={pdfBlobUrl}
          viewUrl={activePdf.viewUrl}
          name={activePdf.name}
          downloadUrl={activePdf.downloadUrl}
          loading={pdfLoading}
          error={pdfError}
          onRetry={retryPdf}
        />
      )}
    </aside>
  );
}
