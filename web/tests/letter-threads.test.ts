import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { LetterItem } from '../src/types.ts';
import {
  UNDATED_KEY,
  buildLetterThreads,
  dayStamp,
  groupLettersByMonth,
  letterKey,
  letterKeys,
  monthKey,
  monthLabel,
  newestFirst,
} from '../src/lib/letterThreads.ts';

/** A letter row with the fields the grouping helpers read. */
function letter(overrides: Partial<LetterItem> & { id: number }): LetterItem {
  return {
    sn: String(overrides.id),
    direction: 'Incoming',
    letter_no: `BG LOT-1-${overrides.id}`,
    subject: `Subject ${overrides.id}`,
    tags: [],
    lot: 'LOT-1',
    lot_raw: 'LOT-1',
    date_ad: '2026-12-01',
    date_bs: '2083-08-15',
    date_source: 'AD',
    sender: '',
    recipient: '',
    cc: '',
    in_response_to: [],
    status: 'open',
    status_raw: 'Open',
    remarks: '',
    sheet: 'INCOMING',
    row_number: overrides.id,
    drive_link: '',
    drive_file_name: '',
    pending: false,
    pending_days: -1,
    is_stale: false,
    pending_badge: null,
    local: {
      available: false,
      kind: 'none',
      label: '',
      primary_file: '',
      view_url: '',
      download_url: '',
      browse_url: '',
    },
    ...overrides,
  };
}

const ids = (letters: readonly LetterItem[]) => letters.map((item) => item.id);

test('letter keys fold the workbook spelling variants together', () => {
  assert.equal(letterKey('BG LOT-1-211'), 'BG-LOT-1-211');
  assert.equal(letterKey('BGLOT-1/211'), 'BG-LOT-1-211');
  assert.equal(letterKey('bglot-1-211'), 'BG-LOT-1-211');
  assert.equal(letterKey('  BG_LOT-2:83 '), 'BG-LOT-2-83');
});

test('letter keys keep a canonical key first and add looser aliases', () => {
  assert.deepEqual(letterKeys('BGLOT-1-211')[0], 'BG-LOT-1-211');
  assert.ok(letterKeys('BGLOT-1-211').includes('BGLOT-1-211'));
  assert.ok(letterKeys('BGLOT-1-211').includes('BGLOT1211'));
  assert.deepEqual(letterKeys(''), []);
});

test('a reply and the letter it answers are one thread', () => {
  const parent = letter({ id: 1, letter_no: 'LASA/HO/1-2026/1611', date_ad: '2026-11-06' });
  const reply = letter({
    id: 2,
    letter_no: 'LASA/HO/1-2026/1697',
    date_ad: '2026-12-22',
    in_response_to: ['LASA/HO/1-2026/1611'],
  });
  const unrelated = letter({ id: 3, letter_no: 'BG LOT-2-2026-83', date_ad: '2026-12-06' });
  const threads = buildLetterThreads([reply, parent, unrelated]);

  assert.deepEqual(ids(threads.get(2)!.letters), [2, 1]);
  assert.deepEqual(ids(threads.get(1)!.letters), [2, 1]);
  assert.deepEqual(ids(threads.get(3)!.letters), [3]);
});

test('the same letter number logged on two sheets is one thread', () => {
  const first = letter({ id: 1, letter_no: 'BG LOT-2-2026-83', sheet: 'INCOMING' });
  const second = letter({ id: 2, letter_no: 'BGLOT-2-2026-83', sheet: 'OUTGOING' });
  const threads = buildLetterThreads([first, second]);
  assert.deepEqual(ids(threads.get(1)!.letters), [1, 2]);
  assert.equal(threads.get(2), threads.get(1));
});

test('thread chains are transitive and stay newest first', () => {
  const oldest = letter({ id: 1, letter_no: 'A/1', date_ad: '2026-10-01' });
  const middle = letter({ id: 2, letter_no: 'A/2', date_ad: '2026-11-01', in_response_to: ['A/1'] });
  const newest = letter({ id: 3, letter_no: 'A/3', date_ad: '2026-12-01', in_response_to: ['A/2'] });
  const threads = buildLetterThreads([oldest, middle, newest]);
  assert.deepEqual(ids(threads.get(2)!.letters), [3, 2, 1]);
});

test('an unresolved reference joins nothing', () => {
  const letterWithGhost = letter({ id: 1, in_response_to: ['NOT/IN/THE/WORKBOOK'] });
  const threads = buildLetterThreads([letterWithGhost]);
  assert.deepEqual(ids(threads.get(1)!.letters), [1]);
});

test('dateless rows sort last, then by id', () => {
  const dated = letter({ id: 1, date_ad: '2026-12-01' });
  const undated = letter({ id: 2, date_ad: '' });
  const alsoUndated = letter({ id: 3, date_ad: 'not a date' });
  const sorted = [undated, alsoUndated, dated].sort(newestFirst);
  assert.deepEqual(ids(sorted), [1, 2, 3]);
});

test('month buckets keep newest first and put undated rows last', () => {
  const december = letter({ id: 1, date_ad: '2026-12-22' });
  const alsoDecember = letter({ id: 2, date_ad: '2026-12-02' });
  const january = letter({ id: 3, date_ad: '2027-01-04' });
  const undated = letter({ id: 4, date_ad: '' });
  const groups = groupLettersByMonth([january, december, alsoDecember, undated]);

  assert.deepEqual(groups.map((group) => group.key), ['2027-01', '2026-12', UNDATED_KEY]);
  assert.deepEqual(ids(groups[1].letters), [1, 2]);
  assert.equal(groups[2].label, 'No date recorded');
});

test('month keys and labels read like the register dates', () => {
  assert.equal(monthKey('2026-12-22'), '2026-12');
  assert.equal(monthKey(''), UNDATED_KEY);
  assert.equal(monthLabel('2026-01'), 'January 2026');
  assert.equal(monthLabel(UNDATED_KEY), 'No date recorded');
});

test('day stamps split the ISO date for the timeline rail', () => {
  assert.deepEqual(dayStamp('2026-12-02'), { day: '2', month: 'Dec', year: '2026' });
  assert.deepEqual(dayStamp('2083-09-08'), { day: '8', month: 'Sep', year: '2083' });
  assert.equal(dayStamp(''), null);
});
