import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { compareLetterBasketItemsNewestFirst, mergeBasketItems, type BasketItem } from '../src/basket.ts';

const basketItem = (kind: BasketItem['kind'], id: number): BasketItem => ({
  kind,
  id,
  title: `${kind}-${id}`,
  detail: '',
  category: '',
  hasDrive: false,
  hasLocal: false,
  localLabel: '',
});

test('letter basket rows are newest-first with dateless rows last', () => {
  const rows = [
    { id: 1, dateAd: '2025-01-01' },
    { id: 2, dateAd: '' },
    { id: 3, dateAd: '2026-01-01' },
    { id: 4, dateAd: '1969-12-31' },
    { id: 5, dateAd: 'not-a-date' },
  ];

  assert.deepEqual(
    [...rows].sort(compareLetterBasketItemsNewestFirst).map((row) => row.id),
    [3, 1, 4, 2, 5],
  );
});

test('letter basket date ties retain snapshot-id order', () => {
  const rows = [
    { id: 8, dateAd: '2025-01-01' },
    { id: 3, dateAd: '2025-01-01' },
  ];

  assert.deepEqual(
    [...rows].sort(compareLetterBasketItemsNewestFirst).map((row) => row.id),
    [3, 8],
  );
});

test('merging a batch drops duplicates inside it and against the basket', () => {
  const current = [basketItem('record', 1)];
  const merged = mergeBasketItems(current, [
    basketItem('record', 1),
    basketItem('record', 2),
    basketItem('record', 2),
    basketItem('letter', 2),
    basketItem('letter', 2),
  ]);
  assert.deepEqual(
    merged.map((entry) => `${entry.kind}:${entry.id}`),
    ['record:1', 'record:2', 'letter:2'],
  );
});

test('merging nothing new returns the same array', () => {
  const current = [basketItem('file', 7)];
  assert.equal(mergeBasketItems(current, [basketItem('file', 7)]), current);
});
