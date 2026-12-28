import { useEffect, useState } from 'react';
import { ArrowUpRight, Check, ExternalLink, History, PanelRightClose, Plus } from 'lucide-react';
import { getFile } from '../api';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import type { RecordItem } from '../types';
import { DrivePill, PendingBadge, warmFilePreview } from './RecordTable';
import CollapsiblePanel from './CollapsiblePanel';
import { capitalize, formatDisplayDate } from '../lib/format';
import { isPdfFileName } from '../lib/pdf';
import { revisionBadgeLabel } from '../lib/recordRevisions';
import { cn } from '../lib/utils';
import { PANE_ICON_BUTTON_CLASS } from './PaneBar';
import { Button } from './ui/button';
import PreviewModeToggle from './PreviewModeToggle';
import { PdfFrame, PdfStatus, usePdfObjectUrl } from './PdfViewer';

interface RecordDetailProps {
  record: RecordItem | null;
  preferPdf: boolean;
  setPreferPdf: (value: boolean) => void;
  choice?: { record: number; file: number };
  setChoice: (value: { record: number; file: number }) => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
  onOpenFile?: (fileId: number, siblings?: number[]) => void;
  /** Open the record's full-screen studio report page. */
  onOpenFocus?: (record: RecordItem) => void;
  inBasket?: boolean;
  onToggleBasket?: (record: RecordItem) => void;
  /** Pane name shown in the inspector's own bar (e.g. "Preview"). */
  paneLabel?: string;
  /** All revisions of the selected drawing/document/material, newest first. */
  revisions?: RecordItem[];
  /** Jump to another revision in the same family. */
  onSelectRecord?: (id: number) => void;
  /** Collapse this preview pane to a right-hand rail. */
  onCollapse?: () => void;
  collapseDisabled?: boolean;
  collapseTitle?: string;
}

const FIELD_ROWS: { label: string; pick: (record: RecordItem) => string }[] = [
  { label: 'Request No', pick: (r) => r.request_no },
  { label: 'Receive Date', pick: (r) => formatDisplayDate(r.receive_date) },
  { label: 'Engineer Comments', pick: (r) => r.engineer_comments },
  { label: 'File Currently At', pick: (r) => r.file_currently_at },
  { label: 'Action Assign To', pick: (r) => r.action_assign_to },
  { label: 'Info Given To', pick: (r) => r.info_given_to },
  { label: 'Action Taken Date', pick: (r) => formatDisplayDate(r.action_taken_date) },
  { label: 'Pending Since', pick: (r) => formatDisplayDate(r.pending_since) },
  { label: 'Categories', pick: (r) => r.categories },
  { label: 'Sub Categories', pick: (r) => r.sub_categories },
];

/**
 * Read-only record inspector for the Search tab: identity up top, Drive
 * links as actions, full revision history (matching Letters' correspondence
 * history), and workflow fields. Empty fields are omitted.
 */
