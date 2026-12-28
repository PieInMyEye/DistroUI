import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  STATUS_COLORS,
  STATUS_PALETTE,
  buildStatusColors,
} from '../src/lib/dashboardColors.ts';

test('known statuses keep their semantic colour, case-insensitively', () => {
  const colors = buildStatusColors(['Pending', 'COMPLETE', 'processing', 'distribute']);
  assert.equal(colors.get('Pending'), STATUS_COLORS.pending);
  assert.equal(colors.get('COMPLETE'), STATUS_COLORS.complete);
  assert.equal(colors.get('processing'), STATUS_COLORS.processing);
  assert.equal(colors.get('distribute'), STATUS_COLORS.distribute);
});

test('a new status does not reuse a known status colour', () => {
  const colors = buildStatusColors(['approved']);
  assert.ok(colors.get('approved'));
  assert.ok(!Object.values(STATUS_COLORS).includes(colors.get('approved')!));
});

test('more unknown statuses than palette slots terminate and stay distinct as long as possible', () => {
  const statuses = Array.from({ length: 20 }, (_, index) => `status-${index}`);
  const colors = buildStatusColors(statuses);
  assert.equal(colors.size, statuses.length);
  for (const color of colors.values()) assert.ok(STATUS_PALETTE.includes(color));
  // The four free slots are all used before a repeat.
  const free = STATUS_PALETTE.length - Object.keys(STATUS_COLORS).length;
  assert.equal(new Set(statuses.slice(0, free).map((status) => colors.get(status))).size, free);
});
