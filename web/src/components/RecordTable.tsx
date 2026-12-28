import { memo, useMemo, useState } from 'react';
import {
  flexRender,
  getCoreRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type RowData,
  type SortingState,
} from '@tanstack/react-table';
import { ArrowDown, ArrowUp, ArrowUpDown, ArrowUpRight, ExternalLink } from 'lucide-react';
import type { ColumnInfo, RecordItem } from '../types';
import { capitalize, formatDisplayDate, formatDuration, formatSn, splitStatus } from '../lib/format';
import { sortableRecordColumn } from '../lib/recordTable';
import { activateRowOnKeyboard } from '../lib/keyboard';
import { columnPriority, proportionalWidths } from '../lib/tableLayout';
import { getFile } from '../api';
import { prefetchPdf } from './PdfViewer';

/** Warm the metadata + PDF caches for a file so opening it is instant. */
export function warmFilePreview(fileId: number): void {
  void getFile(fileId)
    .then((file) => prefetchPdf(file.view_url))
    .catch(() => undefined);
}
import { cn } from '../lib/utils';
import { Checkbox } from './ui/checkbox';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';

export { formatSn };

declare module '@tanstack/react-table' {
  interface ColumnMeta<TData extends RowData, TValue> {
    /** Server-sent pixel floor width (`ColumnInfo.width`). */
    width?: number;
    /** Server-sent cell alignment (`ColumnInfo.align`). */
    align?: string;
  }
}

interface RecordTableProps {
  columns: ColumnInfo[];
  items: RecordItem[];
  selectedId: number | null;
  onSelect: (id: number) => void;
  emptyMessage: string;
  onOpenFile?: (fileId: number, siblings?: number[]) => void;
  /** Open the record's full-screen studio report page. */
  onOpenFocus?: (record: RecordItem) => void;
  /** Basket membership, by snapshot id (checkbox column when supplied). */
  basketIds?: ReadonlySet<number>;
  onToggleBasket?: (record: RecordItem) => void;
  /** Keys of the server columns to show; omitted shows every column. */
  visibleKeys?: ReadonlySet<string>;
  /** Total revisions per record id (shows a compact indicator when > 1). */
  revisionCounts?: ReadonlyMap<number, number>;
}

const PILL_BASE =
  'inline-flex max-w-[180px] items-center gap-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] border px-2.5 py-[3px] align-middle text-xs font-semibold';

/**
 * One Drive pill with an explicit destination: the label names the target
 * (Drive / Approved), the icon marks it as an external link, and the
 * tooltip spells out what a click does. Non-approved destinations are
 * neutral so green keeps meaning "approved" and red keeps meaning "stale".
 */
export function DrivePill({
  href,
  label,
  approved,
}: {
  href: string;
  label: string;
  approved?: boolean;
}) {
  if (!href) return null;
  return (
    <a
      className={cn(
        PILL_BASE,
        approved
          ? 'border-[var(--pill-green-border)] bg-link-green text-accent-green'
          : 'border-border bg-header text-secondary-foreground',
        'hover:border-current hover:text-ink',
      )}
      href={href}
      target="_blank"
      rel="noreferrer"
      title={`${label} — opens Google Drive in a new tab`}
      onClick={(event) => event.stopPropagation()}
    >
      {label}
      <ExternalLink size={12} aria-hidden="true" />
    </a>
  );
}

