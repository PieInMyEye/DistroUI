import { useState, type ReactNode } from 'react';
import { Columns3, RotateCcw } from 'lucide-react';
import type { PickableColumn } from '../lib/columns';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

/** One table's columns inside the picker (pending view shows two). */
export interface ColumnSection {
  /** Group heading; omit for a single-table picker. */
  label?: string;
  columns: readonly PickableColumn[];
  visible: ReadonlySet<string>;
  onToggle: (key: string) => void;
}

interface ColumnPickerProps {
  sections: ColumnSection[];
  /** Restore every column and clear the saved preference. */
  onShowAll: () => void;
  /** Trigger text; defaults to "Columns". */
  label?: string;
  align?: 'start' | 'center' | 'end';
  /**
   * Fold the trigger down to its icon, for the 32px bar of the table it
   * belongs to. The label and the hidden count stay in the tooltip and the
   * accessible name, so nothing is lost but the width.
   */
  iconOnly?: boolean;
}

/**
 * The choose-what-the-log-shows control: a popover of checkboxes over
 * one table's columns (or several grouped tables), persisted per table
 * by `useColumnVisibility`. The trigger stays one small icon button so
 * toolbars remain quiet; hidden columns surface as a count so a
 * half-empty table is never a mystery.
 */
export default function ColumnPicker({
  sections,
  onShowAll,
  label = 'Columns',
  align = 'end',
  iconOnly = false,
}: ColumnPickerProps) {
  const [open, setOpen] = useState(false);
  const total = sections.reduce((sum, section) => sum + section.columns.length, 0);
  const shown = sections.reduce(
    (sum, section) =>
      sum + section.columns.filter((column) => section.visible.has(column.key)).length,
    0,
  );
  const hidden = total - shown;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <Button
          type="button"
          size={iconOnly ? 'icon' : 'sm'}
          variant={hidden > 0 ? 'secondary' : 'ghost'}
          aria-label={
            iconOnly
              ? `${label}: ${shown} of ${total} shown${hidden > 0 ? ` — ${hidden} hidden` : ''}`
              : `${label}: ${shown} of ${total} shown`
          }
          title={
            hidden > 0
              ? `${hidden} column${hidden === 1 ? '' : 's'} hidden — choose what this table shows`
              : `Choose which columns this table shows`
          }
          className={cn(
            iconOnly && 'size-6 rounded-[8px]',
            iconOnly && hidden > 0 && 'text-accent-blue',
          )}
        >
          <Columns3 size={iconOnly ? 13 : 14} aria-hidden="true" />
          {!iconOnly && label}
          {!iconOnly && hidden > 0 && (
            <span className="rounded-full bg-accent-blue px-1.5 py-px text-[10px] leading-4 font-semibold text-primary-foreground tabular-nums">
              {hidden}
            </span>
          )}
        </Button>
      </PopoverTrigger>
      <PopoverContent align={align} className="w-64 p-0">
        <div className="flex items-center justify-between gap-2 border-b border-border px-3 py-2">
          <span className="text-[11.5px] font-semibold tracking-wide text-muted-foreground uppercase">
            {label}
          </span>
          <button
            type="button"
            className="inline-flex cursor-pointer items-center gap-1 rounded-md border-0 bg-transparent px-1.5 py-0.5 text-[11.5px] text-accent-blue hover:bg-header"
            onClick={onShowAll}
            title="Show every column and forget the saved choice"
          >
            <RotateCcw size={12} aria-hidden="true" /> Reset
          </button>
        </div>
        <div className="max-h-[50dvh] overflow-y-auto p-1.5">
          {sections.map((section, index) => (
            <div key={section.label ?? 'columns'} className={cn(index > 0 && 'mt-2 border-t border-border pt-2')}>
              {section.label && (
                <p className="mx-1.5 mb-1 mt-0 text-[10.5px] font-semibold tracking-wide text-faint uppercase">
                  {section.label}
                </p>
              )}
              <ul className="m-0 list-none space-y-px p-0">
                {section.columns.map((column) => {
                  const checked = section.visible.has(column.key);
                  return (
                    <li key={column.key}>
                      <label
                        className={cn(
                          'flex cursor-pointer items-center gap-2.5 rounded-md px-1.5 py-1.5 text-[13px] text-foreground transition-colors hover:bg-header',
                          !checked && 'text-muted-foreground',
                        )}
                      >
                        <Checkbox
                          checked={checked}
                          onCheckedChange={() => section.onToggle(column.key)}
                          aria-label={`Show ${column.label}`}
                        />
                        <span className="min-w-0 flex-1 truncate">{column.label}</span>
                      </label>
                    </li>
                  );
                })}
              </ul>
            </div>
          ))}
        </div>
        <ColumnPickerFooter shown={shown} total={total} />
      </PopoverContent>
    </Popover>
  );
}

function ColumnPickerFooter({ shown, total }: { shown: number; total: number }): ReactNode {
  return (
    <div className="border-t border-border px-3 py-1.5 text-[11px] text-faint">
      {shown} of {total} shown · saved automatically
    </div>
  );
}
