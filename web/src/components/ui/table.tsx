import * as React from 'react';
import { cn } from '@/lib/utils';

function Table({
  className,
  wrapperClassName,
  ...props
}: React.ComponentProps<'table'> & { wrapperClassName?: string }) {
  return (
    /* `data-table-wrap` is the container the @container rules in
       globals.css key off: column shares come from a <colgroup> under
       table-fixed, so the whole table scales with the pane, the window
       and the browser zoom instead of overflowing at pixel floors. */
    <div
      className={cn('data-table-wrap relative w-full overflow-auto', wrapperClassName)}
    >
      <table
        className={cn('w-full caption-bottom text-[13px] table-fixed', className)}
        {...props}
      />
    </div>
  );
}

function TableHeader({ className, ...props }: React.ComponentProps<'thead'>) {
  return (
    <thead
      className={cn('[&_tr]:border-b [&_tr]:border-border [&_tr]:bg-header', className)}
      {...props}
    />
  );
}

function TableBody({ className, ...props }: React.ComponentProps<'tbody'>) {
  return <tbody className={cn('[&_tr:last-child]:border-0', className)} {...props} />;
}

function TableFooter({ className, ...props }: React.ComponentProps<'tfoot'>) {
  return (
    <tfoot
      className={cn('border-t bg-header font-normal [&>tr]:last:border-b-0', className)}
      {...props}
    />
  );
}

function TableRow({ className, ...props }: React.ComponentProps<'tr'>) {
  return (
    <tr
      className={cn(
        'border-b border-row-border transition-colors hover:bg-[rgba(0,0,0,0.028)] data-[state=selected]:bg-accent',
        className,
      )}
      {...props}
    />
  );
}

function TableHead({ className, ...props }: React.ComponentProps<'th'>) {
  return (
    <th
      className={cn(
        'h-9 overflow-hidden px-3 text-left align-middle text-[11px] font-semibold tracking-[0.02em] text-ellipsis text-muted-foreground uppercase whitespace-nowrap',
        className,
      )}
      {...props}
    />
  );
}

function TableCell({ className, ...props }: React.ComponentProps<'td'>) {
  return (
    <td
      className={cn(
        'overflow-hidden px-3 py-[var(--row-py,0.5625rem)] align-middle whitespace-nowrap',
        className,
      )}
      {...props}
    />
  );
}

function TableCaption({ className, ...props }: React.ComponentProps<'caption'>) {
  return <caption className={cn('mt-2 text-sm text-muted-foreground', className)} {...props} />;
}

export { Table, TableHeader, TableBody, TableFooter, TableHead, TableRow, TableCell, TableCaption };
