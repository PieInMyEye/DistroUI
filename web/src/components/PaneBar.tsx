import type { ReactNode } from 'react';
import { PanelLeftClose, PanelLeftOpen, PanelRightClose, PanelRightOpen } from 'lucide-react';
import { cn } from '../lib/utils';

/*
 * Pane chrome for the split views (letters, records, files, search).
 *
 * Every pane owns its own title bar and its OWN collapse button:
 * - Left pane (table / timeline / results / location tree): `PanelLeftClose`
 *   collapses into a left `PaneRail` with `PanelLeftOpen`.
 * - Right pane (preview / reader): `PanelRightClose` collapses into a right
 *   `PaneRail` with `PanelRightOpen`.
 */

const LABEL_CLASS =
  'shrink-0 text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase';

export const PANE_ICON_BUTTON_CLASS =
  'inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-[8px] border-0 bg-transparent text-faint transition-colors hover:bg-muted hover:text-ink disabled:cursor-not-allowed disabled:opacity-40';

export function PaneBar({
  label,
  meta,
  children,
  onCollapse,
  side = 'right',
  collapseTitle,
  collapseDisabled = false,
  className,
}: {
  /** Pane name, e.g. "Timeline", "Drawings", or "Preview". */
  label: string;
  /** Quiet secondary text: counts, active filters, selected item. */
  meta?: ReactNode;
  /** Extra controls, right-aligned before the collapse button. */
  children?: ReactNode;
  /** Omit to render a bar without a collapse control. */
  onCollapse?: () => void;
  /** Direction the pane collapses: 'right' = left pane collapses left, 'left' = right pane collapses right. */
  side?: 'left' | 'right';
  collapseTitle?: string;
  collapseDisabled?: boolean;
  className?: string;
}) {
  const Icon = side === 'right' ? PanelLeftClose : PanelRightClose;
  return (
    <div
      className={cn(
        'flex min-h-9 shrink-0 flex-wrap items-center gap-2 border-b border-border bg-card px-2 py-1',
        className,
      )}
    >
      <span className={LABEL_CLASS}>{label}</span>
      {meta ? (
        <span className="min-w-0 flex-1 truncate text-[11.5px] text-muted-foreground">{meta}</span>
      ) : (
        <span className="flex-1" />
      )}
      {children}
      {onCollapse && (
        <button
          type="button"
          onClick={onCollapse}
          disabled={collapseDisabled}
          title={collapseTitle ?? `Hide ${label.toLowerCase()}`}
          aria-label={collapseTitle ?? `Hide ${label.toLowerCase()}`}
          className={PANE_ICON_BUTTON_CLASS}
        >
          <Icon size={14} aria-hidden="true" />
        </button>
      )}
    </div>
  );
}

/** The 36px strip a hidden pane collapses to, sitting on the edge where it belongs. */
export function PaneRail({
  label,
  onExpand,
  side = 'right',
  title,
  className,
}: {
  label: string;
  onExpand: () => void;
  side?: 'left' | 'right';
  title?: string;
  className?: string;
}) {
  const Icon = side === 'right' ? PanelLeftOpen : PanelRightOpen;
  return (
    <div
      className={cn(
        'flex w-9 shrink-0 flex-col items-center gap-1.5 rounded-[18px] border border-border bg-card py-1.5',
        'max-[960px]:h-9 max-[960px]:w-full max-[960px]:flex-row max-[960px]:justify-center max-[960px]:gap-2 max-[960px]:py-0',
        className,
      )}
    >
      <button
        type="button"
        onClick={onExpand}
        aria-expanded="false"
        title={title ?? `Show ${label.toLowerCase()}`}
        aria-label={title ?? `Show ${label.toLowerCase()}`}
        className={PANE_ICON_BUTTON_CLASS}
      >
        <Icon size={15} aria-hidden="true" />
      </button>
      <span className="mt-0.5 text-[10.5px] font-semibold tracking-[0.08em] text-faint uppercase select-none [writing-mode:vertical-rl] max-[960px]:mt-0 max-[960px]:[writing-mode:horizontal-tb]">
        {label}
      </span>
    </div>
  );
}
