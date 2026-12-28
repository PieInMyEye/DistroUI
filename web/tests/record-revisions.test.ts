import assert from 'node:assert/strict';
import test from 'node:test';
import type { RecordItem } from '../src/types.ts';
import {
  baseFileNo,
  buildRecordRevisions,
  normalizedDescription,
  parseRevisionNumber,
  revisionBadgeLabel,
} from '../src/lib/recordRevisions.ts';

function makeRecord(overrides: Partial<RecordItem> & { id: number }): RecordItem {
  return {
    sn: String(overrides.id + 1),
    description: 'Bridge elevation & plan drawing',
    rev: 'Rev.0',
    file_no: `L1-IN-CON/DRW/2026-${String(overrides.id + 1).padStart(3, '0')}`,
    request_no: '',
    receive_date: '2026-01-10',
    engineer_comments: '',
    action_status: 'Approved',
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
    category: 'Transmittal of Drawings',
    sheet: 'DRW-LOT1',
    cfg_index: 0,
    lot: 'LOT-1',
    status: 'approved',
    pending_days: -1,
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
    ...overrides,
  };
}

test('parseRevisionNumber handles Rev.N, Rn, numeric, and alpha revisions', () => {
  assert.equal(parseRevisionNumber('Rev.0'), 0);
  assert.equal(parseRevisionNumber('Rev.2'), 2);
  assert.equal(parseRevisionNumber('Rev 10'), 10);
  assert.equal(parseRevisionNumber('R3'), 3);
  assert.equal(parseRevisionNumber('4'), 4);
  assert.equal(parseRevisionNumber('Rev A'), 0);
  assert.equal(parseRevisionNumber('Rev C'), 2);
  assert.equal(parseRevisionNumber(''), -1);
});

test('baseFileNo strips trailing revision tags', () => {
  assert.equal(baseFileNo('L1-IN-CON/DRW/2026-001-Rev.2'), 'L1-IN-CON/DRW/2026-001');
  assert.equal(baseFileNo('L1-IN-CON/DRW/2026-001_R3'), 'L1-IN-CON/DRW/2026-001');
  assert.equal(baseFileNo('L1-IN-CON/DRW/2026-001 Rev 0'), 'L1-IN-CON/DRW/2026-001');
  assert.equal(baseFileNo('L1-IN-CON/DRW/2026-001'), 'L1-IN-CON/DRW/2026-001');
});

test('normalizedDescription ignores trailing revision suffixes and dash style', () => {
  assert.equal(
    normalizedDescription('Progress report — period 14 (Rev.2)'),
    normalizedDescription('progress report - period 14'),
  );
});

test('buildRecordRevisions groups matching description and orders newest first', () => {
  const r0 = makeRecord({ id: 1, rev: 'Rev.0', receive_date: '2026-01-05' });
  const r2 = makeRecord({ id: 2, rev: 'Rev.2', receive_date: '2026-03-10' });
  const r1 = makeRecord({ id: 3, rev: 'Rev.1', receive_date: '2026-02-01' });
  const otherLot = makeRecord({ id: 4, lot: 'LOT-2', rev: 'Rev.0' });

  const map = buildRecordRevisions([r0, r2, r1, otherLot]);
  assert.deepEqual(
    map.get(1)?.records.map((r) => r.rev),
    ['Rev.2', 'Rev.1', 'Rev.0'],
  );
  assert.equal(map.get(4)?.records.length, 1);
  assert.equal(revisionBadgeLabel(0), 'Latest');
  assert.equal(revisionBadgeLabel(1), 'Previous');
});

test('buildRecordRevisions groups by base file number even if description changed', () => {
  const a = makeRecord({
    id: 10,
    file_no: 'L1-DOC-042-Rev.0',
    description: 'Piling method statement',
    rev: 'Rev.0',
  });
  const b = makeRecord({
    id: 11,
    file_no: 'L1-DOC-042-Rev.1',
    description: 'Piling method statement (updated)',
    rev: 'Rev.1',
  });
  const map = buildRecordRevisions([a, b]);
  assert.deepEqual(
    map.get(10)?.records.map((r) => r.id),
    [11, 10],
  );
});