function LocalPill({
  record,
  onOpenFile,
}: {
  record: RecordItem;
  onOpenFile?: (fileId: number, siblings?: number[]) => void;
}) {
  const local = record.local;
  if (!local.available) return null;
  const firstFile = local.files?.[0];
  const fileCount = local.files?.length ?? 0;
  const title = [
    local.has_approved ? `Approved: ${local.approved_label}` : '',
    local.has_distributed ? `Distributed: ${local.distributed_label}` : '',
    firstFile
      ? 'Open the local copy in the browser'
      : 'Local copy — opens from the desktop app',
  ]
    .filter(Boolean)
    .join('\n');
  // Destinations stay neutral (see the status palette in globals.css);
  // only the approved copy keeps the green "verified" tone.
  const tone = local.source === 'approved'
    ? 'border-[var(--pill-green-border)] bg-link-green text-accent-green'
    : 'border-border bg-header text-secondary-foreground';
  const text = `${local.label}${fileCount > 1 ? ` · ${fileCount} files` : ''}`;
  if (firstFile && onOpenFile) {
    return (
      <button
        type="button"
        className={cn(PILL_BASE, tone, 'cursor-pointer hover:border-current hover:text-ink')}
        title={title}
        onMouseEnter={() => warmFilePreview(firstFile.id)}
        onFocus={() => warmFilePreview(firstFile.id)}
        onClick={(event) => {
          event.stopPropagation();
          onOpenFile(firstFile.id, local.files.map((file) => file.id));
        }}
      >
        {text}
      </button>
    );
  }
  return (
    <span className={cn(PILL_BASE, tone)} title={title}>
      {text}
    </span>
  );
}

/**
 * The records table, driven by server-sent column specs and rendered with
 * TanStack Table. Sortable headers work within the currently loaded result
 * set; row selection and basket actions retain the existing behavior.
 *
 * Memoised: the parent re-renders on every keystroke of its filter box,
 * but the rows only change when the result set or the selection does —
 * so typing skips this whole subtree.
 */
