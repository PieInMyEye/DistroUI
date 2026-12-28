// Shared helpers for the indexed-files views (Files tab and Experience
// Magic): extension chip styling, sort-choice mapping onto the
// /api/files sort parameters, per-file source labels, and record-category
// lookup for the sidebar's Explore shortcuts.

import type { FileItem } from '../types.ts';
import { shortCategoryName } from './format.ts';

export type SortChoice = 'name' | 'newest' | 'oldest' | 'largest' | 'smallest' | 'relevance';

/** The four document libraries exposed by the sidebar. */
export const FILE_SOURCES = ['Letters', 'Drawings', 'Documents', 'Materials'] as const;
export type FileSource = (typeof FILE_SOURCES)[number];

/**
 * Extension-chip tone as complete Tailwind class literals (the scanner
 * only picks up whole strings) layered over the shared `.ext-chip` base
 * classes the caller supplies.
 */
export function extClass(ext: string): string {
  const value = ext.toLowerCase();
  if (value === 'pdf') return 'border-[var(--ext-pdf-border)] bg-[var(--ext-pdf-bg)] text-[var(--ext-pdf-text)]';
  if (value === 'dwg' || value === 'dxf') return 'border-[var(--ext-dwg-border)] bg-[var(--ext-dwg-bg)] text-[var(--ext-dwg-text)]';
  if (['xls', 'xlsx', 'xlsm', 'csv'].includes(value)) {
    return 'border-[var(--ext-xls-border)] bg-[var(--ext-xls-bg)] text-[var(--ext-xls-text)]';
  }
  if (['doc', 'docx'].includes(value)) return 'border-[var(--ext-doc-border)] bg-[var(--ext-doc-bg)] text-[var(--ext-doc-text)]';
  if (['zip', 'rar', '7z'].includes(value)) return 'border-[var(--ext-zip-border)] bg-[var(--ext-zip-bg)] text-[var(--ext-zip-text)]';
  if (['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp', 'tif', 'tiff'].includes(value)) {
    return 'border-[var(--ext-img-border)] bg-[var(--ext-img-bg)] text-[var(--ext-img-text)]';
  }
  return '';
}

/** Shared extension-chip base classes (tone comes from `extClass`). */
export const EXT_CHIP_BASE =
  'inline-block shrink-0 rounded border border-border bg-chip px-1.5 py-0.5 text-[10.5px] font-bold tracking-[0.4px] text-secondary uppercase';

export function sortParams(choice: SortChoice): { sort: string; descending: boolean } {
  switch (choice) {
    case 'relevance':
      // BM25 over the file-name FTS index; without a query the API
      // falls back to a stable name order.
      return { sort: 'relevance', descending: false };
    case 'newest':
      return { sort: 'mtime', descending: true };
    case 'oldest':
      return { sort: 'mtime', descending: false };
    case 'largest':
      return { sort: 'size', descending: true };
    case 'smallest':
      return { sort: 'size', descending: false };
    default:
      return { sort: 'name', descending: false };
  }
}

/**
 * Index categories whose short source word cannot be derived from the
 * name alone: the Approved Drawings & RFIs tree is categorised
 * "Approved" (it is drawings), and the letters tree is categorised
 * "Correspondence" (it is letters).
 */
const KNOWN_CATEGORY_SOURCES: Record<string, string> = {
  'Transmittal of Drawings': 'Drawings',
  'Transmittal of Documents': 'Documents',
  'Approval of Materials': 'Materials',
  Approved: 'Drawings',
  Correspondence: 'Letters',
};

/** Short source label for one raw index category. */
export function categorySourceLabel(category: string): string {
  const value = category.trim();
  const known = KNOWN_CATEGORY_SOURCES[value];
  if (known) return known;
  return shortCategoryName(value) || value || 'Files';
}

/**
 * Find the workbook category used by Dashboard's Explore action. The
 * default workbooks use names such as "Transmittal of Drawings" while the
 * sidebar uses the shorter source labels.
 */
export function categoryIndexForSource(
  categories: Iterable<{ index: number; display_name: string }>,
  source: string,
): number {
  for (const category of categories) {
    if (categorySourceLabel(category.display_name) === source) return category.index;
  }
  return -1;
}

/**
 * Short source label for an indexed file: Drawings, Documents, Materials
 * or Letters, derived from its category (falling back to its root label).
 */
export function fileSourceLabel(file: Pick<FileItem, 'root' | 'category'>): string {
  const category = file.category.trim();
  const root = file.root.trim();
  if (/correspondence/i.test(category) || /correspondence/i.test(root)) {
    return 'Letters';
  }
  if (category) {
    const byCategory = categorySourceLabel(category);
    if (byCategory !== category) return byCategory;
  }
  if (root) {
    const byRoot = categorySourceLabel(root);
    if (byRoot !== root) return byRoot;
  }
  return category || root || 'Files';
}

/**
 * Every raw index category belonging to a source label — the known
 * workbook categories plus any facet category that maps to the source.
 * Used to turn a selected source (e.g. Drawings) into the repeated
 * ``categories`` filter for /api/files.
 */
export function categoriesForSource(
  source: string,
  facetCategories: Iterable<string> = [],
): string[] {
  // Include the canonical label too: small/custom indexes may use
  // "Drawings" rather than the workbook's longer category name.
  const values = new Set<string>([source]);
  for (const [raw, label] of Object.entries(KNOWN_CATEGORY_SOURCES)) {
    if (label === source) values.add(raw);
  }
  for (const raw of facetCategories) {
    const value = raw.trim();
    if (value && categorySourceLabel(value) === source) values.add(value);
  }
  return [...values];
}
