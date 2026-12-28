import type {
  DashboardData,
  FileItem,
  FilesPage,
  FolderEntry,
  LetterFilter,
  LetterLocalBrowse,
  LetterSearchJob,
  LetterSearchPage,
  LetterSearchPageDetail,
  LetterSearchStatus,
  LetterTrace,
  LettersPage,
  LettersSummary,
  Meta,
  PendingSummary,
  RecordFilter,
  RecordItem,
  RecordsPage,
} from './types';

/** Thin typed client for the FastAPI layer (see `api/app.py`). */

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, {
      ...init,
      headers: { 'Content-Type': 'application/json', ...(init?.headers ?? {}) },
    });
  } catch {
    throw new ApiError(
      0,
      'Cannot reach the API server. Start it with: uv run uvicorn api.app:app --port 8000',
    );
  }
  if (!response.ok) {
    let detail = `Request failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') detail = body.detail;
      else if (Array.isArray(body.detail)) detail = 'Invalid request — check the filters.';
    } catch {
      /* keep the generic message */
    }
    throw new ApiError(response.status, detail);
  }
  return (await response.json()) as T;
}

function filterParams(filter: RecordFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.cfgIndex !== undefined) params.set('cfg_index', String(filter.cfgIndex));
  if (filter.status) params.set('status', filter.status);
  for (const lot of filter.lots) params.append('lots', lot);
  if (filter.text) params.set('text', filter.text);
  if (filter.pendingOnly) params.set('pending_only', 'true');
  if (filter.hasLink) params.set('has_link', 'true');
  return params;
}

export function getMeta(): Promise<Meta> {
  return request<Meta>('/api/meta');
}

export function getRecords(filter: RecordFilter): Promise<RecordsPage> {
  return request<RecordsPage>(`/api/records?${filterParams(filter).toString()}`);
}

export function getRecord(recordId: number): Promise<RecordItem> {
  return request<RecordItem>(`/api/records/${recordId}`);
}

export function getStatusOptions(cfgIndex?: number): Promise<string[]> {
  const qs = cfgIndex === undefined ? '' : `?cfg_index=${cfgIndex}`;
  return request<{ statuses: string[] }>(`/api/status-options${qs}`).then(
    (body) => body.statuses,
  );
}

export function getPendingSummary(): Promise<PendingSummary> {
  return request<PendingSummary>('/api/pending/summary');
}

function letterFilterParams(filter: LetterFilter): URLSearchParams {
  const params = new URLSearchParams();
  if (filter.direction) params.set('direction', filter.direction);
  if (filter.sheet) params.set('sheet', filter.sheet);
  for (const lot of filter.lots ?? []) params.append('lots', lot);
  if (filter.status) params.set('status', filter.status);
  if (filter.text) params.set('text', filter.text);
  if (filter.pendingOnly) params.set('pending_only', 'true');
  if (filter.hasLink) params.set('has_link', 'true');
  if (filter.hasLocal) params.set('has_local', 'true');
  if (filter.sort) params.set('sort', filter.sort);
  return params;
}

export function getLetters(filter: LetterFilter): Promise<LettersPage> {
  return request<LettersPage>(`/api/letters?${letterFilterParams(filter).toString()}`);
}

/*
 * Every selection in the letters workspace asks for one trace, and the
 * user walks up and down the timeline faster than a round trip: cache the
 * promise per letter so revisiting a row (or hovering the next one) is
 * instant. Dropped by `invalidateLetterCache` whenever the server
 * announces new data, exactly like the file cache.
 */
const letterTraceCache = new Map<number, Promise<LetterTrace>>();

export function getLetterTrace(letterId: number): Promise<LetterTrace> {
  const cached = letterTraceCache.get(letterId);
  if (cached) return cached;
  const promise = request<LetterTrace>(`/api/letters/${letterId}/trace`).catch(
    (error: unknown) => {
      letterTraceCache.delete(letterId);
      throw error;
    },
  );
  letterTraceCache.set(letterId, promise);
  return promise;
}

/** Warm a letter's trace so selecting it never waits (hover/keyboard). */
export function prefetchLetterTrace(letterId: number): void {
  void getLetterTrace(letterId).catch(() => undefined);
}

export function invalidateLetterCache(): void {
  letterTraceCache.clear();
}

export function getLettersSummary(): Promise<LettersSummary> {
  return request<LettersSummary>('/api/letters/summary');
}

export function getLetterLocalBrowse(letterId: number): Promise<LetterLocalBrowse> {
  return request<LetterLocalBrowse>(`/api/letters/${letterId}/local`);
}

export interface ExportSelectionPayload {
  record_ids: number[];
  letter_ids: number[];
  file_ids: number[];
  include_excel: boolean;
  include_local_files: boolean;
  include_drive_links: boolean;
  include_email_html: boolean;
}

/** Export the basket with the ticked parts; resolves to the download. */
export async function exportSelection(
  payload: ExportSelectionPayload,
): Promise<{ blob: Blob; filename: string }> {
  let response: Response;
  try {
    response = await fetch('/api/export/selection', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
    });
  } catch {
    throw new ApiError(0, 'Cannot reach the API server to export the selection.');
  }
  if (!response.ok) {
    let detail = `Export failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') detail = body.detail;
    } catch {
      /* keep the generic message */
    }
    throw new ApiError(response.status, detail);
  }
  const disposition = response.headers.get('Content-Disposition') ?? '';
  const match = /filename\*?=(?:UTF-8''|")?([^";]+)"?/i.exec(disposition);
  const filename = match ? decodeURIComponent(match[1]) : 'selection.zip';
  return { blob: await response.blob(), filename };
}

