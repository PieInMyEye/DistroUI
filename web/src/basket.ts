import type { FileItem, LetterItem, RecordItem } from './types';

/** One basket entry, gathered from Search, Letters or Files and kept
 * across tabs until removed. ``id`` is the server snapshot/index id;
 * the basket is cleared when the workbooks reload (SSE data_loaded),
 * because snapshot indices can shift when a workbook is edited. */
export interface BasketItem {
  kind: 'record' | 'letter' | 'file';
  id: number;
  title: string;
  detail: string;
  category: string;
  hasDrive: boolean;
  hasLocal: boolean;
  localLabel: string;
  localUrl?: string;
  driveUrl?: string;
  /** Resolved AD date for letter rows; used for newest-first display. */
  dateAd?: string;
}

export interface SelectionPayload {
  record_ids: number[];
  letter_ids: number[];
  file_ids: number[];
}

export function basketKey(item: Pick<BasketItem, 'kind' | 'id'>): string {
  return `${item.kind}:${item.id}`;
}

/**
 * Union *incoming* into *current*, dropping duplicates both against the
 * basket and inside the batch itself (`kind:id` is the identity). Without
 * the intra-batch pass, "Add shown" on a page with two entries for the same
 * snapshot id added both.
 */
export function mergeBasketItems(current: BasketItem[], incoming: BasketItem[]): BasketItem[] {
  const known = new Set(current.map(basketKey));
  const fresh: BasketItem[] = [];
  for (const item of incoming) {
    const key = basketKey(item);
    if (known.has(key)) continue;
    known.add(key);
    fresh.push(item);
  }
  return fresh.length > 0 ? [...current, ...fresh] : current;
}

export function recordBasketItem(record: RecordItem): BasketItem {
  const links = [record.gdrive_dis, record.gdrive_approved].filter(Boolean).length;
  return {
    kind: 'record',
    id: record.id,
    title: record.file_no || record.description || '(record)',
    detail: [record.description, links ? `Drive ×${links}` : '', record.local.available ? `Local: ${record.local.label}` : '']
      .filter(Boolean)
      .join(' · '),
    category: record.category,
    hasDrive: links > 0,
    hasLocal: record.local.available,
    localLabel: record.local.label,
    driveUrl: record.gdrive_dis || record.gdrive_approved || undefined,
  };
}

export function letterBasketItem(letter: LetterItem): BasketItem {
  return {
    kind: 'letter',
    id: letter.id,
    title: letter.letter_no || '(no letter no.)',
    detail: [letter.subject, letter.drive_link ? 'Drive' : '', letter.local.available ? `Local: ${letter.local.label}` : '']
      .filter(Boolean)
      .join(' · '),
    category: 'Correspondence Letters',
    hasDrive: Boolean(letter.drive_link),
    hasLocal: letter.local.available,
    localLabel: letter.local.label,
    localUrl: letter.local.view_url || undefined,
    driveUrl: letter.drive_link || undefined,
    dateAd: letter.date_ad,
  };
}

/** Compare letter basket rows by resolved AD date, newest first. Missing or
 * unparseable dates are last, including when a valid date predates 1970. */
export function compareLetterBasketItemsNewestFirst(
  a: Pick<BasketItem, 'id' | 'dateAd'>,
  b: Pick<BasketItem, 'id' | 'dateAd'>,
): number {
  const parsedDate = (item: Pick<BasketItem, 'dateAd'>): number | null => {
    if (!item.dateAd) return null;
    const parsed = Date.parse(item.dateAd);
    return Number.isNaN(parsed) ? null : parsed;
  };
  const aDate = parsedDate(a);
  const bDate = parsedDate(b);
  if (aDate === null || bDate === null) {
    if (aDate !== bDate) return aDate === null ? 1 : -1;
    return a.id - b.id;
  }
  return bDate - aDate || a.id - b.id;
}

export function fileBasketItem(file: FileItem): BasketItem {
  return {
    kind: 'file',
    id: file.id,
    title: file.name,
    detail: [file.folder || file.category, file.drive_url ? 'Drive' : '']
      .filter(Boolean)
      .join(' · '),
    category: file.category || 'Files',
    hasDrive: Boolean(file.drive_url),
    hasLocal: true,
    localLabel: file.name,
    localUrl: file.view_url,
    driveUrl: file.drive_url || undefined,
  };
}

export function selectionPayload(items: BasketItem[]): SelectionPayload {
  return {
    record_ids: items.filter((item) => item.kind === 'record').map((item) => item.id),
    letter_ids: items.filter((item) => item.kind === 'letter').map((item) => item.id),
    file_ids: items.filter((item) => item.kind === 'file').map((item) => item.id),
  };
}

export function basketCounts(items: BasketItem[]): { records: number; letters: number; files: number; drive: number; local: number } {
  return {
    records: items.filter((item) => item.kind === 'record').length,
    letters: items.filter((item) => item.kind === 'letter').length,
    files: items.filter((item) => item.kind === 'file').length,
    drive: items.filter((item) => item.hasDrive).length,
    local: items.filter((item) => item.hasLocal).length,
  };
}
