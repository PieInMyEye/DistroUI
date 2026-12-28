import type { ReactNode } from 'react';
import { SlidersHorizontal } from 'lucide-react';
import { Button } from './ui/button';
import { Popover, PopoverContent, PopoverTrigger } from './ui/popover';

/*
 * One row per view. The page title, the counted summary and the working
 * controls (search, filters, actions) share a single 32px line instead of
 * stacking a title block, a subtitle and a toolbar; anything that would
 * need a second row belongs in the Filters popover or in a pane's own bar.
 */
export function WorkspaceToolbar({
  title,
  meta,
  search,
  filters,
  count,
  children,
}: {
  /** Page title, rendered as the view's h1. */
  title?: ReactNode;
  /** Quiet summary next to the title (counts, pending, stale). */
  meta?: ReactNode;
  search?: ReactNode;
  filters?: ReactNode;
  /** Number of active structural filters, shown on the Filters button. */
  count: number;
  children?: ReactNode;
}) {
  return (
    <div className="flex shrink-0 flex-wrap items-center gap-x-2 gap-y-1 px-0.5">
      {title && (
        <h1 className="m-0 shrink-0 truncate text-[17px] leading-tight font-semibold tracking-[-0.017em] text-ink">
          {title}
        </h1>
      )}
      {meta && (
        <div className="min-w-0 shrink truncate text-[12px] text-muted-foreground">{meta}</div>
      )}
      <div className="ml-auto flex min-w-0 flex-[1_1_auto] flex-wrap items-center justify-end gap-1.5 max-[600px]:ml-0 max-[600px]:w-full max-[600px]:justify-start">
        {search}
        {filters !== undefined && (
          <Popover>
            <PopoverTrigger asChild>
              <Button size="sm" variant={count ? 'secondary' : 'ghost'}>
                <SlidersHorizontal />
                Filters{count > 0 && ` (${count})`}
              </Button>
            </PopoverTrigger>
            <PopoverContent
              className="flex max-h-[75dvh] flex-col gap-2 overflow-auto p-3"
              align="start"
            >
              {filters}
            </PopoverContent>
          </Popover>
        )}
        {children}
      </div>
    </div>
  );
}
