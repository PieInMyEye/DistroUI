import type { RecordItem } from '../types.ts';
import { formatSn } from './format.ts';

/**
 * Pure records-table column logic, kept free of JSX/component imports so the
 * sort semantics pinned in `web/tests/record-table.test.ts` are the same
 * ones `RecordTable` wires into TanStack.
 *
 * Sorting is pinned to `alphanumeric` explicitly: TanStack's default
 * (`'auto'`) picks a comparator by sampling the dataset, and for result
 * sets of 10 rows or fewer it falls back to plain case-sensitive
 * comparison — so "DOC-10" would sort before "DOC-2" and SN 1000 before
 * 998 exactly when the user has filtered down to a handful of rows.
 */
const UNSORTABLE_RECORD_COLUMNS: ReadonlySet<string> = new Set([
  'gdrive_dis',
  'gdrive_approved',
  'local',
]);

export function isSortableRecordColumn(key: string): boolean {
  return !UNSORTABLE_RECORD_COLUMNS.has(key);
}

/** Display string for one record cell, by server-sent column key. */
export function recordCellValue(record: RecordItem, key: string): string {
  switch (key) {
    case 'sn':
      return formatSn(record.sn);
    case 'description':
      return record.description;
    case 'rev':
      return record.rev;
    case 'file_no':
      return record.file_no;
    case 'request_no':
      return record.request_no;
    default:
      return '';
  }
}

/** The sorting-relevant slice of a TanStack column definition. */
export interface SortableRecordColumnDef {
  id: string;
  accessorFn: (record: RecordItem) => string;
  sortingFn: 'alphanumeric';
  enableSorting: boolean;
}

/**
 * The sorting-relevant slice of a TanStack column definition for a
 * server-sent records column. Rendering (header text, cell content,
 * width/alignment meta) is layered on by the component.
 */
export function sortableRecordColumn(key: string): SortableRecordColumnDef {
  return {
    id: key,
    accessorFn: (record) => recordCellValue(record, key),
    sortingFn: 'alphanumeric',
    enableSorting: isSortableRecordColumn(key),
  };
}
