import { useEffect, useMemo, useState, type ReactNode } from 'react';
import {
  ArrowLeft,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileSpreadsheet,
  FileText,
  History,
  Mail,
  Maximize2,
  Minimize2,
  PanelRightClose,
  PanelRightOpen,
  ZoomIn,
  ZoomOut,
} from 'lucide-react';
import { getFile, getFileRelated, getLetterTrace, getRecord, getRecords } from '../api';
import type { FileItem, LetterItem, LetterTrace, RecordItem } from '../types';
import {
  capitalize,
  formatDateTime,
  formatDisplayDate,
  formatDuration,
  formatSize,
  splitStatus,
} from '../lib/format';
import { connectionLabel, letterParty } from '../lib/letterThreads';
import { isPdfFileName } from '../lib/pdf';
import { buildRecordRevisions, revisionBadgeLabel } from '../lib/recordRevisions';
import { cn } from '../lib/utils';
import { usePersistedBool } from '../lib/persisted';
import { Button } from './ui/button';
import { PdfFrame, PdfStatus, usePdfObjectUrl } from './PdfViewer';
import { PercentagePaneSplitter } from './Splitter';
import {
  CorrespondenceHistoryPanel,
  LetterTextPanel,
} from './FileLetterContext';

/** Unified destination for the full-screen studio report page. */
export type FocusTarget =
  | { kind: 'file'; id: number }
  | { kind: 'record'; id: number }
  | { kind: 'letter'; id: number };

type FieldValue = string | number | boolean | string[] | null | undefined;
type FileTab = 'overview' | 'records' | 'timeline' | 'text';
type RecordTab = 'overview' | 'revisions' | 'details';
type LetterTab = 'overview' | 'thread' | 'details';

const IMAGE_EXTS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg']);

const SPLIT_MIN = 15;
const SPLIT_MAX = 85;
const SPLIT_DEFAULT = 34;

function useFocusSplit() {
  const [previewExpanded, setPreviewExpanded] = useState(false);
  const [previewOpen, setPreviewOpen] = usePersistedBool('ed-focus-preview-open', true);
  const [inspectorShare, setInspectorShare] = useState<number>(() => {
    try {
      const saved = Number(window.localStorage.getItem('ed-focus-split-pct'));
      return Number.isFinite(saved) && saved >= SPLIT_MIN && saved <= SPLIT_MAX
        ? saved
        : SPLIT_DEFAULT;
    } catch {
      return SPLIT_DEFAULT;
    }
  });

  const handleResizeSplit = (next: number) => {
    const clamped = Math.min(SPLIT_MAX, Math.max(SPLIT_MIN, next));
    setInspectorShare(clamped);
    try {
      window.localStorage.setItem('ed-focus-split-pct', String(Math.round(clamped)));
    } catch {
      /* ignore storage failures */
    }
  };

  return {
    previewExpanded,
    setPreviewExpanded,
    previewOpen,
    setPreviewOpen,
    inspectorShare,
    handleResizeSplit,
  };
}

function useEscapeClose(previewExpanded: boolean, setPreviewExpanded: (v: boolean) => void, onBack: () => void) {
  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return;
      if (previewExpanded) setPreviewExpanded(false);
      else onBack();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [previewExpanded, setPreviewExpanded, onBack]);
}

function DetailRows({ fields }: { fields: [string, FieldValue][] }) {
  const visible = fields.filter(
    ([, value]) =>
      value !== '' &&
      value !== null &&
      value !== undefined &&
      value !== false &&
      (!Array.isArray(value) || value.length > 0),
  );
  if (visible.length === 0) return null;
  return (
    <dl className="m-0 divide-y divide-border/70">
      {visible.map(([label, value]) => (
        <div
          key={label}
          className="grid grid-cols-[112px_minmax(0,1fr)] gap-3 py-2 text-[12.5px]"
        >
          <dt className="text-muted-foreground">{label}</dt>
          <dd className="m-0 break-words tabular-nums text-ink">
            {Array.isArray(value) ? value.join(', ') : String(value)}
          </dd>
        </div>
      ))}
    </dl>
  );
}