export default function RecordDetail({
  preferPdf,
  setPreferPdf,
  choice,
  setChoice,
  record,
  onNotice,
  onOpenFile,
  onOpenFocus,
  inBasket,
  onToggleBasket,
  paneLabel,
  revisions = [],
  onSelectRecord,
  onCollapse,
  collapseDisabled = false,
  collapseTitle,
}: RecordDetailProps) {
  const collapseButton = onCollapse ? (
    <button
      type="button"
      onClick={onCollapse}
      disabled={collapseDisabled}
      title={collapseTitle ?? 'Hide preview'}
      aria-label={collapseTitle ?? 'Hide preview'}
      className={PANE_ICON_BUTTON_CLASS}
    >
      <PanelRightClose size={14} aria-hidden="true" />
    </button>
  ) : null;

  if (!record) {
    return (
      <aside className="flex min-h-0 flex-col overflow-hidden rounded-[18px] border border-border bg-card">
        {(paneLabel || collapseButton) && (
          <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-border px-2 py-1">
            {paneLabel && (
              <span className="shrink-0 text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase">
                {paneLabel}
              </span>
            )}
            <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground">
              No record selected
            </span>
            {collapseButton}
          </div>
        )}
        <div className="flex flex-1 items-center justify-center p-6 text-center text-[13px] text-muted-foreground">
          Select a record to see its details and revision history.
        </div>
      </aside>
    );
  }

  const pdfs = record.local.files.filter(isPdf);
  const pdf =
    pdfs.find((file) => choice?.record === record.id && choice.file === file.id) ??
    pdfs.find((file) => file.role === 'approved') ??
    pdfs[0];
  const showPdf = preferPdf && !!pdf;
  const expand = (id: number) => onOpenFile?.(id, record.local.files.map((file) => file.id));
  const revCount = revisions.length;

  const copyText = async (text: string, label: string) => {
    try {
      await navigator.clipboard.writeText(text);
      onNotice(`${label} copied.`);
    } catch {
      onNotice(`Could not copy ${label.toLowerCase()}.`, 'error');
    }
  };

  const rows = FIELD_ROWS.map((field) => ({ label: field.label, value: field.pick(record) })).filter(
    (row) => row.value.trim() !== '',
  );

  return (
    <aside className="flex min-h-0 flex-col overflow-hidden rounded-[18px] border border-border bg-card">
      <div className="flex min-h-9 shrink-0 flex-wrap items-center gap-1.5 border-b border-border px-2 py-1">
        {paneLabel && (
          <span className="shrink-0 text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase">
            {paneLabel}
          </span>
        )}
        <span className="min-w-0 truncate text-[11.5px] font-semibold text-ink">
          {record.file_no || '(no file no)'}
        </span>
        {revCount > 1 && (
          <button
            type="button"
            onClick={() => setPreferPdf(false)}
            title={
              showPdf
                ? `Switch to web view to browse all ${revCount} revisions`
                : `${revCount} revisions recorded for this item`
            }
            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-full border border-[var(--pill-blue-border)] bg-link-blue px-1.5 py-px text-[10px] font-semibold text-accent-blue transition-colors hover:brightness-95"
          >
            <History size={12} aria-hidden="true" />
            Revs · {revCount}
          </button>
        )}
        <div className="ml-auto flex min-w-0 flex-wrap items-center gap-1">
          <PreviewModeToggle
            value={showPdf ? 'pdf' : 'web'}
            onChange={(mode) => setPreferPdf(mode === 'pdf')}
            pdfAvailable={!!pdf}
          />
          {showPdf && pdfs.length > 1 && (
            <Select
              value={String(pdf.id)}
              onValueChange={(id) => setChoice({ record: record.id, file: Number(id) })}
            >
              <SelectTrigger aria-label="PDF copy" className="h-7 w-[160px] py-0 text-[12px]">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                {pdfs.map((file) => (
                  <SelectItem key={file.id} value={String(file.id)}>
                    {capitalize(file.role)} · {file.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
          {showPdf && onOpenFile && (
            <Button asChild size="icon" variant="ghost">
              <a
                href={`/api/files/${pdf.id}/view`}
                target="_blank"
                rel="noreferrer"
                aria-label="Open PDF in browser"
                title="Open PDF in browser"
              >
                <ExternalLink size={15} aria-hidden="true" />
              </a>
            </Button>
          )}
          {onOpenFocus && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => onOpenFocus(record)}
              title="Open full page report & preview"
              className="h-7 whitespace-nowrap px-2 text-[11.5px]"
            >
              <ArrowUpRight size={13} aria-hidden="true" />
              Open page
            </Button>
          )}
          {collapseButton}
        </div>
      </div>
      {showPdf ? (
        <RecordPdf key={pdf.id} id={pdf.id} label={pdf.label} />
      ) : (
        <div className="flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto p-3">
          <div className="flex items-start gap-3">
            <div className="min-w-0 flex-1">
              <h3 className="mb-2 text-[13.5px] leading-snug font-semibold text-ink">
                {record.description || '(no description)'}
              </h3>
              <div className="flex flex-wrap items-center gap-2 text-[12.5px] text-muted-foreground">
                <span>{record.category}</span>
                {record.rev && (
                  <span className="inline-block rounded-md border border-border bg-header px-1.5 py-0.5 text-xs font-semibold tabular-nums text-ink">
                    {record.rev}
                  </span>
                )}
                {record.lot && (
                  <span className="inline-block rounded-full border border-border bg-header px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-secondary-foreground">
                    {record.lot}
                  </span>
                )}
                {record.status && (
                  <span className="inline-block rounded-full border border-[var(--pill-blue-border)] bg-link-blue px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-accent-blue">
                    {capitalize(record.status)}
                  </span>
                )}
              </div>
            </div>
          </div>

          <div className="flex min-h-[26px] flex-wrap items-center gap-2">
            {onToggleBasket && (
              <Button
                type="button"
                size="sm"
                variant={inBasket ? 'default' : 'outline'}
                aria-pressed={inBasket ?? false}
                onClick={() => onToggleBasket(record)}
              >
                {inBasket ? (
                  <>
                    <Check size={14} aria-hidden="true" /> In basket — remove
                  </>
                ) : (
                  <>
                    <Plus size={14} aria-hidden="true" /> Add to basket
                  </>
                )}
              </Button>
            )}
            <DrivePill href={record.gdrive_dis} label="Drive" />
            <DrivePill href={record.gdrive_approved} label="Approved" approved />
            {!record.gdrive_dis && !record.gdrive_approved && (
              <span className="text-muted-foreground">No Drive link resolved</span>
            )}
          </div>

          {(() => {
            const workflowLabels = new Set([
              'Engineer Comments',
              'File Currently At',
              'Action Assign To',
              'Info Given To',
              'Action Taken Date',
            ]);
            const workflow = rows.filter((row) => workflowLabels.has(row.label));
            const classification = rows.filter((row) => !workflowLabels.has(row.label));
            const renderRows = (group: typeof rows) =>
              group.map((row) => (
                <DetailRow key={row.label} label={row.label}>
                  {row.value}
                </DetailRow>
              ));
            return (
              <>
                <CollapsiblePanel variant="plain" title="Overview" storageKey="ed-record-overview">
                  <dl className="m-0 flex flex-col">
                    <DetailRow label="File No">
                      <button
                        type="button"
                        className="cursor-pointer border-0 bg-transparent p-0 text-left text-[13px] text-foreground underline decoration-dotted decoration-accent-blue underline-offset-4 hover:text-accent-blue"
                        title="Copy file number"
                        onClick={() => void copyText(record.file_no, 'File number')}
                      >
                        {record.file_no}
                      </button>
                    </DetailRow>
                    {record.rev && <DetailRow label="Rev">{record.rev}</DetailRow>}
                    {record.local.files?.length ? (
                      <DetailRow label="Local copy">
                        <span className="flex flex-wrap gap-2">
                          {record.local.files.map((file) => (
                            <Button
                              key={file.id}
                              className="h-auto min-h-7 max-w-full py-1 text-left whitespace-normal [overflow-wrap:anywhere]"
                              type="button"
                              size="sm"
                              variant="outline"
                              onMouseEnter={() => warmFilePreview(file.id)}
                              onFocus={() => warmFilePreview(file.id)}
                              onClick={() => {
                                if (!isPdf(file)) return expand(file.id);
                                setChoice({ record: record.id, file: file.id });
                                setPreferPdf(true);
                              }}
                            >
                              View {file.role === 'approved' ? 'approved' : 'distributed'} · {file.label}
                            </Button>
                          ))}
                        </span>
                      </DetailRow>
                    ) : record.local.available ? (
                      <DetailRow label="Local copy">
                        {record.local.label}
                        <span className="text-muted-foreground"> — opens from the desktop app</span>
                      </DetailRow>
                    ) : (
                      <DetailRow label="Local copy">
                        <span className="text-muted-foreground">Not resolved</span>
                      </DetailRow>
                    )}
                    {record.status === 'pending' && (
                      <DetailRow label="Pending">
                        <PendingBadge record={record} />
                      </DetailRow>
                    )}
                  </dl>
                </CollapsiblePanel>

                {revCount > 1 && (
                  <CollapsiblePanel
                    variant="plain"
                    title="Revision history"
                    subtitle={`${revCount} revisions`}
                    storageKey="ed-record-revisions"
                  >
                    <div className="flex flex-col gap-1">
                      {revisions.map((item, idx) => (
                        <RevisionHistoryRow
                          key={item.id}
                          item={item}
                          current={item.id === record.id}
                          relation={revisionBadgeLabel(idx)}
                          onSelect={onSelectRecord}
                        />
                      ))}
                    </div>
                  </CollapsiblePanel>
                )}

                {workflow.length > 0 && (
                  <CollapsiblePanel
                    variant="plain"
                    title="Workflow"
                    subtitle={`${workflow.length} fields`}
                    storageKey="ed-record-workflow"
                    defaultOpen={false}
                  >
                    <dl className="m-0 flex flex-col">{renderRows(workflow)}</dl>
                  </CollapsiblePanel>
                )}
                {classification.length > 0 && (
                  <CollapsiblePanel
                    variant="plain"
                    title="Dates & classification"
                    subtitle={`${classification.length} fields`}
                    storageKey="ed-record-classification"
                    defaultOpen={false}
                  >
                    <dl className="m-0 flex flex-col">{renderRows(classification)}</dl>
                  </CollapsiblePanel>
                )}
              </>
            );
          })()}
        </div>
      )}
    </aside>
  );
}

function RevisionHistoryRow({
  item,
  current,
  relation,
  onSelect,
}: {
  item: RecordItem;
  current: boolean;
  relation: 'Latest' | 'Previous';
  onSelect?: (id: number) => void;
}) {
  const dateText = item.receive_date ? formatDisplayDate(item.receive_date) : '';
  const statusText = item.action_status || (item.status ? capitalize(item.status) : '');
  const details = [item.rev, item.file_no, dateText, statusText, item.engineer_comments]
    .filter(Boolean)
    .join(' · ');

  if (current) {
    return (
      <div
        className="flex w-full flex-col gap-0.5 rounded-lg border border-[var(--pill-blue-border)] bg-link-blue px-2.5 py-2 text-[12px] text-ink shadow-[inset_3px_0_0_var(--accent-blue)]"
        title={`${details} — currently viewing`}
        aria-current="true"
      >
        <span className="flex w-full items-center gap-1.5">
          <span className="shrink-0 rounded bg-card px-1.5 py-px text-[10px] font-semibold tabular-nums text-accent-blue">
            {item.rev || '—'}
          </span>
          <span className="min-w-0 flex-1 truncate font-semibold">
            {item.file_no || item.description}
          </span>
          {dateText && (
            <span className="shrink-0 text-[10.5px] tabular-nums text-muted-foreground">
              {dateText}
            </span>
          )}
          <span className="shrink-0 rounded-full bg-card px-1.5 py-px text-[10px] font-semibold text-accent-blue">
            Viewing
          </span>
        </span>
        {(statusText || item.engineer_comments) && (
          <span className="flex w-full items-center gap-1.5 text-[11px] text-muted-foreground">
            {statusText && <span className="shrink-0 font-semibold text-secondary-foreground">{statusText}</span>}
            {item.engineer_comments && <span className="min-w-0 flex-1 truncate">{item.engineer_comments}</span>}
          </span>
        )}
      </div>
    );
  }

  return (
    <button
      type="button"
      className="flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border border-transparent bg-transparent px-2.5 py-2 text-left text-[12px] text-foreground transition-colors hover:border-border hover:bg-header"
      title={details}
      onClick={() => onSelect?.(item.id)}
    >
      <span className="flex w-full items-center gap-1.5">
        <span className="shrink-0 rounded border border-border bg-header px-1.5 py-px text-[10px] font-semibold tabular-nums text-ink">
          {item.rev || '—'}
        </span>
        <span
          className={cn(
            'shrink-0 rounded px-1.5 py-px text-[9.5px] font-semibold',
            relation === 'Latest'
              ? 'bg-link-blue text-accent-blue'
              : 'bg-chip text-secondary-foreground',
          )}
        >
          {relation}
        </span>
        <span className="min-w-0 flex-1 truncate font-semibold text-ink">
          {item.file_no || item.description}
        </span>
        {dateText && (
          <span className="shrink-0 text-[10.5px] tabular-nums text-faint">{dateText}</span>
        )}
      </span>
      <span className="flex w-full items-center gap-1.5 text-[11px] text-muted-foreground">
        {statusText && <span className="shrink-0 text-accent-blue">{statusText}</span>}
        <span className="min-w-0 flex-1 truncate">
          {item.engineer_comments || item.description}
        </span>
        {(item.gdrive_approved || item.gdrive_dis) && (
          <ExternalLink size={12} className="shrink-0 text-faint" aria-hidden="true" />
        )}
      </span>
    </button>
  );
}

function DetailRow({ label, children }: { label: string; children: React.ReactNode }) {
  return (
    <div className="grid grid-cols-[112px_minmax(0,1fr)] gap-2.5 border-t border-row-border py-2 text-[13px]">
      <dt className="text-muted-foreground">{label}</dt>
      <dd className="m-0 text-foreground [word-break:break-word]">{children}</dd>
    </div>
  );
}

export function isPdf(file: RecordItem['local']['files'][number]) {
  return isPdfFileName(file.label) || file.kind.toLowerCase() === 'pdf';
}

function RecordPdf({ id, label }: { id: number; label: string }) {
  const [viewUrl, setViewUrl] = useState('');
  const [fileError, setFileError] = useState('');
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setViewUrl('');
    setFileError('');
    getFile(id)
      .then((file) => {
        if (cancelled) return;
        if (file.ext.toLowerCase() !== 'pdf') {
          setFileError('This file is not a PDF.');
          return;
        }
        setViewUrl(file.view_url);
      })
      .catch((error: unknown) => {
        if (!cancelled) {
          setFileError(error instanceof Error ? error.message : 'Could not load PDF.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [id, attempt]);

  const { url, error, retry } = usePdfObjectUrl(viewUrl, Boolean(viewUrl));
  const retryAll = () => {
    setAttempt((value) => value + 1);
    retry();
  };

  if (url) return <PdfFrame url={url} name={label} showControls={false} className="rounded-none border-0" />;
  return (
    <PdfStatus
      loading={!fileError}
      error={fileError || error}
      onRetry={retryAll}
    />
  );
}
