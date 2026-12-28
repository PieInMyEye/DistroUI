/**
 * Revision history grouping for Drawings, Documents, and Materials.
 *
 * Pure logic (no React, no DOM) mirroring `web/src/lib/letterThreads.ts` so
 * revision matching and ordering are verified by `web/tests/record-revisions.test.ts`.
 *
 * Records belong to the same revision family when they share:
 * 1. The same base `file_no` (trailing revision suffix stripped) within a
 *    category + LOT, OR
 * 2. The same normalized `description` (trailing revision tag stripped) within
 *    a category + LOT.
 */

import type { RecordItem } from '../types';

/** Parse a numeric revision from strings like `Rev.4`, `Rev 10`, `R2`, `0`, etc. */
export function parseRevisionNumber(rev: string): number {
  const raw = String(rev ?? '').trim();
  if (!raw) return -1;
  const match = /(\d+(?:\.\d+)?)/.exec(raw);
  if (match) return Number(match[1]);
  // Alphabetic fallback: Rev A = 0, Rev B = 1, ...
  const alpha = /^(?:rev(?:ision)?\.?\s*|r)?([a-z])$/i.exec(raw);
  if (alpha) return alpha[1].toUpperCase().charCodeAt(0) - 65;
  return -1;
}

/** Strip trailing revision suffixes from a file number (`DRW-001-Rev2` -> `DRW-001`). */
export function baseFileNo(fileNo: string): string {
  return String(fileNo ?? '')
    .trim()
    .toUpperCase()
    .replace(/[\s/_-]+(?:REV(?:ISION)?\.?[\s_-]*\w+|R\d+[A-Z]?)$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Normalize a description so minor case/spacing/trailing-rev tweaks still match. */
export function normalizedDescription(description: string): string {
  return String(description ?? '')
    .trim()
    .toLowerCase()
    .replace(/[\s,(/-]*(?:rev(?:ision)?\.?[\s_-]*\w+|r\d+[a-z]?)\)?$/i, '')
    .replace(/[\s—–-]+/g, ' ')
    .trim();
}

function dateSortKey(value: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(value ?? '').trim());
  return match ? `${match[1]}-${match[2]}-${match[3]}` : '';
}

/**
 * Order revisions newest-first: highest revision number first, then most
 * recent `receive_date`, then highest record id.
 */
export function newestRevisionFirst(a: RecordItem, b: RecordItem): number {
  const revDiff = parseRevisionNumber(b.rev) - parseRevisionNumber(a.rev);
  if (revDiff !== 0) return revDiff;
  const aDate = dateSortKey(a.receive_date);
  const bDate = dateSortKey(b.receive_date);
  if (aDate !== bDate) return bDate.localeCompare(aDate);
  return b.id - a.id;
}

/** A group of records representing revisions of the same drawing, document, or material. */
export interface RecordRevisionGroup {
  key: string;
  /** All revisions sorted newest-first (current record included). */
  records: RecordItem[];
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
 * Group loaded records into revision families (transitive over base file number
 * and normalized description within the same category + LOT).
 *
 * Returns one entry per record id so `revisions.get(record.id)` gives the full
 * revision chain in O(1) without extra server round-trips.
 */
export function buildRecordRevisions(
  records: readonly RecordItem[],
): Map<number, RecordRevisionGroup> {
  const parent = records.map((_r, index) => index);
  const byFile = new Map<string, number[]>();
  const byDesc = new Map<string, number[]>();

  records.forEach((record, index) => {
    const scope = `${record.cfg_index}|${(record.lot || '').trim().toUpperCase()}`;
    const base = baseFileNo(record.file_no);
    if (base) {
      const key = `${scope}|f:${base}`;
      const bucket = byFile.get(key);
      if (bucket) bucket.push(index);
      else byFile.set(key, [index]);
    }
    const desc = normalizedDescription(record.description);
    if (desc) {
      const key = `${scope}|d:${desc}`;
      const bucket = byDesc.get(key);
      if (bucket) bucket.push(index);
      else byDesc.set(key, [index]);
    }
  });

  for (const bucket of byFile.values()) {
    for (let i = 1; i < bucket.length; i += 1) union(parent, bucket[0], bucket[i]);
  }
  for (const bucket of byDesc.values()) {
    for (let i = 1; i < bucket.length; i += 1) union(parent, bucket[0], bucket[i]);
  }

  const grouped = new Map<number, RecordItem[]>();
  records.forEach((record, index) => {
    const root = findRoot(parent, index);
    const bucket = grouped.get(root);
    if (bucket) bucket.push(record);
    else grouped.set(root, [record]);
  });

  const result = new Map<number, RecordRevisionGroup>();
  for (const bucket of grouped.values()) {
    const ordered = [...bucket].sort(newestRevisionFirst);
    const first = ordered[0];
    const key = first
      ? `${first.cfg_index}|${first.lot}|${baseFileNo(first.file_no) || normalizedDescription(first.description) || first.id}`
      : 'empty';
    const group: RecordRevisionGroup = { key, records: ordered };
    for (const record of ordered) result.set(record.id, group);
  }
  return result;
}

/** Label showing whether a row in a revision group is the latest or a previous revision. */
export function revisionBadgeLabel(indexInSortedGroup: number): 'Latest' | 'Previous' {
  return indexInSortedGroup === 0 ? 'Latest' : 'Previous';
}