export function getDashboard(): Promise<DashboardData> {
  return request<DashboardData>('/api/dashboard');
}

export interface FileQuery {
  q?: string;
  category?: string;
  /** Repeated ``categories`` values — a file matches any of them. */
  categories?: string[];
  /** Also match files whose workbook record/letter text matches ``q``. */
  includeWorkbook?: boolean;
  includeLogDetails?: boolean;
  root?: string;
  ext?: string;
  folder?: string;
  sort?: string;
  descending?: boolean;
  limit?: number;
  offset?: number;
}

export function getFiles(query: FileQuery): Promise<FilesPage> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.category) params.set('category', query.category);
  for (const category of query.categories ?? []) {
    if (category) params.append('categories', category);
  }
  if (query.includeWorkbook) params.set('include_workbook', 'true');
  if (query.includeLogDetails) params.set('include_log_details', 'true');
  if (query.root) params.set('root', query.root);
  if (query.ext) params.set('ext', query.ext);
  if (query.folder) params.set('folder', query.folder);
  if (query.sort) params.set('sort', query.sort);
  if (query.descending) params.set('descending', 'true');
  params.set('limit', String(query.limit ?? 100));
  params.set('offset', String(query.offset ?? 0));
  return request<FilesPage>(`/api/files?${params.toString()}`);
}

export interface FileLetterText {
  available: boolean;
  status: string;
  page_count?: number;
  pages: { page_no: number; text: string; status: string }[];
}

export function getFileLetterText(fileId: number): Promise<FileLetterText> {
  return request(`/api/files/${fileId}/letter-text`);
}

export function getFileRelated(fileId: number): Promise<{ records: import('./types').RecordItem[]; letters: import('./types').LetterItem[] }> {
  return request(`/api/files/${fileId}/related`);
}

/*
 * File metadata is fetched by every preview surface (inspector, viewer,
 * report) and again on every sibling step. Cache the promise per id so
 * hover-prefetch and click share one request; the cache is dropped
 * whenever the server announces new data (see App's SSE handlers).
 */
const fileCache = new Map<number, Promise<FileItem>>();

export function getFile(fileId: number): Promise<FileItem> {
  const cached = fileCache.get(fileId);
  if (cached) return cached;
  const promise = request<FileItem>(`/api/files/${fileId}`).catch((error: unknown) => {
    fileCache.delete(fileId);
    throw error;
  });
  fileCache.set(fileId, promise);
  return promise;
}

export function invalidateFileCache(): void {
  fileCache.clear();
}

/** Letter document search (web-only OCR index over the letters' PDFs). */
export function getLetterSearchStatus(): Promise<LetterSearchStatus> {
  return request<LetterSearchStatus>('/api/letter-search/status');
}

export function startLetterSearchIndex(payload: {
  force?: boolean;
  force_unwarp?: boolean;
}): Promise<LetterSearchJob> {
  return request<LetterSearchJob>('/api/letter-search/index', {
    method: 'POST',
    body: JSON.stringify(payload),
  });
}

export function cancelLetterSearchIndex(): Promise<{ cancelled: boolean }> {
  return request<{ cancelled: boolean }>('/api/letter-search/index/cancel', {
    method: 'POST',
  });
}

/** How the letter-search query matches: exact phrase, every token, any token. */
export type LetterSearchMode = 'phrase' | 'all' | 'any';

export interface LetterSearchQuery {
  q?: string;
  lot?: string;
  sheet?: string;
  direction?: string;
  minConfidence?: number;
  review?: string;
  mode?: LetterSearchMode;
  limit?: number;
  offset?: number;
}