function RecordTable({
  columns,
  items,
  selectedId,
  onSelect,
  emptyMessage,
  onOpenFile,
  onOpenFocus,
  basketIds,
  onToggleBasket,
  visibleKeys,
  revisionCounts,
}: RecordTableProps) {
  const [sorting, setSorting] = useState<SortingState>([]);
  const showBasket = Boolean(onToggleBasket);
  const tableColumns = useMemo<ColumnDef<RecordItem, string>[]>(() => {
    const specs: ColumnDef<RecordItem, string>[] = columns.map((column) => ({
      ...sortableRecordColumn(column.key),
      header: column.header,
      meta: { width: column.width, align: column.align },
      cell: ({ getValue, row }) => {
        const record = row.original;
        if (column.key === 'gdrive_dis') return <DrivePill href={record.gdrive_dis} label="Drive" />;
        if (column.key === 'gdrive_approved') {
          return <DrivePill href={record.gdrive_approved} label="Approved" approved />;
        }
        if (column.key === 'local') return <LocalPill record={record} onOpenFile={onOpenFile} />;
        const value = getValue() ?? '';
        if (column.key === 'rev') {
          const revCount = revisionCounts?.get(record.id) ?? 1;
          return value ? (
            <span className="inline-flex items-center gap-1">
              <span className="inline-flex items-center rounded-md border border-border bg-header px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink">
                {value}
              </span>
              {revCount > 1 && (
                <span
                  className="inline-flex items-center rounded-full border border-[var(--pill-blue-border)] bg-link-blue px-1.5 py-px text-[10px] font-semibold tabular-nums text-accent-blue"
                  title={`${revCount} revisions — select row to see all previous revisions`}
                >
                  {revCount}
                </span>
              )}
            </span>
          ) : (
            <span className="text-muted-foreground">—</span>
          );
        }
        // ISO calendar dates render locale-formatted; the raw string
        // stays in the tooltip so nothing is lost.
        return <span title={value}>{formatDisplayDate(value)}</span>;
      },
    }));
    if (showBasket) {
      specs.unshift({
        id: 'basket',
        header: 'Basket',
        enableSorting: false,
        meta: { width: 74, align: 'center' },
        cell: ({ row }) => {
          const record = row.original;
          const checked = basketIds?.has(record.id) ?? false;
          return (
            <Checkbox
              aria-label={`Add ${record.file_no || record.description} to basket`}
              checked={checked}
              onClick={(event) => event.stopPropagation()}
              onCheckedChange={() => onToggleBasket?.(record)}
              title={checked ? 'Remove from basket' : 'Add to basket'}
            />
          );
        },
      });
    }
    if (onOpenFocus) {
      specs.push({
        id: 'status',
        header: 'Status',
        accessorFn: (record) => splitStatus(record.action_status || record.status || '').stage || record.status || '',
        meta: { width: 108, align: 'left' },
        cell: ({ row }) => {
          const record = row.original;
          const stage = splitStatus(record.action_status || record.status || '').stage || capitalize(record.status || '');
          if (!stage) return <span className="text-muted-foreground">—</span>;
          const lower = stage.toLowerCase();
          const tone = record.is_stale
            ? 'text-accent-red'
            : lower.includes('approve') || lower.includes('complete')
              ? 'text-accent-green'
              : 'text-secondary-foreground';
          return (
            <span className={cn('text-[12px] font-semibold whitespace-nowrap', tone)} title={record.action_status || record.status}>
              {stage}
            </span>
          );
        },
      });
      specs.push({
        id: 'open',
        header: '',
        enableSorting: false,
        meta: { width: 42, align: 'center' },
        cell: ({ row }) => {
          const record = row.original;
          return (
            <button
              type="button"
              aria-label={`Open full page for ${record.file_no || record.description || `record ${record.id}`}`}
              title="Open full page"
              onClick={(event) => {
                event.stopPropagation();
                onOpenFocus(record);
              }}
              className="inline-flex size-7 cursor-pointer items-center justify-center rounded-lg border-0 bg-transparent text-muted-foreground transition-colors hover:bg-card hover:text-primary"
            >
              <ArrowUpRight size={15} aria-hidden="true" />
            </button>
          );
        },
      });
    }
    return specs;
  }, [columns, showBasket, basketIds, onToggleBasket, onOpenFile, onOpenFocus, revisionCounts]);

  // TanStack's own visibility state: hidden columns keep their sort and
  // come back with it when shown again, and header/cells simply omit them.
  const columnVisibility = useMemo(() => {
    if (!visibleKeys) return {};
    const state: Record<string, boolean> = {};
    for (const column of tableColumns) {
      const id = column.id;
      if (id && id !== 'basket' && id !== 'open' && id !== 'status') {
        state[id] = visibleKeys.has(id);
      }
    }
    return state;
  }, [tableColumns, visibleKeys]);

  const table = useReactTable({
    data: items,
    columns: tableColumns,
    // Row identity follows the record, not its position, so sorting and
    // result-set changes reconcile the rows the user is looking at.
    getRowId: (record) => String(record.id),
    state: { sorting, columnVisibility },
    onSortingChange: setSorting,
    // Multi-sort is opt-in per click (Shift) rather than TanStack's
    // implicit default, so the gesture is a documented choice here.
    isMultiSortEvent: (event) => event instanceof MouseEvent && event.shiftKey,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });

  const alignClass = (align?: string) =>
    align === 'center' ? 'text-center' : align === 'right' ? 'text-right' : 'text-left';

  const visibleColumns = table.getVisibleLeafColumns();
  const columnWidths = proportionalWidths(
    visibleColumns.map((column) => column.columnDef.meta?.width ?? 120),
  );

  return (
    <Table
      wrapperClassName="min-h-0 flex-1"
      className="w-full border-collapse text-sm"
    >
      <colgroup>
        {visibleColumns.map((column, index) => (
          <col
            key={column.id}
            style={{ width: columnWidths[index] }}
            data-col-priority={columnPriority(column.id)}
          />
        ))}
      </colgroup>
      <TableHeader>
        {table.getHeaderGroups().map((group) => (
          <TableRow key={group.id} className="hover:bg-transparent">
            {group.headers.map((header) => {
              const { align } = header.column.columnDef.meta ?? {};
              const canSort = header.column.getCanSort();
              const sorted = header.column.getIsSorted();
              return (
                <TableHead
                  key={header.id}
                  className={cn(
                    'sticky top-0 z-1 bg-header text-[11px] font-semibold tracking-[0.02em] text-muted-foreground uppercase',
                    header.column.id === 'basket' ? 'w-9 text-center' : alignClass(align),
                  )}
                  data-col-priority={columnPriority(header.column.id)}
                  aria-sort={
                    canSort ? (sorted === 'asc' ? 'ascending' : sorted === 'desc' ? 'descending' : 'none') : undefined
                  }
                >
                  {header.isPlaceholder ? null : canSort ? (
                    <button
                      type="button"
                      className="inline-flex items-center gap-1.5 rounded-[3px] border-0 bg-transparent p-0 font-[inherit] text-[inherit] hover:text-ink"
                      onClick={header.column.getToggleSortingHandler()}
                      title={`Sort by ${String(header.column.columnDef.header)} (Shift-click: multi-sort)`}
                    >
                      {flexRender(header.column.columnDef.header, header.getContext())}
                      {sorted === 'asc' ? (
                        <ArrowUp className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      ) : sorted === 'desc' ? (
                        <ArrowDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      ) : (
                        <ArrowUpDown className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
                      )}
                    </button>
                  ) : (
                    flexRender(header.column.columnDef.header, header.getContext())
                  )}
                </TableHead>
              );
            })}
          </TableRow>
        ))}
      </TableHeader>
      <TableBody>
        {table.getRowModel().rows.length === 0 ? (
          <TableRow className="hover:bg-transparent">
            <TableCell colSpan={table.getVisibleLeafColumns().length} className="px-4 py-10 text-center text-muted-foreground">
              {emptyMessage}
            </TableCell>
          </TableRow>
        ) : (
          table.getRowModel().rows.map((row) => (
            <TableRow
              key={row.id}
              data-row
              data-state={row.original.id === selectedId ? 'selected' : undefined}
              aria-selected={row.original.id === selectedId}
              aria-label={`Select record ${row.original.file_no || row.original.description || row.id}`}
              tabIndex={0}
              className={cn(
                'cursor-pointer odd:bg-zebra even:bg-card hover:bg-accent',
                'data-[state=selected]:bg-accent data-[state=selected]:shadow-[inset_3px_0_0_var(--accent-blue)]',
                '[content-visibility:auto] [contain-intrinsic-size:auto_42px]',
              )}
              onClick={() => onSelect(row.original.id)}
              onDoubleClick={() => onOpenFocus?.(row.original)}
              onKeyDown={(event) =>
                activateRowOnKeyboard(event, () => onSelect(row.original.id))
              }
            >
              {row.getVisibleCells().map((cell) => {
                const align = cell.column.columnDef.meta?.align;
                return (
                  <TableCell
                    key={cell.id}
                    data-col-priority={columnPriority(cell.column.id)}
                    className={cn(
                      'border-b border-row-border px-2.5 dense:text-[13px]',
                      cell.column.id === 'description' || cell.column.id === 'subject'
                        ? 'break-words whitespace-normal'
                        : 'text-ellipsis whitespace-nowrap',
                      cell.column.id === 'basket' ? 'text-center' : alignClass(align),
                    )}
                  >
                    {flexRender(cell.column.columnDef.cell, cell.getContext())}
                  </TableCell>
                );
              })}
            </TableRow>
          ))
        )}
      </TableBody>
    </Table>
  );
}

/** The pending-days badge, coloured exactly like the email dashboard. */
export function pendingAgeClass(stale: boolean) {
  return cn("inline-block rounded-md border px-2 py-0.5 text-xs font-semibold tabular-nums whitespace-nowrap",
    stale ? "border-accent-red/25 bg-danger-bg text-accent-red" : "border-border bg-header text-secondary-foreground");
}

export function PendingBadge({ record }: { record: RecordItem }) {
  const badge = record.pending_badge;
  if (!badge) return <span className="text-muted-foreground">—</span>;
  return (
    <span
      className={pendingAgeClass(record.is_stale)}
      title={`Pending ${formatDuration(record.pending_days)}${record.is_stale ? ' · stale' : ''}`}
    >
      {formatDuration(record.pending_days)}
    </span>
  );
}

export default memo(RecordTable);
