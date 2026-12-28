import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  categoriesForSource,
  categoryIndexForSource,
  categorySourceLabel,
  fileSourceLabel,
} from '../src/lib/files.ts';

test('source mapping includes every indexed category in their library', () => {
  assert.deepEqual(categoriesForSource('Drawings'), [
    'Drawings',
    'Transmittal of Drawings',
    'Approved',
  ]);
  assert.deepEqual(categoriesForSource('Documents'), [
    'Documents',
    'Transmittal of Documents',
  ]);
  assert.deepEqual(categoriesForSource('Materials'), [
    'Materials',
    'Approval of Materials',
  ]);
  assert.deepEqual(categoriesForSource('Letters'), ['Letters', 'Correspondence']);
});

test('record workbook names resolve to the Dashboard Explore category', () => {
  const categories = [
    { index: 0, display_name: 'Transmittal of Drawings' },
    { index: 1, display_name: 'Transmittal of Documents' },
    { index: 2, display_name: 'Approval of Materials' },
  ];
  assert.equal(categoryIndexForSource(categories, 'Drawings'), 0);
  assert.equal(categoryIndexForSource(categories, 'Documents'), 1);
  assert.equal(categoryIndexForSource(categories, 'Materials'), 2);
  assert.equal(categoryIndexForSource(categories, 'Missing'), -1);
});

test('source mapping deduplicates known and facet categories', () => {
  assert.deepEqual(
    categoriesForSource('Drawings', ['Approved', 'Transmittal of Drawings', 'Other']),
    ['Drawings', 'Transmittal of Drawings', 'Approved'],
  );
  assert.equal(categorySourceLabel('Transmittal of Documents'), 'Documents');
});

test('file labels prefer the indexed category and fall back to its root', () => {
  assert.equal(fileSourceLabel({ category: 'Approved', root: 'Approved Drawings & RFIs' }), 'Drawings');
  assert.equal(fileSourceLabel({ category: '', root: 'Correspondence' }), 'Letters');
  assert.equal(
    fileSourceLabel({ category: '', root: 'Transmittal of Documents LOT-1' }),
    'Documents',
  );
  assert.equal(fileSourceLabel({ category: 'Other', root: 'Other root' }), 'Other');
  assert.equal(fileSourceLabel({ category: 'Other', root: '' }), 'Other');
});
