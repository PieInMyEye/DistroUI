/**
 * Letter grouping for the unified Letters workspace.
 *
 * Pure logic (no React, no DOM) so the rules that decide what a
 * "correspondence thread" and a timeline month are can be pinned by
 * `web/tests/letter-threads.test.ts` instead of only by looking at the
 * screen.
 *
 * The key canonicalisation mirrors `domain/letter_trace.py::letter_key`
 * (`BG LOT-1-211` == `BGLOT-1/211` == `BGLOT-1-211`), so a reply and the
 * letter it answers land in the same thread without another server call:
 * the workspace already holds every matching row, and grouping them
 * locally keeps the timeline instant.
 */

import type { LetterItem } from '../types';

export const MONTH_LABELS = [
  'January',
  'February',
  'March',
  'April',
  'May',
  'June',
  'July',
  'August',
  'September',
  'October',
  'November',
  'December',
] as const;

export const MONTH_LABELS_SHORT = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'May',
  'Jun',
  'Jul',
  'Aug',
  'Sep',
  'Oct',
  'Nov',
  'Dec',
] as const;

/** Sentinel bucket key for rows whose DATE_AD could not be resolved. */
export const UNDATED_KEY = 'undated';

/**
 * Canonical join key for a letter number: case/space/separator
 * insensitive, with the workbook's spelling variants folded together.
 * Kept byte-for-byte in step with `domain.letter_trace.letter_key`.
 */
export function letterKey(letterNo: string): string {
  let key = String(letterNo ?? '')
    .trim()
    .toUpperCase()
    .replace(/\\/g, '/')
    .replace(/[\s/_:]+/g, '-');
  key = key.replace(/-+/g, '-').replace(/^-|-$/g, '');
  key = key.replace(/BGLOT/g, 'BG-LOT');
  key = key.replace(/LOT1/g, 'LOT-1').replace(/LOT2/g, 'LOT-2');
  return key.replace(/-+/g, '-').replace(/^-|-$/g, '');
}

/** The canonical key plus looser aliases, most canonical first. */
export function letterKeys(letterNo: string): string[] {
  const key = letterKey(letterNo);
  if (!key) return [];
  const aliases = new Set<string>([
    key,
    key.replace(/BG-LOT/g, 'BGLOT'),
    key.replace(/[^A-Z0-9&]+/g, ''),
  ]);
  return [key, ...[...aliases].filter((alias) => alias && alias !== key).sort()];
}

/**
 * Newest first on the resolved AD date, with dateless rows last.
 * Mirrors the server's `date_desc` ordering so the timeline never
 * reshuffles what the register already decided.
 */
export function newestFirst(a: LetterItem, b: LetterItem): number {
  const aDate = dayKey(a.date_ad);
  const bDate = dayKey(b.date_ad);
  if (aDate === null || bDate === null) {
    if (aDate !== bDate) return aDate === null ? 1 : -1;
    return a.id - b.id;
  }
  return aDate < bDate ? 1 : aDate > bDate ? -1 : a.id - b.id;
}

/** `YYYY-MM-DD` sort/compare key; `null` when the date is unusable. */
export function dayKey(dateAd: string): string | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(dateAd ?? '').trim());
  return match ? `${match[1]}-${match[2]}-${match[3]}` : null;
}

/** `YYYY-MM` bucket key for a row, or `UNDATED_KEY`. */
export function monthKey(dateAd: string): string {
  const day = dayKey(dateAd);
  return day === null ? UNDATED_KEY : day.slice(0, 7);
}

/** Human month heading: `December 2026`, or `No date recorded`. */
export function monthLabel(key: string): string {
  if (key === UNDATED_KEY) return 'No date recorded';
  const [year, month] = key.split('-');
  const index = Number(month) - 1;
  const name = MONTH_LABELS[index];
  return name ? `${name} ${year}` : key;
}

/** Compact day stamp for one row: `{ day: '22', month: 'Dec', year: '2026' }`. */
export function dayStamp(dateAd: string): { day: string; month: string; year: string } | null {
  const day = dayKey(dateAd);
  if (day === null) return null;
  const [year, month, date] = day.split('-');
  const index = Number(month) - 1;
  return {
    day: String(Number(date)),
    month: MONTH_LABELS_SHORT[index] ?? month,
    year,
  };
}

/**
 * A correspondence thread: every row that shares a letter number with,
 * replies to, or is answered by the letter the thread was built from.
 * `letters` is newest first and always includes the letter itself.
 */
export interface LetterThread {
  /** Canonical key of the newest member (stable enough to key a summary). */
  key: string;
  letters: LetterItem[];
}

function findRoot(parent: number[], index: number): number {
  let root = index;
  while (parent[root] !== root) {
    parent[root] = parent[parent[root]];
    root = parent[root];
  }
  return root;
}

function union(parent: number[], left: number, right: number): void {
  const leftRoot = findRoot(parent, left);
  const rightRoot = findRoot(parent, right);
  if (leftRoot !== rightRoot) parent[rightRoot] = leftRoot;
}

/**
 * Group the loaded rows into correspondence threads.
 *
 * Two rows join when they share a canonical letter number (the same
 * letter logged on two sheets) or when one lists the other's number in
 * IN_RESPONSE_TO. Relationships are transitive, exactly like the
 * server's trace graph walks them.
 *
 * Returns one entry per row id, so `threads.get(letter.id)` is the whole
 * chain (itself included) without a second lookup.
 */
