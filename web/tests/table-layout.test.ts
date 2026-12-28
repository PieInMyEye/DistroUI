import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  columnPriority,
  columnWeight,
  proportionalWidths,
} from '../src/lib/tableLayout.ts';

test('pixel widths become proportional shares summing to 100%', () => {
  const shares = proportionalWidths([100, 300]).map((s) => Number.parseFloat(s));
  assert.equal(shares.length, 2);
  assert.ok(Math.abs(shares[0] + shares[1] - 100) < 0.05);
  assert.ok(shares[1] > shares[0] * 2.9 && shares[1] < shares[0] * 3.1);
});

test('percent widths keep their relative sizes', () => {
  assert.deepEqual(proportionalWidths(['36%', '9%']), ['80.00%', '20.00%']);
});

test('mixed pixel and percent widths share one scale', () => {
  // A 52px checkbox column beside percent columns at a nominal 1000px
  // table: 52 / (52 + 360 + 300 + 100 + 130 + 110) ≈ 4.97%.
  const shares = proportionalWidths([52, '36%', '30%', '10%', '13%', '11%']);
  const first = Number.parseFloat(shares[0]);
  assert.ok(first > 4.5 && first < 5.5, `basket share was ${first}`);
  const total = shares.reduce((sum, s) => sum + Number.parseFloat(s), 0);
  assert.ok(Math.abs(total - 100) < 0.05);
});

test('hiding a column renormalises the remaining shares', () => {
  const all = proportionalWidths([100, 100, 100]);
  const withoutMiddle = proportionalWidths([100, 100]);
  assert.equal(Number.parseFloat(all[1]).toFixed(0), '33');
  assert.deepEqual(withoutMiddle, ['50.00%', '50.00%']);
});

test('missing widths fall back to equal shares instead of collapsing', () => {
  assert.deepEqual(proportionalWidths([0, 'x', undefined as unknown as number]), [
    '33.33%',
    '33.33%',
    '33.33%',
  ]);
  assert.deepEqual(proportionalWidths([]), []);
});

test('columnWeight rejects nonsense widths', () => {
  assert.equal(columnWeight(-5), 0);
  assert.equal(columnWeight(''), 0);
  assert.equal(columnWeight('12%'), 120);
  assert.equal(columnWeight('240'), 240);
});

test('priority columns are the droppable ones, never identity/actions', () => {
  assert.equal(columnPriority('sn'), 'low');
  assert.equal(columnPriority('date_bs'), 'low');
  assert.equal(columnPriority('lot'), 'mid');
  assert.equal(columnPriority('description'), undefined);
  assert.equal(columnPriority('letter_no'), undefined);
  assert.equal(columnPriority('basket'), undefined);
  assert.equal(columnPriority('drive'), undefined);
});
