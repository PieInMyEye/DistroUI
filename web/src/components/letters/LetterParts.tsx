import type { LetterItem } from '../../types';
import { cn } from '../../lib/utils';
import { formatDuration, splitStatus } from '../../lib/format';

/**
 * Pending badge for one letter: the workflow stage on one line, the age
 * in the shared sentence-case duration format, and any responsible party
 * (`With: …`) as a separate muted line so stage and responsibility never
 * read as one opaque string.
 */
export function LetterPendingBadge({ letter }: { letter: LetterItem }) {
  const badge = letter.pending_badge;
  if (!badge || letter.pending_days < 0) {
    return <StatusText raw={letter.status_raw || letter.status} />;
  }
  const { stage, with: responsible } = splitStatus(letter.status_raw || letter.status);
  return (
    <span className="inline-flex max-w-[240px] flex-col gap-0.5">
      <span
        className="inline-block rounded-full px-2.5 py-0.5 text-[11.5px] font-semibold whitespace-nowrap"
        style={{ color: badge.text_color, background: badge.background }}
        title={`Pending ${formatDuration(letter.pending_days)} since ${letter.date_ad}${letter.is_stale ? ' · stale' : ''}`}
      >
        <span style={{ color: badge.dot_color }}>● </span>
        {stage} ({formatDuration(letter.pending_days)})
      </span>
      {responsible && (
        <span className="px-1 text-[11.5px] whitespace-nowrap text-muted-foreground" title={`Responsible party: ${responsible}`}>
          With: {responsible}
        </span>
      )}
    </span>
  );
}

/** Non-pending status text with the stage / responsible-party split applied. */
export function StatusText({ raw }: { raw: string }) {
  if (!raw) return <span className="text-muted-foreground">—</span>;
  const { stage, with: responsible } = splitStatus(raw);
  if (!responsible) return <span>{stage}</span>;
  return (
    <span className="inline-flex max-w-[240px] flex-col gap-0.5">
      <span>{stage}</span>
      <span className="text-[11.5px] whitespace-nowrap text-muted-foreground" title={`Responsible party: ${responsible}`}>
        With: {responsible}
      </span>
    </span>
  );
}

/**
 * Local-copy action with an explicit destination in the label and
 * tooltip: `Local` opens the copy in the browser, `Folder`/`Files` open
 * the bundle listing in the detail pane. Neutral tone — destinations are
 * not status colours.
 */
export function LocalPill({
  letter,
  onSelect,
  onOpenLocal,
}: {
  letter: LetterItem;
  onSelect: () => void;
  onOpenLocal: (url: string) => void;
}) {
  const local = letter.local;
  if (!local.available) return null;
  const tone = 'border-border bg-header text-secondary-foreground hover:border-current hover:text-ink';
  if (local.view_url) {
    return (
      <button
        type="button"
        className={cn(
          'inline-block max-w-[180px] cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] border px-2.5 py-[3px] align-middle text-xs font-semibold',
          tone,
        )}
        title={`Open the local copy in the browser: ${local.label}`}
        onClick={(event) => {
          event.stopPropagation();
          onOpenLocal(local.view_url);
        }}
      >
        {local.primary_file ? 'Local' : 'Folder'}
      </button>
    );
  }
  if (local.browse_url) {
    return (
      <button
        type="button"
        className={cn(
          'inline-block max-w-[180px] cursor-pointer overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] border px-2.5 py-[3px] align-middle text-xs font-semibold',
          tone,
        )}
        title={`Local bundle folder: ${local.label} — the detail pane lists its files`}
        onClick={(event) => {
          event.stopPropagation();
          onSelect();
        }}
      >
        Files
      </button>
    );
  }
  return (
    <span
      className={cn(
        'inline-block max-w-[180px] overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] border px-2.5 py-[3px] align-middle text-xs font-semibold',
        tone,
      )}
      title={local.label}
    >
      {local.label}
    </span>
  );
}

export function TraceRow({
  letter,
  current,
  relation,
  party,
  onSelect,
}: {
  letter: LetterItem;
  current?: boolean;
  relation?: string;
  party?: string;
  onSelect: (id: number) => void;
}) {
  const text = letter.letter_no || `(${letter.sheet} row ${letter.row_number})`;
  const details = [letter.date_ad, party, letter.subject, letter.sheet]
    .filter(Boolean)
    .join(' · ');
  if (current) {
    return (
      <div
        className="flex w-full items-center gap-2 rounded-lg border border-[var(--pill-blue-border)] bg-link-blue px-2.5 py-2 text-[12px] font-semibold text-ink shadow-[inset_3px_0_0_var(--accent-blue)]"
        title={`${details} — currently selected`}
        aria-current="true"
      >
        <span className="min-w-0 flex-1 truncate">{text}</span>
        {party && <span className="shrink-0 text-[10.5px] font-normal text-accent-blue">{party}</span>}
        <span className="shrink-0 rounded-full bg-card px-1.5 py-px text-[10px] font-semibold text-accent-blue">
          Viewing
        </span>
      </div>
    );
  }
  return (
    <button
      type="button"
      className="flex w-full cursor-pointer flex-col gap-0.5 rounded-lg border border-transparent bg-transparent px-2.5 py-2 text-left text-[12px] text-foreground transition-colors hover:border-border hover:bg-header"
      title={details}
      onClick={() => onSelect(letter.id)}
    >
      <span className="flex w-full items-center gap-1.5">
        {relation && (
          <span className="shrink-0 rounded bg-chip px-1.5 py-px text-[9.5px] font-semibold text-secondary-foreground">
            {relation}
          </span>
        )}
        <span className="min-w-0 flex-1 truncate font-semibold text-ink">{text}</span>
        {letter.date_ad && (
          <span className="shrink-0 text-[10.5px] tabular-nums text-faint">{letter.date_ad}</span>
        )}
      </span>
      <span className="flex w-full items-center gap-1.5 text-[11px] text-muted-foreground">
        {party && <span className="shrink-0 text-accent-blue">{party}</span>}
        <span className="min-w-0 flex-1 truncate">{letter.subject || '(no subject)'}</span>
      </span>
    </button>
  );
}

/** Shared pill tones used across the letters views. */
export const pillToneClasses = {
  open: 'border-border bg-header text-secondary-foreground',
  approved: 'border-[var(--pill-green-border)] bg-link-green text-accent-green',
  amber: 'border-[var(--pill-amber-border)] bg-folder-amber text-accent-amber',
} as const;

export function pillClass(tone: keyof typeof pillToneClasses): string {
  return cn(
    'inline-block max-w-[180px] overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] border px-2.5 py-[3px] align-middle text-xs font-semibold',
    pillToneClasses[tone],
  );
}