export function buildLetterThreads(
  letters: readonly LetterItem[],
): Map<number, LetterThread> {
  const parent = letters.map((_letter, index) => index);
  const byKey = new Map<string, number[]>();
  letters.forEach((letter, index) => {
    for (const key of letterKeys(letter.letter_no)) {
      const bucket = byKey.get(key);
      if (bucket) bucket.push(index);
      else byKey.set(key, [index]);
    }
  });

  // The same letter number logged twice is one thread.
  for (const bucket of byKey.values()) {
    for (let index = 1; index < bucket.length; index += 1) {
      union(parent, bucket[0], bucket[index]);
    }
  }

  // Replies join the rows they reference.
  letters.forEach((letter, index) => {
    for (const reference of letter.in_response_to ?? []) {
      for (const key of letterKeys(reference)) {
        for (const other of byKey.get(key) ?? []) {
          union(parent, index, other);
        }
      }
    }
  });

  const groups = new Map<number, LetterItem[]>();
  letters.forEach((letter, index) => {
    const root = findRoot(parent, index);
    const bucket = groups.get(root);
    if (bucket) bucket.push(letter);
    else groups.set(root, [letter]);
  });

  const threads = new Map<number, LetterThread>();
  for (const bucket of groups.values()) {
    const ordered = [...bucket].sort(newestFirst);
    const thread: LetterThread = {
      key: letterKey(ordered[0]?.letter_no ?? '') || `row-${ordered[0]?.id ?? 0}`,
      letters: ordered,
    };
    for (const letter of ordered) threads.set(letter.id, thread);
  }
  return threads;
}

/** One month of the timeline; `letters` stays in the order it arrived. */
export interface MonthGroup {
  key: string;
  label: string;
  letters: LetterItem[];
}

/**
 * Split the loaded rows into month buckets for the timeline rail.
 *
 * Buckets keep the server's newest-first order; `No date recorded` is
 * always last so undated rows can never push dated correspondence down
 * the page.
 */
export function groupLettersByMonth(letters: readonly LetterItem[]): MonthGroup[] {
  const groups = new Map<string, LetterItem[]>();
  for (const letter of letters) {
    const key = monthKey(letter.date_ad);
    const bucket = groups.get(key);
    if (bucket) bucket.push(letter);
    else groups.set(key, [letter]);
  }
  const ordered = [...groups.entries()].sort(([left], [right]) => {
    if (left === UNDATED_KEY) return 1;
    if (right === UNDATED_KEY) return -1;
    return right.localeCompare(left);
  });
  return ordered.map(([key, bucket]) => ({
    key,
    label: monthLabel(key),
    letters: bucket,
  }));
}

/** One party bucket in the timeline rail. */
export interface PartyGroup {
  key: string;
  label: string;
  letters: LetterItem[];
  connectedCount: number;
}

/**
 * Determine the external counterparty for a letter:
 * incoming -> sender, outgoing -> recipient, falling back to sheet name.
 */
export function letterParty(letter: LetterItem): string {
  const isIncoming = letter.direction.toLowerCase().startsWith('in');
  const primary = isIncoming ? letter.sender : letter.recipient;
  const fallback = isIncoming ? letter.recipient : letter.sender;
  const raw = (primary || fallback || letter.sheet || '').trim();
  return raw || 'Unspecified party';
}

/**
 * Group letters by counterparty, sorted by party name with connected counts
 * so cross-party threads stand out immediately.
 */
export function groupLettersByParty(
  letters: readonly LetterItem[],
  threads: ReadonlyMap<number, LetterThread>,
): PartyGroup[] {
  const groups = new Map<string, LetterItem[]>();
  for (const letter of letters) {
    const label = letterParty(letter);
    const key = label.toLowerCase().replace(/[^a-z0-9]+/g, '-') || 'unspecified';
    const bucket = groups.get(key);
    if (bucket) bucket.push(letter);
    else groups.set(key, [letter]);
  }
  return [...groups.entries()]
    .map(([key, bucket]) => {
      const ordered = [...bucket].sort(newestFirst);
      const label = letterParty(ordered[0]);
      const connectedCount = ordered.filter((letter) => {
        const thread = threads.get(letter.id);
        return (thread ? thread.letters.length > 1 : false) || (letter.in_response_to?.length ?? 0) > 0;
      }).length;
      return { key, label, letters: ordered, connectedCount };
    })
    .sort((a, b) => b.letters.length - a.letters.length || a.label.localeCompare(b.label));
}

/** Describe how `other` relates to `current` inside a shared thread. */
export function connectionLabel(current: LetterItem, other: LetterItem): string {
  const currentKeys = new Set(letterKeys(current.letter_no));
  const otherKeys = new Set(letterKeys(other.letter_no));
  const currentRefs = new Set((current.in_response_to ?? []).flatMap(letterKeys));
  const otherRefs = new Set((other.in_response_to ?? []).flatMap(letterKeys));

  if ([...otherKeys].some((k) => currentRefs.has(k))) return 'Replies to';
  if ([...currentKeys].some((k) => otherRefs.has(k))) return 'Follow-up';
  if ([...currentKeys].some((k) => otherKeys.has(k))) return 'Same ref';
  return 'Connected';
}

/** Letters that share a thread with *letter*, newest first, itself included. */
export function threadFor(
  threads: ReadonlyMap<number, LetterThread>,
  letter: LetterItem | null,
): LetterThread | null {
  if (!letter) return null;
  return threads.get(letter.id) ?? null;
}
