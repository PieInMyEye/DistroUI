import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  columnsStorageKey,
  hiddenKeysOrNull,
  nextStoredKeys,
  parseStoredKeys,
  resolveVisibleColumns,
  type PickableColumn,
} from '../src/lib/columns.ts';

const COLUMNS: PickableColumn[] = [
  { key: 'sn', label: 'SN' },
  { key: 'file_no', label: 'File No' },
  { key: 'description', label: 'Description' },
  { key: 'drive', label: 'Drive' },
];

const keys = (visible: Set<string>) => COLUMNS.filter((c) => visible.has(c.key)).map((c) => c.key);

test('no stored preference shows every column', () => {
  assert.deepEqual(keys(resolveVisibleColumns(COLUMNS, null)), ['sn', 'file_no', 'description', 'drive']);
});

test('a stored hidden set removes exactly those columns', () => {
  const visible = resolveVisibleColumns(COLUMNS, ['description', 'drive']);
  assert.deepEqual(keys(visible), ['sn', 'file_no']);
});

test('hidden keys for columns that no longer exist are ignored', () => {
  const visible = resolveVisibleColumns(COLUMNS, ['drive', 'retired_column', 'gone']);
  assert.deepEqual(keys(visible), ['sn', 'file_no', 'description']);
});

test('a newly added column is visible despite an old preference', () => {
  const grown: PickableColumn[] = [...COLUMNS, { key: 'new_column', label: 'New' }];
  const visible = resolveVisibleColumns(grown, ['sn', 'file_no', 'description']);
  assert.deepEqual([...visible], ['drive', 'new_column']);
});

test('a choice that hides every column falls back to the first, never an empty table', () => {
  const visible = resolveVisibleColumns(COLUMNS, COLUMNS.map((column) => column.key));
  assert.deepEqual(keys(visible), ['sn']);
});

test('stored keys are deduped and non-strings are rejected', () => {
  assert.deepEqual(parseStoredKeys('["sn","sn","file_no"]'), ['sn', 'file_no']);
  assert.deepEqual(parseStoredKeys('[1,2,null]'), null);
  assert.deepEqual(parseStoredKeys('[]'), null);
});

test('corrupt or absent storage reads as "no preference"', () => {
  assert.equal(parseStoredKeys(null), null);
  assert.equal(parseStoredKeys('not json'), null);
  assert.equal(parseStoredKeys('{"sn":true}'), null);
});

test('toggling a visible column off stores just that column', () => {
  const visible = resolveVisibleColumns(COLUMNS, null);
  assert.deepEqual(nextStoredKeys(COLUMNS, visible, 'description'), ['description']);
});

test('toggling the last hidden column back on resets to "all"', () => {
  const visible = resolveVisibleColumns(COLUMNS, ['description']);
  assert.equal(nextStoredKeys(COLUMNS, visible, 'description'), null);
});

test('the last visible column cannot be hidden', () => {
  const visible = new Set(['file_no']);
  assert.deepEqual(nextStoredKeys(COLUMNS, visible, 'file_no'), ['sn', 'description', 'drive']);
});

test('an all-visible set serializes back to "no preference"', () => {
  assert.equal(hiddenKeysOrNull(COLUMNS, new Set(COLUMNS.map((c) => c.key))), null);
  assert.deepEqual(hiddenKeysOrNull(COLUMNS, new Set(['sn', 'drive'])), ['file_no', 'description']);
});

test('each table owns its own storage slot', () => {
  assert.notEqual(columnsStorageKey('records'), columnsStorageKey('letters'));
  assert.equal(columnsStorageKey('records'), 'ed-hidden-cols-v1:records');
});