function RecordEntry({
  record,
  index,
  onOpenRecord,
}: {
  record: RecordItem;
  index: number;
  onOpenRecord?: (record: RecordItem) => void;
}) {
  const rawStatus = record.action_status || record.status;
  const { stage, with: responsible } = splitStatus(rawStatus);
  const driveUrl = record.gdrive_approved || record.gdrive_dis;
  const titleText = record.description || record.file_no || 'Transmittal record';
  return (
    <article className={cn('space-y-2.5', index > 0 && 'border-t border-border pt-5')}>
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          {onOpenRecord ? (
            <button
              type="button"
              onClick={() => onOpenRecord(record)}
              className="m-0 cursor-pointer border-0 bg-transparent p-0 text-left text-[13.5px] leading-snug font-semibold text-primary hover:underline"
            >
              {titleText}
            </button>
          ) : (
            <h4 className="m-0 text-[13.5px] leading-snug font-semibold text-ink">
              {titleText}
            </h4>
          )}
          {record.rev && (
            <span className="shrink-0 font-mono text-[12px] font-semibold tabular-nums text-primary">
              {record.rev}
            </span>
          )}
        </div>
        <p className="m-0 flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted-foreground">
          <span>{record.category}</span>
          {record.file_no && (
            <>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{record.file_no}</span>
            </>
          )}
          {record.lot && (
            <>
              <span aria-hidden="true">·</span>
              <span>{record.lot}</span>
            </>
          )}
          {stage && (
            <>
              <span aria-hidden="true">·</span>
              <span
                className={
                  record.is_stale
                    ? 'font-semibold text-accent-red'
                    : stage.toLowerCase().includes('approve') ||
                        stage.toLowerCase().includes('complete')
                      ? 'font-semibold text-accent-green'
                      : 'text-ink'
                }
              >
                {stage}
              </span>
            </>
          )}
          {responsible && (
            <>
              <span aria-hidden="true">·</span>
              <span>With {responsible}</span>
            </>
          )}
        </p>
      </div>

      <DetailRows
        fields={[
          ['Sheet', record.sheet],
          ['Serial no.', record.sn],
          ['Request no.', record.request_no],
          ['Received', record.receive_date ? formatDisplayDate(record.receive_date) : ''],
          ['Action date', record.action_taken_date ? formatDisplayDate(record.action_taken_date) : ''],
          ['Pending since', record.pending_since],
          ['Pending days', record.pending_days >= 0 ? `${record.pending_days} d` : ''],
          ['Assigned to', record.action_assign_to],
          ['Currently at', record.file_currently_at],
          ['Info given to', record.info_given_to],
          ['Subcategory', record.sub_categories],
          ['Comments', record.engineer_comments],
          ['Filters', record.filters],
        ]}
      />

      {(record.gdrive_dis || record.gdrive_approved) && (
        <div className="flex flex-wrap items-center gap-4 pt-1 text-[12.5px]">
          {record.gdrive_approved && (
            <a
              href={record.gdrive_approved}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-accent-green hover:underline"
            >
              Approved Drive copy <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
          {record.gdrive_dis && record.gdrive_dis !== driveUrl && (
            <a
              href={record.gdrive_dis}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              Distributed copy <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
          {record.gdrive_dis && !record.gdrive_approved && (
            <a
              href={record.gdrive_dis}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 font-semibold text-primary hover:underline"
            >
              Open in Google Drive <ExternalLink size={12} aria-hidden="true" />
            </a>
          )}
        </div>
      )}
    </article>
  );
}

function LetterEntry({
  letter,
  index,
  onOpenLetter,
}: {
  letter: LetterItem;
  index: number;
  onOpenLetter: (id: number) => void;
}) {
  const party = letterParty(letter);
  return (
    <article className={cn('space-y-2.5', index > 0 && 'border-t border-border pt-5')}>
      <div className="space-y-1">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <button
            type="button"
            onClick={() => onOpenLetter(letter.id)}
            className="cursor-pointer border-0 bg-transparent p-0 text-left text-[13.5px] font-semibold text-primary hover:underline"
          >
            {letter.letter_no || `Letter row ${letter.row_number}`}
          </button>
          <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">
            {letter.date_ad ? formatDisplayDate(letter.date_ad) : letter.date_bs || 'No date'}
          </span>
        </div>
        <p className="m-0 text-[13px] leading-snug text-ink">{letter.subject || '(No subject)'}</p>
        <p className="m-0 flex flex-wrap items-center gap-x-1.5 text-[12px] text-muted-foreground">
          <span>{party}</span>
          {letter.direction && (
            <>
              <span aria-hidden="true">·</span>
              <span>{letter.direction}</span>
            </>
          )}
          {letter.lot && (
            <>
              <span aria-hidden="true">·</span>
              <span>{letter.lot}</span>
            </>
          )}
          {letter.sheet && (
            <>
              <span aria-hidden="true">·</span>
              <span>{letter.sheet}</span>
            </>
          )}
        </p>
      </div>

      <DetailRows
        fields={[
          ['Date BS', letter.date_bs],
          ['Sender', letter.sender],
          ['Recipient', letter.recipient],
          ['CC', letter.cc],
          ['In response to', letter.in_response_to],
          ['Status', letter.status_raw || letter.status],
          ['Remarks', letter.remarks],
          ['Tags', letter.tags],
          ['Pending days', letter.pending_days >= 0 ? `${letter.pending_days} d` : ''],
          ['Drive file', letter.drive_file_name],
        ]}
      />

      {letter.drive_link && (
        <a
          href={letter.drive_link}
          target="_blank"
          rel="noreferrer"
          className="inline-flex items-center gap-1 pt-1 text-[12.5px] font-semibold text-primary hover:underline"
        >
          Open letter in Google Drive <ExternalLink size={12} aria-hidden="true" />
        </a>
      )}
    </article>
  );
}

/** Shared single-row studio header for files, records, and letters. */
function StudioHeader({
  onBack,
  title,
  meta,
  actions,
}: {
  onBack: () => void;
  title?: string;
  meta?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="z-10 flex min-h-14 shrink-0 items-center justify-between gap-4 border-b border-border bg-card px-4 py-2 print:hidden md:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          className="inline-flex shrink-0 cursor-pointer items-center gap-1.5 rounded-lg border-0 bg-transparent px-2 py-1.5 text-[13px] font-semibold text-secondary-foreground transition-colors hover:bg-header hover:text-ink whitespace-nowrap"
        >
          <ArrowLeft size={16} aria-hidden="true" />
          Back
        </button>
        <span className="h-5 w-px shrink-0 bg-border" aria-hidden="true" />
        {title !== undefined ? (
          <div className="min-w-0 flex-1">
            <h1
              className="m-0 truncate text-[15px] leading-tight font-semibold tracking-[-0.015em] text-ink"
              title={title}
            >
              {title}
            </h1>
            {meta && (
              <p className="m-0 mt-0.5 flex items-center gap-1.5 truncate text-[12px] text-muted-foreground">
                {meta}
              </p>
            )}
          </div>
        ) : (
          <div className="skeleton h-4 w-56 rounded" />
        )}
      </div>
      {actions && <div className="flex shrink-0 items-center gap-2">{actions}</div>}
    </header>
  );
}

function StudioSkeleton() {
  return (
    <div className="grid min-h-0 flex-1 grid-cols-1 lg:grid-cols-[440px_minmax(0,1fr)]">
      <div className="space-y-5 border-r border-border bg-card p-6">
        <div className="skeleton h-14 w-full rounded-lg" />
        <div className="skeleton h-8 w-full rounded-lg" />
        <div className="space-y-2.5">
          {[0, 1, 2, 3, 4].map((i) => (
            <div key={i} className="skeleton h-5 w-full rounded" />
          ))}
        </div>
      </div>
      <div className="flex items-center justify-center bg-header/40 p-8">
        <div className="skeleton h-[72vh] w-[min(680px,100%)] rounded-xl" />
      </div>
    </div>
  );
}

function StudioError({ title, error, onBack }: { title: string; error: string; onBack: () => void }) {
  return (
    <div role="alert" className="m-auto max-w-md space-y-3 p-8 text-center">
      <p className="m-0 text-[15px] font-semibold text-ink">{title}</p>
      <p className="m-0 text-[13px] text-accent-red">{error}</p>
      <Button type="button" variant="outline" onClick={onBack}>
        Back
      </Button>
    </div>
  );
}

function KpiStrip({ items }: { items: { label: string; value: ReactNode; accent?: boolean }[] }) {
  return (
    <div className="grid shrink-0 grid-cols-4 divide-x divide-border border-b border-border px-1 py-3.5">
      {items.map((item) => (
        <div key={item.label} className="px-3">
          <span className="block text-[11px] text-muted-foreground">{item.label}</span>
          <span
            className={cn(
              'mt-0.5 block truncate text-[13px] font-semibold tabular-nums',
              item.accent ? 'font-mono text-primary' : 'text-ink',
            )}
          >
            {item.value}
          </span>
        </div>
      ))}
    </div>
  );
}

function SegmentedTabs<T extends string>({
  tabs,
  activeTab,
  onChange,
  label,
}: {
  tabs: { id: T; label: string; count?: number }[];
  activeTab: T;
  onChange: (id: T) => void;
  label: string;
}) {
  return (
    <div className="shrink-0 border-b border-border px-4 py-2.5 print:hidden">
      <div
        role="tablist"
        aria-label={label}
        className="flex items-center gap-1 rounded-lg bg-bar p-1"
      >
        {tabs.map((tab) => {
          const active = activeTab === tab.id;
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => onChange(tab.id)}
              className={cn(
                'flex-1 cursor-pointer rounded-md border-0 px-2.5 py-1.5 text-[12px] font-semibold transition-all duration-150 whitespace-nowrap',
                active
                  ? 'bg-card text-ink shadow-[0_1px_2px_rgba(0,0,0,0.08)]'
                  : 'bg-transparent text-muted-foreground hover:text-ink',
              )}
            >
              {tab.label}
              {tab.count !== undefined ? (
                <span className="ml-1 font-normal tabular-nums opacity-70">{tab.count}</span>
              ) : null}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function StudioSplitShell({
  split,
  asideLabel,
  stageBadge,
  stageSubtitle,
  stageExtraControls,
  aside,
  stage,
}: {
  split: ReturnType<typeof useFocusSplit>;
  asideLabel: string;
  stageBadge: string;
  stageSubtitle: string;
  stageExtraControls?: ReactNode;
  aside: ReactNode;
  stage: ReactNode;
}) {
  const {
    previewExpanded,
    setPreviewExpanded,
    previewOpen,
    setPreviewOpen,
    inspectorShare,
    handleResizeSplit,
  } = split;

  return (
    <main
      className={cn(
        'grid min-h-0 flex-1 grid-cols-1 overflow-y-auto lg:grid-rows-1 lg:overflow-hidden',
        !previewOpen
          ? 'lg:grid-cols-[minmax(0,1fr)_36px]'
          : previewExpanded
            ? 'lg:grid-cols-[0px_0px_minmax(0,1fr)]'
            : 'lg:grid-cols-[minmax(220px,var(--focus-split,34%))_10px_minmax(0,1fr)]',
      )}
      style={{ '--focus-split': `${inspectorShare}%` } as React.CSSProperties}
    >
      <aside
        aria-label={asideLabel}
        className={cn(
          'flex min-h-0 min-w-0 flex-col bg-card transition-opacity duration-150 print:overflow-visible lg:order-1 lg:overflow-hidden',
          previewOpen && !previewExpanded && 'lg:border-r lg:border-border',
          previewOpen && previewExpanded && 'lg:pointer-events-none lg:border-r-0 lg:opacity-0',
        )}
      >
        {aside}
      </aside>

      {previewOpen && (
        <PercentagePaneSplitter
          value={inspectorShare}
          defaultValue={SPLIT_DEFAULT}
          min={SPLIT_MIN}
          max={SPLIT_MAX}
          label="Resize details and preview panes"
          onResize={handleResizeSplit}
          className={cn('hidden lg:order-2 lg:flex', previewExpanded && 'lg:hidden')}
        />
      )}

      {!previewOpen ? (
        <div className="hidden flex-col items-center gap-2 border-l border-border bg-card py-2.5 lg:order-3 lg:flex">
          <button
            type="button"
            onClick={() => {
              setPreviewOpen(true);
              setPreviewExpanded(false);
            }}
            aria-label="Show preview"
            title="Show preview"
            className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-muted-foreground transition-colors hover:bg-header hover:text-ink"
          >
            <PanelRightOpen size={16} aria-hidden="true" />
          </button>
          <span className="select-none text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase [writing-mode:vertical-rl]">
            Preview
          </span>
        </div>
      ) : (
        <section
          aria-label="Preview"
          className="relative flex min-h-[60vh] min-w-0 flex-col overflow-hidden bg-header/70 print:hidden lg:order-3 lg:min-h-0"
        >
          <div className="z-[2] flex h-11 shrink-0 items-center justify-between gap-3 border-b border-border/80 bg-card/90 px-4 backdrop-blur-md">
            <div className="flex min-w-0 items-center gap-2 text-[12px] text-muted-foreground">
              <span className="font-mono text-[11px] font-semibold uppercase text-ink">
                {stageBadge}
              </span>
              <span aria-hidden="true">·</span>
              <span className="truncate">{stageSubtitle}</span>
            </div>
            <div className="flex shrink-0 items-center gap-1.5">
              {stageExtraControls}
              <button
                type="button"
                onClick={() => setPreviewExpanded((v) => !v)}
                aria-pressed={previewExpanded}
                title={previewExpanded ? 'Show details (Esc)' : 'Expand preview'}
                className="hidden cursor-pointer items-center gap-1.5 rounded-lg border border-border bg-card px-2.5 py-1 text-[12px] font-semibold text-secondary-foreground transition-colors hover:border-faint hover:text-ink lg:inline-flex"
              >
                {previewExpanded ? (
                  <>
                    <Minimize2 size={13} aria-hidden="true" />
                    Show details
                  </>
                ) : (
                  <>
                    <Maximize2 size={13} aria-hidden="true" />
                    Focus preview
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setPreviewExpanded(false);
                  setPreviewOpen(false);
                }}
                aria-label="Collapse preview"
                title="Collapse preview"
                className="hidden size-7 cursor-pointer items-center justify-center rounded-lg border border-border bg-card text-secondary-foreground transition-colors hover:border-faint hover:text-ink lg:inline-flex"
              >
                <PanelRightClose size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
          <div className="flex min-h-0 flex-1 flex-col overflow-auto p-3 md:p-5">
            {stage}
          </div>
        </section>
      )}
    </main>
  );
}

/**
 * Full-screen studio file/record/letter report & preview page.
 * Works identically whether the user opened an indexed file from "Find Files",
 * a drawing/document/material log row, or a correspondence letter — with zero
 * dead ends even for entries that do not yet have an indexed local copy.
 */
export default function FileFocusPage({
  target,
  onBack,
  onOpenLetter,
  onOpenTarget,
}: {
  target: FocusTarget;
  onBack: () => void;
  onOpenLetter: (id: number) => void;
  onOpenTarget?: (next: FocusTarget) => void;
}) {
  if (target.kind === 'record') {
    return (
      <RecordFocusView
        recordId={target.id}
        onBack={onBack}
        onOpenTarget={onOpenTarget}
      />
    );
  }
  if (target.kind === 'letter') {
    return (
      <LetterFocusView
        letterId={target.id}
        onBack={onBack}
        onOpenLetter={onOpenLetter}
        onOpenTarget={onOpenTarget}
      />
    );
  }
  return (
    <FileFocusView
      fileId={target.id}
      onBack={onBack}
      onOpenLetter={onOpenLetter}
      onOpenTarget={onOpenTarget}
    />
  );
}

function FileFocusView({
  fileId,
  onBack,
  onOpenLetter,
  onOpenTarget,
}: {
  fileId: number;
  onBack: () => void;
  onOpenLetter: (id: number) => void;
  onOpenTarget?: (next: FocusTarget) => void;
}) {
  const split = useFocusSplit();
  useEscapeClose(split.previewExpanded, split.setPreviewExpanded, onBack);

  const [file, setFile] = useState<FileItem | null>(null);
  const [related, setRelated] = useState<{
    records: RecordItem[];
    letters: LetterItem[];
  } | null>(null);
  const [error, setError] = useState('');
  const [relatedError, setRelatedError] = useState('');
  const [activeTab, setActiveTab] = useState<FileTab>('overview');
  const [copiedPath, setCopiedPath] = useState(false);
  const [zoom, setZoom] = useState(1);

  useEffect(() => {
    let cancelled = false;
    setFile(null);
    setRelated(null);
    setError('');
    setRelatedError('');
    setActiveTab('overview');
    split.setPreviewExpanded(false);
    setZoom(1);
    getFile(fileId)
      .then((value) => {
        if (!cancelled) setFile(value);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load this file.');
        }
      });
    getFileRelated(fileId)
      .then((value) => {
        if (!cancelled) setRelated(value);
      })
      .catch(() => {
        if (!cancelled) setRelatedError('Could not load linked log entries.');
      });
    return () => {
      cancelled = true;
    };
  }, [fileId]);

  const ext = file?.ext.toLowerCase() ?? '';
  const isPdf = ext === 'pdf';
  const isImage = IMAGE_EXTS.has(ext);
  const pdf = usePdfObjectUrl(file?.view_url ?? '', isPdf);

  const records = related?.records ?? [];
  const letters = related?.letters ?? [];

  const revisions = useMemo(() => {
    const set = new Set<string>(file?.revisions ?? []);
    for (const r of records) if (r.rev) set.add(r.rev);
    return [...set];
  }, [file, records]);

  const primaryStatus = useMemo(() => {
    const r = records[0];
    if (r) {
      const { stage } = splitStatus(r.action_status || r.status);
      return stage || (r.is_stale ? 'Overdue' : 'Open');
    }
    const l = letters[0];
    if (l) return splitStatus(l.status_raw || l.status).stage || 'Logged';
    return 'Indexed';
  }, [records, letters]);

  const tabs: { id: FileTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'records', label: 'Records', count: related ? records.length + letters.length : undefined },
    ...(letters.length > 0 ? [{ id: 'timeline' as const, label: 'Timeline' }] : []),
    ...(letters.length > 0 ? [{ id: 'text' as const, label: 'Text' }] : []),
  ];

  const handleOpenLetter = (id: number) => {
    const match = letters.find((l) => l.id === id);
    if (onOpenTarget && match) {
      onOpenTarget(
        typeof match.file_id === 'number'
          ? { kind: 'file', id: match.file_id }
          : { kind: 'letter', id: match.id },
      );
      return;
    }
    onOpenLetter(id);
  };

  const handleOpenRecord = onOpenTarget
    ? (record: RecordItem) => {
        const linkedId = record.local.files?.[0]?.id;
        onOpenTarget(
          linkedId ? { kind: 'file', id: linkedId } : { kind: 'record', id: record.id },
        );
      }
    : undefined;

  const copyPath = async () => {
    if (!file) return;
    try {
      await navigator.clipboard.writeText(file.rel_path || file.name);
      setCopiedPath(true);
      window.setTimeout(() => setCopiedPath(false), 1600);
    } catch {
      /* silent fallback when clipboard permission is unavailable */
    }
  };

  return (
    <div className="fixed inset-0 z-[65] flex flex-col overflow-hidden bg-background text-ink">
      <StudioHeader
        onBack={onBack}
        title={file?.name}
        meta={
          file && (
            <>
              <span>{file.category || 'Document'}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatSize(file.size)}</span>
              <span aria-hidden="true">·</span>
              <span className="tabular-nums">{formatDateTime(file.modified)}</span>
              {revisions.length > 0 && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-primary">
                    {revisions[0]}
                    {revisions.length > 1 ? ` +${revisions.length - 1}` : ''}
                  </span>
                </>
              )}
            </>
          )
        }
        actions={
          file && (
            <>
              <Button asChild size="sm" variant="outline" className="hidden whitespace-nowrap md:inline-flex">
                <a href={file.view_url} target="_blank" rel="noreferrer">
                  <ExternalLink size={14} aria-hidden="true" />
                  Open
                </a>
              </Button>
              <Button asChild size="sm" className="whitespace-nowrap">
                <a href={file.download_url}>
                  <Download size={14} aria-hidden="true" />
                  Download
                </a>
              </Button>
            </>
          )
        }
      />

      {error ? (
        <StudioError title="Unable to open file" error={error} onBack={onBack} />
      ) : !file ? (
        <StudioSkeleton />
      ) : (
        <StudioSplitShell
          split={split}
          asideLabel="File report"
          stageBadge={ext || 'FILE'}
          stageSubtitle={file.folder || file.root || 'Archive'}
          stageExtraControls={
            isImage ? (
              <div className="mr-1 flex items-center gap-0.5 rounded-lg bg-bar p-0.5">
                <button
                  type="button"
                  aria-label="Zoom out"
                  onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-secondary-foreground hover:bg-card hover:text-ink"
                >
                  <ZoomOut size={14} aria-hidden="true" />
                </button>
                <span className="min-w-[42px] text-center text-[11.5px] font-semibold tabular-nums text-ink">
                  {Math.round(zoom * 100)}%
                </span>
                <button
                  type="button"
                  aria-label="Zoom in"
                  onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                  className="inline-flex size-7 cursor-pointer items-center justify-center rounded-md border-0 bg-transparent text-secondary-foreground hover:bg-card hover:text-ink"
                >
                  <ZoomIn size={14} aria-hidden="true" />
                </button>
              </div>
            ) : undefined
          }
          aside={
            <>
              <KpiStrip
                items={[
                  { label: 'Status', value: primaryStatus },
                  { label: 'Revision', value: revisions.length > 0 ? revisions[0] : '—', accent: true },
                  { label: 'Records', value: related ? records.length : '…' },
                  { label: 'Letters', value: related ? letters.length : '…' },
                ]}
              />
              <SegmentedTabs
                tabs={tabs}
                activeTab={activeTab}
                onChange={setActiveTab}
                label="File detail sections"
              />
              <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 [scrollbar-gutter:stable]">
                {activeTab === 'overview' && (
                  <>
                    <section id="report-details" className="space-y-2.5">
                      <div className="flex items-center justify-between gap-2">
                        <h2 className="m-0 text-[13.5px] font-semibold text-ink">File details</h2>
                        <button
                          type="button"
                          onClick={() => void copyPath()}
                          className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-1 text-[11.5px] font-semibold text-muted-foreground transition-colors hover:bg-header hover:text-ink"
                        >
                          {copiedPath ? (
                            <Check size={12} className="text-accent-green" aria-hidden="true" />
                          ) : (
                            <Copy size={12} aria-hidden="true" />
                          )}
                          {copiedPath ? 'Copied path' : 'Copy path'}
                        </button>
                      </div>
                      <DetailRows
                        fields={[
                          ['Path', file.rel_path],
                          ['Root', file.root],
                          ['Folder', file.folder || 'Top level'],
                          ['Category', file.category],
                          ['Format', file.ext ? file.ext.toUpperCase() : '—'],
                          ['Size', formatSize(file.size)],
                          ['Modified', formatDateTime(file.modified)],
                          ['Revisions', revisions.length > 0 ? revisions.join(', ') : ''],
                        ]}
                      />
                      {file.drive_url && (
                        <a
                          className="inline-flex items-center gap-1 pt-1 text-[12.5px] font-semibold text-primary hover:underline"
                          href={file.drive_url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Open source in Google Drive <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      )}
                    </section>

                    {relatedError ? (
                      <p role="alert" className="m-0 text-[12.5px] text-accent-red">
                        {relatedError}
                      </p>
                    ) : !related ? (
                      <div className="space-y-2 border-t border-border pt-5">
                        <div className="skeleton h-4 w-40 rounded" />
                        <div className="skeleton h-4 w-full rounded" />
                      </div>
                    ) : records.length > 0 || letters.length > 0 ? (
                      <section className="space-y-4 border-t border-border pt-5">
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="m-0 text-[13.5px] font-semibold text-ink">
                            Latest linked context
                          </h2>
                          <button
                            type="button"
                            onClick={() => setActiveTab('records')}
                            className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-primary hover:underline"
                          >
                            View all ({records.length + letters.length})
                          </button>
                        </div>
                        {records[0] && (
                          <RecordEntry record={records[0]} index={0} onOpenRecord={handleOpenRecord} />
                        )}
                        {!records[0] && letters[0] && (
                          <LetterEntry letter={letters[0]} index={0} onOpenLetter={handleOpenLetter} />
                        )}
                      </section>
                    ) : (
                      <p className="m-0 border-t border-border pt-5 text-[12.5px] text-muted-foreground">
                        No linked transmittal records or letters reference this file yet.
                      </p>
                    )}
                  </>
                )}

                {activeTab === 'records' && (
                  <div className="space-y-6">
                    {relatedError ? (
                      <p role="alert" className="m-0 text-[12.5px] text-accent-red">
                        {relatedError}
                      </p>
                    ) : !related ? (
                      <p className="m-0 text-[12.5px] text-muted-foreground">Loading linked entries…</p>
                    ) : records.length === 0 && letters.length === 0 ? (
                      <p className="m-0 text-[12.5px] text-muted-foreground">
                        No transmittal records or letters reference this file yet.
                      </p>
                    ) : (
                      <>
                        {records.length > 0 && (
                          <section id="report-records" className="space-y-4">
                            <h2 className="m-0 text-[13.5px] font-semibold text-ink">
                              Transmittal records ({records.length})
                            </h2>
                            {records.map((record, index) => (
                              <RecordEntry
                                key={record.id}
                                record={record}
                                index={index}
                                onOpenRecord={handleOpenRecord}
                              />
                            ))}
                          </section>
                        )}
                        {letters.length > 0 && (
                          <section
                            id="report-letters"
                            className={cn(
                              'space-y-4',
                              records.length > 0 && 'border-t border-border pt-5',
                            )}
                          >
                            <h2 className="m-0 text-[13.5px] font-semibold text-ink">
                              Linked letters ({letters.length})
                            </h2>
                            {letters.map((letter, index) => (
                              <LetterEntry
                                key={letter.id}
                                letter={letter}
                                index={index}
                                onOpenLetter={handleOpenLetter}
                              />
                            ))}
                          </section>
                        )}
                      </>
                    )}
                  </div>
                )}

                {activeTab === 'timeline' && related && (
                  <CorrespondenceHistoryPanel letters={letters} onOpenLetter={handleOpenLetter} />
                )}

                {activeTab === 'text' && <LetterTextPanel fileId={fileId} />}
              </div>
            </>
          }
          stage={
            isPdf ? (
              pdf.url ? (
                <PdfFrame
                  url={pdf.url}
                  name={file.name}
                  showControls
                  className="h-full rounded-xl border border-border/80 bg-card shadow-[0_14px_42px_rgba(15,23,42,0.12)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.45)]"
                />
              ) : (
                <div className="m-auto flex flex-col items-center">
                  <PdfStatus loading={pdf.loading} error={pdf.error} onRetry={pdf.retry} />
                </div>
              )
            ) : isImage ? (
              <div className="m-auto flex items-center justify-center p-2">
                <img
                  src={file.view_url}
                  alt={file.name}
                  style={{ transform: `scale(${zoom})`, transformOrigin: 'center center' }}
                  className="max-h-[78vh] max-w-full rounded-xl border border-border/80 bg-card object-contain shadow-[0_14px_42px_rgba(15,23,42,0.12)] transition-transform duration-150 dark:shadow-[0_18px_48px_rgba(0,0,0,0.45)]"
                />
              </div>
            ) : (
              <div className="m-auto w-full max-w-md space-y-5 rounded-xl border border-border bg-card p-8 text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-link-blue text-primary">
                  {['xlsx', 'xlsm', 'xls', 'csv'].includes(ext) ? (
                    <FileSpreadsheet size={24} aria-hidden="true" />
                  ) : (
                    <FileText size={24} aria-hidden="true" />
                  )}
                </div>
                <div className="space-y-1.5">
                  <h2 className="m-0 text-[16px] font-semibold text-ink">{file.name}</h2>
                  <p className="m-0 text-[13px] text-muted-foreground">
                    {ext ? `${ext.toUpperCase()} files` : 'This file format'} open in your native application or browser viewer.
                  </p>
                  <p className="m-0 text-[12px] tabular-nums text-muted-foreground">
                    {formatSize(file.size)} · Modified {formatDateTime(file.modified)}
                    {revisions.length > 0 ? ` · ${revisions.join(', ')}` : ''}
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  <Button asChild size="sm">
                    <a href={file.download_url}>
                      <Download size={14} aria-hidden="true" />
                      Download file
                    </a>
                  </Button>
                  <Button asChild size="sm" variant="outline">
                    <a href={file.view_url} target="_blank" rel="noreferrer">
                      <ExternalLink size={14} aria-hidden="true" />
                      Open in browser
                    </a>
                  </Button>
                </div>
              </div>
            )
          }
        />
      )}
    </div>
  );
}

/** Studio focus page for a drawing/document/material record without a primary indexed file. */
function RecordFocusView({
  recordId,
  onBack,
  onOpenTarget,
}: {
  recordId: number;
  onBack: () => void;
  onOpenTarget?: (next: FocusTarget) => void;
}) {
  const split = useFocusSplit();
  useEscapeClose(split.previewExpanded, split.setPreviewExpanded, onBack);

  const [record, setRecord] = useState<RecordItem | null>(null);
  const [siblings, setSiblings] = useState<RecordItem[]>([]);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<RecordTab>('overview');
  const [copiedRef, setCopiedRef] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setRecord(null);
    setSiblings([]);
    setError('');
    setActiveTab('overview');
    split.setPreviewExpanded(false);
    getRecord(recordId)
      .then((rec) => {
        if (cancelled) return;
        setRecord(rec);
        return getRecords({ cfgIndex: rec.cfg_index, lots: [] }).then((page) => {
          if (!cancelled) setSiblings(page.items);
        });
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load this record.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [recordId]);

  const revisions = useMemo(() => {
    if (!record) return [];
    const pool = siblings.some((s) => s.id === record.id) ? siblings : [record, ...siblings];
    return buildRecordRevisions(pool).get(record.id)?.records ?? [record];
  }, [record, siblings]);

  const firstFile = record?.local.files?.[0] ?? null;
  const isPdf = firstFile ? isPdfFileName(firstFile.label) || firstFile.kind.toLowerCase() === 'pdf' : false;
  const pdf = usePdfObjectUrl(firstFile ? `/api/files/${firstFile.id}/view` : '', isPdf);
  const driveUrl = record?.gdrive_approved || record?.gdrive_dis || '';
  const { stage, with: responsible } = splitStatus(record?.action_status || record?.status || '');

  const tabs: { id: RecordTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'revisions', label: 'Revisions', count: revisions.length },
    { id: 'details', label: 'Details' },
  ];

  const copyRef = async () => {
    if (!record?.file_no) return;
    try {
      await navigator.clipboard.writeText(record.file_no);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1600);
    } catch {
      /* ignore clipboard failures */
    }
  };

  return (
    <div className="fixed inset-0 z-[65] flex flex-col overflow-hidden bg-background text-ink">
      <StudioHeader
        onBack={onBack}
        title={record ? record.file_no || record.description || `Record ${record.id}` : undefined}
        meta={
          record && (
            <>
              <span>{record.category}</span>
              {record.lot && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{record.lot}</span>
                </>
              )}
              {record.rev && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono font-semibold text-primary">{record.rev}</span>
                </>
              )}
              {record.receive_date && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatDisplayDate(record.receive_date)}</span>
                </>
              )}
            </>
          )
        }
        actions={
          record && (
            <>
              {driveUrl && (
                <Button asChild size="sm" variant="outline" className="whitespace-nowrap">
                  <a href={driveUrl} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} aria-hidden="true" />
                    {record.gdrive_approved ? 'Approved Drive' : 'Open Drive'}
                  </a>
                </Button>
              )}
              {firstFile && (
                <Button asChild size="sm" className="whitespace-nowrap">
                  <a href={`/api/files/${firstFile.id}/download`}>
                    <Download size={14} aria-hidden="true" />
                    Download
                  </a>
                </Button>
              )}
            </>
          )
        }
      />

      {error ? (
        <StudioError title="Unable to open record" error={error} onBack={onBack} />
      ) : !record ? (
        <StudioSkeleton />
      ) : (
        <StudioSplitShell
          split={split}
          asideLabel="Record report"
          stageBadge={isPdf ? 'PDF' : 'LOG'}
          stageSubtitle={record.sheet || record.category}
          aside={
            <>
              <KpiStrip
                items={[
                  { label: 'Status', value: stage || capitalize(record.status || 'Open') },
                  { label: 'Revision', value: record.rev || '—', accent: true },
                  { label: 'Revisions', value: revisions.length },
                  { label: 'Files', value: record.local.files?.length ?? 0 },
                ]}
              />
              <SegmentedTabs
                tabs={tabs}
                activeTab={activeTab}
                onChange={setActiveTab}
                label="Record detail sections"
              />
              <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 [scrollbar-gutter:stable]">
                {activeTab === 'overview' && (
                  <>
                    <section className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="m-0 text-[14px] leading-snug font-semibold text-ink">
                          {record.description || record.file_no || 'Transmittal record'}
                        </h2>
                        {record.file_no && (
                          <button
                            type="button"
                            onClick={() => void copyRef()}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-1 text-[11.5px] font-semibold text-muted-foreground transition-colors hover:bg-header hover:text-ink"
                          >
                            {copiedRef ? (
                              <Check size={12} className="text-accent-green" aria-hidden="true" />
                            ) : (
                              <Copy size={12} aria-hidden="true" />
                            )}
                            {copiedRef ? 'Copied' : 'Copy'}
                          </button>
                        )}
                      </div>
                      <DetailRows
                        fields={[
                          ['File No', record.file_no],
                          ['Category', record.category],
                          ['LOT', record.lot],
                          ['Revision', record.rev],
                          ['Status', stage || capitalize(record.status || '')],
                          ['Responsible', responsible],
                          ['Pending', record.status === 'pending' && record.pending_days >= 0 ? formatDuration(record.pending_days) : ''],
                          ['Received', record.receive_date ? formatDisplayDate(record.receive_date) : ''],
                        ]}
                      />
                    </section>

                    {revisions.length > 1 && (
                      <section className="space-y-2.5 border-t border-border pt-5">
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="m-0 inline-flex items-center gap-1.5 text-[13.5px] font-semibold text-ink">
                            <History size={14} aria-hidden="true" className="text-primary" />
                            Revision history
                          </h2>
                          <button
                            type="button"
                            onClick={() => setActiveTab('revisions')}
                            className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-primary hover:underline"
                          >
                            View all ({revisions.length})
                          </button>
                        </div>
                        <div className="flex flex-col gap-1">
                          {revisions.slice(0, 4).map((item, idx) => (
                            <FocusRevisionRow
                              key={item.id}
                              item={item}
                              current={item.id === record.id}
                              relation={revisionBadgeLabel(idx)}
                              onOpen={() => {
                                if (item.id === record.id) return;
                                const fId = item.local.files?.[0]?.id;
                                onOpenTarget?.(fId ? { kind: 'file', id: fId } : { kind: 'record', id: item.id });
                              }}
                            />
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}

                {activeTab === 'revisions' && (
                  <section className="space-y-2">
                    <h2 className="m-0 text-[13.5px] font-semibold text-ink">
                      All revisions ({revisions.length})
                    </h2>
                    <div className="flex flex-col gap-1">
                      {revisions.map((item, idx) => (
                        <FocusRevisionRow
                          key={item.id}
                          item={item}
                          current={item.id === record.id}
                          relation={revisionBadgeLabel(idx)}
                          onOpen={() => {
                            if (item.id === record.id) return;
                            const fId = item.local.files?.[0]?.id;
                            onOpenTarget?.(fId ? { kind: 'file', id: fId } : { kind: 'record', id: item.id });
                          }}
                        />
                      ))}
                    </div>
                  </section>
                )}

                {activeTab === 'details' && (
                  <RecordEntry record={record} index={0} />
                )}
              </div>
            </>
          }
          stage={
            isPdf && firstFile ? (
              pdf.url ? (
                <PdfFrame
                  url={pdf.url}
                  name={firstFile.label}
                  showControls
                  className="h-full rounded-xl border border-border/80 bg-card shadow-[0_14px_42px_rgba(15,23,42,0.12)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.45)]"
                />
              ) : (
                <div className="m-auto flex flex-col items-center">
                  <PdfStatus loading={pdf.loading} error={pdf.error} onRetry={pdf.retry} />
                </div>
              )
            ) : (
              <div className="m-auto w-full max-w-md space-y-5 rounded-xl border border-border bg-card p-8 text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-link-blue text-primary">
                  <FileText size={24} aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="m-0 text-[16px] font-semibold text-ink">
                    {record.file_no || record.description}
                  </h2>
                  <p className="m-0 text-[13px] text-muted-foreground">
                    {record.description}
                  </p>
                  <p className="m-0 text-[12px] text-muted-foreground">
                    No local PDF copy is indexed for this log entry yet.
                  </p>
                </div>
                {(record.gdrive_approved || record.gdrive_dis) && (
                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                    {record.gdrive_approved && (
                      <Button asChild size="sm">
                        <a href={record.gdrive_approved} target="_blank" rel="noreferrer">
                          <ExternalLink size={14} aria-hidden="true" />
                          Open approved Drive copy
                        </a>
                      </Button>
                    )}
                    {record.gdrive_dis && (
                      <Button asChild size="sm" variant="outline">
                        <a href={record.gdrive_dis} target="_blank" rel="noreferrer">
                          <ExternalLink size={14} aria-hidden="true" />
                          Open distributed copy
                        </a>
                      </Button>
                    )}
                  </div>
                )}
              </div>
            )
          }
        />
      )}
    </div>
  );
}

function FocusRevisionRow({
  item,
  current,
  relation,
  onOpen,
}: {
  item: RecordItem;
  current: boolean;
  relation: 'Latest' | 'Previous';
  onOpen: () => void;
}) {
  const dateText = item.receive_date ? formatDisplayDate(item.receive_date) : '';
  const statusText = splitStatus(item.action_status || item.status || '').stage;
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-current={current ? 'true' : undefined}
      className={cn(
        'flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left text-[12px] transition-colors',
        current
          ? 'border-[var(--pill-blue-border)] bg-link-blue text-ink shadow-[inset_3px_0_0_var(--accent-blue)]'
          : 'border-transparent bg-transparent text-foreground hover:border-border hover:bg-header',
      )}
    >
      <span className="flex w-full items-center gap-1.5">
        <span className="shrink-0 rounded border border-border bg-card px-1.5 py-px font-mono text-[10px] font-semibold tabular-nums text-primary">
          {item.rev || '—'}
        </span>
        <span
          className={cn(
            'shrink-0 rounded px-1.5 py-px text-[9.5px] font-semibold',
            current
              ? 'bg-card text-accent-blue'
              : relation === 'Latest'
                ? 'bg-link-blue text-accent-blue'
                : 'bg-chip text-secondary-foreground',
          )}
        >
          {current ? 'Viewing' : relation}
        </span>
        <span className="min-w-0 flex-1 truncate font-semibold text-ink">
          {item.file_no || item.description}
        </span>
        {dateText && <span className="shrink-0 text-[10.5px] tabular-nums text-faint">{dateText}</span>}
      </span>
      {(statusText || item.engineer_comments) && (
        <span className="flex w-full items-center gap-1.5 text-[11px] text-muted-foreground">
          {statusText && <span className="shrink-0 font-semibold text-secondary-foreground">{statusText}</span>}
          {item.engineer_comments && <span className="min-w-0 flex-1 truncate">{item.engineer_comments}</span>}
        </span>
      )}
    </button>
  );
}

/** Studio focus page for a correspondence letter without an indexed file_id. */
function LetterFocusView({
  letterId,
  onBack,
  onOpenLetter,
  onOpenTarget,
}: {
  letterId: number;
  onBack: () => void;
  onOpenLetter: (id: number) => void;
  onOpenTarget?: (next: FocusTarget) => void;
}) {
  const split = useFocusSplit();
  useEscapeClose(split.previewExpanded, split.setPreviewExpanded, onBack);

  const [trace, setTrace] = useState<LetterTrace | null>(null);
  const [error, setError] = useState('');
  const [activeTab, setActiveTab] = useState<LetterTab>('overview');
  const [copiedRef, setCopiedRef] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setTrace(null);
    setError('');
    setActiveTab('overview');
    split.setPreviewExpanded(false);
    getLetterTrace(letterId)
      .then((value) => {
        if (!cancelled) setTrace(value);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          setError(loadError instanceof Error ? loadError.message : 'Could not load this letter.');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [letterId]);

  const letter = trace?.letter ?? null;
  const primaryName = letter?.local.primary_file || letter?.local.label || '';
  const hasPdf = Boolean(letter?.local.view_url && isPdfFileName(primaryName));
  const pdf = usePdfObjectUrl(letter?.local.view_url ?? '', hasPdf);

  const statusInfo = splitStatus(letter?.status_raw || letter?.status || '');
  const party = letter ? letterParty(letter) : '';
  const threadItems = trace?.history ?? [];

  const tabs: { id: LetterTab; label: string; count?: number }[] = [
    { id: 'overview', label: 'Overview' },
    { id: 'thread', label: 'Thread', count: threadItems.length },
    { id: 'details', label: 'Details' },
  ];

  const copyRef = async () => {
    if (!letter?.letter_no) return;
    try {
      await navigator.clipboard.writeText(letter.letter_no);
      setCopiedRef(true);
      window.setTimeout(() => setCopiedRef(false), 1600);
    } catch {
      /* ignore clipboard failures */
    }
  };

  const openThreadMember = (member: LetterItem) => {
    if (member.id === letterId) return;
    if (onOpenTarget) {
      onOpenTarget(
        typeof member.file_id === 'number'
          ? { kind: 'file', id: member.file_id }
          : { kind: 'letter', id: member.id },
      );
      return;
    }
    onOpenLetter(member.id);
  };

  return (
    <div className="fixed inset-0 z-[65] flex flex-col overflow-hidden bg-background text-ink">
      <StudioHeader
        onBack={onBack}
        title={letter ? letter.letter_no || `Letter row ${letter.row_number}` : undefined}
        meta={
          letter && (
            <>
              <span>{party}</span>
              {letter.direction && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{letter.direction}</span>
                </>
              )}
              {letter.date_ad && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="tabular-nums">{formatDisplayDate(letter.date_ad)}</span>
                </>
              )}
              {letter.lot && (
                <>
                  <span aria-hidden="true">·</span>
                  <span>{letter.lot}</span>
                </>
              )}
            </>
          )
        }
        actions={
          letter && (
            <>
              {letter.drive_link && (
                <Button asChild size="sm" variant="outline" className="whitespace-nowrap">
                  <a href={letter.drive_link} target="_blank" rel="noreferrer">
                    <ExternalLink size={14} aria-hidden="true" />
                    Open Drive
                  </a>
                </Button>
              )}
              {letter.local.download_url && (
                <Button asChild size="sm" className="whitespace-nowrap">
                  <a href={letter.local.download_url}>
                    <Download size={14} aria-hidden="true" />
                    Download
                  </a>
                </Button>
              )}
            </>
          )
        }
      />

      {error ? (
        <StudioError title="Unable to open letter" error={error} onBack={onBack} />
      ) : !letter ? (
        <StudioSkeleton />
      ) : (
        <StudioSplitShell
          split={split}
          asideLabel="Letter report"
          stageBadge={hasPdf ? 'PDF' : 'LETTER'}
          stageSubtitle={letter.sheet || party}
          aside={
            <>
              <KpiStrip
                items={[
                  {
                    label: 'Status',
                    value: letter.pending && letter.pending_days >= 0
                      ? `Pending · ${formatDuration(letter.pending_days)}`
                      : statusInfo.stage || 'Logged',
                  },
                  { label: 'Direction', value: letter.direction || '—' },
                  { label: 'Thread', value: threadItems.length },
                  { label: 'Date', value: letter.date_ad ? formatDisplayDate(letter.date_ad) : '—' },
                ]}
              />
              <SegmentedTabs
                tabs={tabs}
                activeTab={activeTab}
                onChange={setActiveTab}
                label="Letter detail sections"
              />
              <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 [scrollbar-gutter:stable]">
                {activeTab === 'overview' && (
                  <>
                    <section className="space-y-2.5">
                      <div className="flex items-start justify-between gap-2">
                        <h2 className="m-0 text-[14px] leading-snug font-semibold text-ink">
                          {letter.subject || '(No subject)'}
                        </h2>
                        {letter.letter_no && (
                          <button
                            type="button"
                            onClick={() => void copyRef()}
                            className="inline-flex shrink-0 cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-1 text-[11.5px] font-semibold text-muted-foreground transition-colors hover:bg-header hover:text-ink"
                          >
                            {copiedRef ? (
                              <Check size={12} className="text-accent-green" aria-hidden="true" />
                            ) : (
                              <Copy size={12} aria-hidden="true" />
                            )}
                            {copiedRef ? 'Copied' : 'Copy'}
                          </button>
                        )}
                      </div>
                      <DetailRows
                        fields={[
                          ['Letter No', letter.letter_no],
                          ['Party', party],
                          ['Sender', letter.sender],
                          ['Recipient', letter.recipient],
                          ['Date AD', letter.date_ad ? formatDisplayDate(letter.date_ad) : ''],
                          ['Date BS', letter.date_bs],
                          ['Status', statusInfo.stage],
                          ['With', statusInfo.with],
                          ['In response to', letter.in_response_to],
                        ]}
                      />
                    </section>

                    {threadItems.length > 1 && (
                      <section className="space-y-2.5 border-t border-border pt-5">
                        <div className="flex items-baseline justify-between gap-2">
                          <h2 className="m-0 text-[13.5px] font-semibold text-ink">
                            Correspondence thread ({threadItems.length})
                          </h2>
                          <button
                            type="button"
                            onClick={() => setActiveTab('thread')}
                            className="cursor-pointer border-0 bg-transparent p-0 text-[12px] font-semibold text-primary hover:underline"
                          >
                            View all
                          </button>
                        </div>
                        <div className="flex flex-col gap-1">
                          {threadItems.slice(0, 4).map((member) => (
                            <button
                              key={member.id}
                              type="button"
                              onClick={() => openThreadMember(member)}
                              aria-current={member.id === letter.id ? 'true' : undefined}
                              className={cn(
                                'flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border px-2.5 py-2 text-left text-[12px] transition-colors',
                                member.id === letter.id
                                  ? 'border-[var(--pill-blue-border)] bg-link-blue text-ink shadow-[inset_3px_0_0_var(--accent-blue)]'
                                  : 'border-transparent bg-transparent text-foreground hover:border-border hover:bg-header',
                              )}
                            >
                              <span className="flex items-center gap-1.5">
                                {member.id !== letter.id && (
                                  <span className="shrink-0 rounded bg-chip px-1.5 py-px text-[9.5px] font-semibold text-secondary-foreground">
                                    {connectionLabel(letter, member)}
                                  </span>
                                )}
                                <span className="min-w-0 flex-1 truncate font-semibold text-ink">
                                  {member.letter_no || `Row ${member.row_number}`}
                                </span>
                                {member.date_ad && (
                                  <span className="shrink-0 text-[10.5px] tabular-nums text-faint">
                                    {formatDisplayDate(member.date_ad)}
                                  </span>
                                )}
                              </span>
                              <span className="truncate text-[11px] text-muted-foreground">
                                {member.subject || '(no subject)'}
                              </span>
                            </button>
                          ))}
                        </div>
                      </section>
                    )}
                  </>
                )}

                {activeTab === 'thread' && (
                  <CorrespondenceHistoryPanel
                    letters={threadItems}
                    onOpenLetter={(id) => {
                      const found = threadItems.find((m) => m.id === id);
                      if (found) openThreadMember(found);
                      else onOpenLetter(id);
                    }}
                  />
                )}

                {activeTab === 'details' && (
                  <DetailRows
                    fields={[
                      ['Letter No', letter.letter_no],
                      ['Subject', letter.subject],
                      ['Sheet', letter.sheet],
                      ['Row', letter.row_number],
                      ['LOT', letter.lot],
                      ['Direction', letter.direction],
                      ['Date AD', letter.date_ad ? formatDisplayDate(letter.date_ad) : ''],
                      ['Date BS', letter.date_bs],
                      ['Sender', letter.sender],
                      ['Recipient', letter.recipient],
                      ['CC', letter.cc],
                      ['In response to', letter.in_response_to],
                      ['Status', letter.status_raw || letter.status],
                      ['Remarks', letter.remarks],
                      ['Tags', letter.tags],
                      ['Drive file', letter.drive_file_name],
                      ['Local copy', letter.local.label],
                    ]}
                  />
                )}
              </div>
            </>
          }
          stage={
            hasPdf ? (
              pdf.url ? (
                <PdfFrame
                  url={pdf.url}
                  name={primaryName}
                  showControls
                  className="h-full rounded-xl border border-border/80 bg-card shadow-[0_14px_42px_rgba(15,23,42,0.12)] dark:shadow-[0_18px_48px_rgba(0,0,0,0.45)]"
                />
              ) : (
                <div className="m-auto flex flex-col items-center">
                  <PdfStatus loading={pdf.loading} error={pdf.error} onRetry={pdf.retry} />
                </div>
              )
            ) : (
              <div className="m-auto w-full max-w-md space-y-5 rounded-xl border border-border bg-card p-8 text-center">
                <div className="mx-auto flex size-12 items-center justify-center rounded-xl bg-link-blue text-primary">
                  <Mail size={24} aria-hidden="true" />
                </div>
                <div className="space-y-1.5">
                  <h2 className="m-0 text-[16px] font-semibold text-ink">
                    {letter.letter_no || `Letter row ${letter.row_number}`}
                  </h2>
                  <p className="m-0 text-[13px] text-muted-foreground">
                    {letter.subject || '(No subject)'}
                  </p>
                  <p className="m-0 text-[12px] text-muted-foreground">
                    No local PDF copy is indexed for this letter yet.
                  </p>
                </div>
                <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
                  {letter.drive_link && (
                    <Button asChild size="sm">
                      <a href={letter.drive_link} target="_blank" rel="noreferrer">
                        <ExternalLink size={14} aria-hidden="true" />
                        Open in Google Drive
                      </a>
                    </Button>
                  )}
                  {letter.local.download_url && (
                    <Button asChild size="sm" variant="outline">
                      <a href={letter.local.download_url}>
                        <Download size={14} aria-hidden="true" />
                        Download copy
                      </a>
                    </Button>
                  )}
                </div>
              </div>
            )
          }
        />
      )}
    </div>
  );
}
