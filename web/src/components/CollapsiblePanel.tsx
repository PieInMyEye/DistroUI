import { useState, type ReactNode } from 'react';
import { ChevronDown } from 'lucide-react';
import { cn } from '../lib/utils';
import { usePersistedBool } from '../lib/persisted';

interface CollapsiblePanelProps {
  title: ReactNode;
  /** Small grey text next to the title (counts, context). */
  subtitle?: ReactNode;
  icon?: ReactNode;
  /** Extra header actions (rendered beside the toggle, never inside it). */
  action?: ReactNode;
  /** Persist the open state under this localStorage key. */
  storageKey?: string;
  defaultOpen?: boolean;
  /** `card` draws the bordered surface; `plain` groups inside a pane. */
  variant?: 'card' | 'plain';
  className?: string;
  bodyClassName?: string;
  id?: string;
  children: ReactNode;
}

type PanelState = [boolean, (open: boolean) => void];

/**
 * The one collapsible section used across the workspace — detail-pane
 * field groups, basket groups, and every section of the single-page
 * file report. One header-toggle gesture, one persisted state, one
 * smooth height animation (the grid-rows trick, so there is no measured
 * height to animate from). Print styles in globals.css force every
 * panel open, so a printed report is always complete.
 *
 * Panels without a storageKey keep ephemeral state (per-component
 * mounts, like each report entry) instead of sharing one key.
 */
export default function CollapsiblePanel(props: CollapsiblePanelProps) {
  return props.storageKey ? (
    <PersistedPanel {...props} storageKey={props.storageKey} />
  ) : (
    <PlainPanel {...props} />
  );
}

function PersistedPanel(props: CollapsiblePanelProps & { storageKey: string }) {
  const state = usePersistedBool(props.storageKey, props.defaultOpen ?? true);
  return <PanelBody {...props} state={state} />;
}

function PlainPanel(props: CollapsiblePanelProps) {
  const state = useState(props.defaultOpen ?? true);
  return <PanelBody {...props} state={state} />;
}

function PanelBody({
  title,
  subtitle,
  icon,
  action,
  variant = 'card',
  className,
  bodyClassName,
  id,
  children,
  state,
}: CollapsiblePanelProps & { state: PanelState }) {
  const [open, setOpen] = state;
  const plain = variant === 'plain';
  return (
    <section
      id={id}
      className={cn(
        plain
          ? 'border-t border-row-border first:border-t-0'
          : 'scroll-mt-16 rounded-xl border border-border bg-card',
        className,
      )}
    >
      <div className={cn('flex items-center gap-1', plain ? 'px-0 py-1' : 'px-3 pt-3')}>
        <button
          type="button"
          aria-expanded={open}
          onClick={() => setOpen(!open)}
          className={cn(
            'flex min-w-0 flex-1 cursor-pointer items-center gap-2 border-0 bg-transparent text-left',
            plain ? 'py-1' : 'py-0.5 pb-2',
          )}
        >
          <ChevronDown
            size={15}
            aria-hidden="true"
            className={cn(
              'shrink-0 text-faint transition-transform duration-200',
              !open && '-rotate-90',
            )}
          />
          {icon}
          <span className="truncate text-sm font-semibold text-ink">{title}</span>
          {subtitle && (
            <span className="truncate text-xs font-normal text-muted-foreground">
              {subtitle}
            </span>
          )}
        </button>
        {action}
      </div>
      <div
        className={cn(
          'collapsible-body grid transition-[grid-template-rows] duration-200 ease-out',
          open ? 'grid-rows-[1fr]' : 'grid-rows-[0fr]',
        )}
      >
        <div className="min-h-0 overflow-hidden">
          <div className={cn(plain ? 'pb-2' : 'px-3 pb-3', bodyClassName)}>{children}</div>
        </div>
      </div>
    </section>
  );
}
