import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { createTable, getCoreRowModel, getSortedRowModel } from '@tanstack/react-table';
import {
  isSortableRecordColumn,
  recordCellValue,
  sortableRecordColumn,
} from '../src/lib/recordTable.ts';
import type { RecordItem } from '../src/types.ts';

const record = (patch: Partial<RecordItem>): RecordItem => ({
  id: 0,
  sn: '',
  description: '',
  rev: '',
  file_no: '',
  request_no: '',
  receive_date: '',
  engineer_comments: '',
  action_status: '',
  gdrive_dis: '',
  gdrive_approved: '',
  categories: '',
  sub_categories: '',
  action_assign_to: '',
  info_given_to: '',
  file_currently_at: '',
  action_taken_date: '',
  pending_since: '',
  filters: '',
  category: '',
  sheet: '',
  cfg_index: 0,
  lot: '',
  status: '',
  pending_days: 0,
  is_stale: false,
  pending_badge: null,
  local: {
    available: false,
    kind: '',
    source: '',
    label: '',
    has_approved: false,
    has_distributed: false,
    approved_label: '',
    distributed_label: '',
    files: [],
  },
  ...patch,
});

/** Sort `rows` by one server column through the exact defs RecordTable uses. */
function sortedValues(rows: RecordItem[], key: string, desc = false): string[] {
  const column = { ...sortableRecordColumn(key), header: key };
  const table = createTable({
    data: rows,
    columns: [column],
    state: { sorting: [{ id: key, desc }] },
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
  });
  return table.getRowModel().rows.map((row) => recordCellValue(row.original, key));
}

test('SN sorts numerically across the 1000 boundary, not lexically', () => {
  const rows = ['7', '999', '1000', '42', '10000', '998'].map((sn) => record({ sn }));
  assert.deepEqual(sortedValues(rows, 'sn'), ['007', '042', '998', '999', '1000', '10000']);
  assert.deepEqual(sortedValues(rows, 'sn', true), ['10000', '1000', '999', '998', '042', '007']);
});

test('file numbers sort naturally and case-insensitively', () => {
  const rows = ['DOC-10', 'DOC-2', 'doc-1', 'DOC-1'].map((file_no) => record({ file_no }));
  const sorted = sortedValues(rows, 'file_no').map((value) => value.toLowerCase());
  assert.deepEqual(sorted, ['doc-1', 'doc-1', 'doc-2', 'doc-10']);
});

test('revisions sort by number (Rev.2 before Rev.10)', () => {
  const rows = ['Rev.10', 'Rev.2', 'Rev.1'].map((rev) => record({ rev }));
  assert.deepEqual(sortedValues(rows, 'rev'), ['Rev.1', 'Rev.2', 'Rev.10']);
});

test('descriptions order case-insensitively', () => {
  const rows = ['banana', 'Apple', 'cherry'].map((description) => record({ description }));
  assert.deepEqual(sortedValues(rows, 'description'), ['Apple', 'banana', 'cherry']);
});

test('link and local columns are not sortable; text columns are', () => {
  for (const key of ['gdrive_dis', 'gdrive_approved', 'local']) {
    assert.equal(isSortableRecordColumn(key), false, key);
    assert.equal(sortableRecordColumn(key).enableSorting, false, key);
  }
  for (const key of ['sn', 'description', 'rev', 'file_no', 'request_no']) {
    assert.equal(isSortableRecordColumn(key), true, key);
  }
});

test('cell values follow the display contract', () => {
  const item = record({ sn: '7', description: 'Pump drawing' });
  assert.equal(recordCellValue(item, 'sn'), '007');
  assert.equal(recordCellValue(item, 'description'), 'Pump drawing');
  assert.equal(recordCellValue(item, 'gdrive_dis'), '');
  assert.equal(recordCellValue(item, 'unknown_key'), '');
});