export function searchLetterDocuments(
  query: LetterSearchQuery,
): Promise<LetterSearchPage> {
  const params = new URLSearchParams();
  if (query.q) params.set('q', query.q);
  if (query.lot) params.set('lot', query.lot);
  if (query.sheet) params.set('sheet', query.sheet);
  if (query.direction) params.set('direction', query.direction);
  if (query.minConfidence !== undefined) {
    params.set('min_confidence', String(query.minConfidence));
  }
  if (query.review) params.set('review', query.review);
  if (query.mode) params.set('mode', query.mode);
  params.set('limit', String(query.limit ?? 30));
  params.set('offset', String(query.offset ?? 0));
  return request<LetterSearchPage>(`/api/letter-search/search?${params.toString()}`);
}

export function getLetterSearchPage(
  documentId: number,
  pageNo: number,
): Promise<LetterSearchPageDetail> {
  return request<LetterSearchPageDetail>(
    `/api/letter-search/documents/${documentId}/pages/${pageNo}`,
  );
}

export function getFolders(root: string, prefix: string): Promise<FolderEntry[]> {
  const params = new URLSearchParams();
  if (root) params.set('root', root);
  if (prefix) params.set('prefix', prefix);
  return request<FolderEntry[]>(`/api/files/folders?${params.toString()}`);
}

export interface UnifiedSearchHit {
  kind: 'record' | 'letter' | 'file' | 'ocr';
  id: number;
  title: string;
  ref: string;
  subtitle: string;
  category: string;
  lot: string;
  status: string;
  date: string;
  score: number;
  snippet: string;
  view_url: string;
  drive_url: string;
  cfg_index?: number;
  letter_id?: number;
  document_id?: number;
}

export interface UnifiedSearchResult {
  items: UnifiedSearchHit[];
  total: number;
  counts: Record<string, number>;
  tookMs: number;
}

/** Single-call instant inverted-index search across records, letters, files, and letter text. */
export function unifiedSearch(opts: {
  q: string;
  kind?: string;
  category?: string;
  lot?: string;
  limit?: number;
}): Promise<UnifiedSearchResult> {
  const params = new URLSearchParams();
  if (opts.q) params.set('q', opts.q);
  if (opts.kind && opts.kind !== 'all') params.set('kind', opts.kind);
  if (opts.category) params.set('category', opts.category);
  if (opts.lot) params.set('lot', opts.lot);
  params.set('limit', String(opts.limit ?? 24));
  return request<UnifiedSearchResult>(`/api/search?${params.toString()}`);
}

export interface ExcelSheetPreview {
  name: string;
  kind: 'records' | 'letters' | 'unknown';
  rowCount: number;
  headerRow: number;
  matchedColumns: string[];
  sampleRows: string[][];
}

export interface ExcelPreviewResult {
  filename: string;
  size: number;
  sheets: ExcelSheetPreview[];
  defaultSelected: string[];
}

export interface ExcelImportResult {
  kind: 'records' | 'letters';
  sheet: string;
  mode: 'merge' | 'replace';
  imported: number;
  updated: number;
  skipped: number;
  sheets?: {
    sheet: string;
    kind: 'records' | 'letters';
    imported: number;
    updated: number;
    skipped: number;
  }[];
  warnings: string[];
  totals: { records: number; letters: number; files: number };
}

export function excelExportUrl(scope: 'all' | 'records' | 'letters' | 'files' = 'all'): string {
  return `/api/excel/export?scope=${scope}`;
}

export function excelTemplateUrl(kind: 'records' | 'letters' = 'records'): string {
  return `/api/excel/template?kind=${kind}`;
}

export async function previewExcel(
  file: File,
  kind: 'auto' | 'records' | 'letters' = 'auto',
): Promise<ExcelPreviewResult> {
  const form = new FormData();
  form.append('file', file);
  form.append('kind', kind);
  const response = await fetch('/api/excel/preview', { method: 'POST', body: form });
  if (!response.ok) {
    let detail = `Could not read spreadsheet (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') detail = body.detail;
    } catch {
      /* keep generic message */
    }
    throw new ApiError(response.status, detail);
  }
  return (await response.json()) as ExcelPreviewResult;
}

export async function importExcel(
  file: File,
  opts: {
    kind?: 'auto' | 'records' | 'letters';
    mode?: 'merge' | 'replace';
    sheets?: string[];
  } = {},
): Promise<ExcelImportResult> {
  const form = new FormData();
  form.append('file', file);
  if (opts.kind) form.append('kind', opts.kind);
  if (opts.mode) form.append('mode', opts.mode);
  if (opts.sheets && opts.sheets.length > 0) form.append('sheets', JSON.stringify(opts.sheets));
  const response = await fetch('/api/excel/import', { method: 'POST', body: form });
  if (!response.ok) {
    let detail = `Import failed (${response.status})`;
    try {
      const body = (await response.json()) as { detail?: unknown };
      if (typeof body.detail === 'string') detail = body.detail;
    } catch {
      /* keep generic message */
    }
    throw new ApiError(response.status, detail);
  }
  return (await response.json()) as ExcelImportResult;
}
