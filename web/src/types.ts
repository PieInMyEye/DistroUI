/** Wire types mirroring `api/schemas.py` — keep the two in sync. */

export interface LocalFileRef {
  id: number;
  role: string;
  label: string;
  kind: string;
}

export interface LocalInfo {
  available: boolean;
  kind: string;
  source: string;
  label: string;
  has_approved: boolean;
  has_distributed: boolean;
  approved_label: string;
  distributed_label: string;
  files: LocalFileRef[];
}

export interface PendingBadge {
  label: string;
  text_color: string;
  background: string;
  dot_color: string;
}

export interface RecordItem {
  id: number;
  sn: string;
  description: string;
  rev: string;
  file_no: string;
  request_no: string;
  receive_date: string;
  engineer_comments: string;
  action_status: string;
  gdrive_dis: string;
  gdrive_approved: string;
  categories: string;
  sub_categories: string;
  action_assign_to: string;
  info_given_to: string;
  file_currently_at: string;
  action_taken_date: string;
  pending_since: string;
  filters: string;
  category: string;
  sheet: string;
  cfg_index: number;
  lot: string;
  status: string;
  pending_days: number;
  is_stale: boolean;
  pending_badge: PendingBadge | null;
  local: LocalInfo;
}

export interface RecordsPage {
  items: RecordItem[];
  total: number;
  offset: number;
  limit: number | null;
}

export interface CategoryInfo {
  index: number;
  display_name: string;
  email_label: string;
  subject_prefix: string;
  sheet1: string;
  sheet2: string;
}

export interface ColumnInfo {
  key: string;
  header: string;
  width: number;
  align: string;
  kind: string;
  link_label: string;
  show_in_email: boolean;
}

export interface PendingTier {
  up_to_days: number | null;
  text_color: string;
  background: string;
  dot_color: string;
}

export interface Meta {
  categories: CategoryInfo[];
  columns: ColumnInfo[];
  stale_days: number;
  pending_tiers: PendingTier[];
  outlook_available: boolean;
  letters_sheets: string[];
  version: string;
}

export interface PendingSummary {
  pending: number;
  stale: number;
  letters_pending: number;
  letters_stale: number;
  by_category: Record<string, number>;
  stale_by_category: Record<string, number>;
}

export interface CategoryStats {
  index: number;
  display_name: string;
  total: number;
  pending: number;
  stale: number;
  with_dis_link: number;
  with_approved_link: number;
  with_local: number;
  lot1: number;
  lot2: number;
}

export interface StaleItem {
  id: number;
  description: string;
  file_no: string;
  rev: string;
  category: string;
  cfg_index: number;
  lot: string;
  pending_days: number;
}

export interface TrendPoint {
  label: string; // YYYY-MM
  count: number;
}

export interface PendingBucket {
  label: string;
  count: number;
}

export interface DashboardData {
  total: number;
  pending: number;
  stale: number;
  with_dis_link: number;
  with_approved_link: number;
  with_local: number;
  by_status: Record<string, number>;
  categories: CategoryStats[];
  top_stale: StaleItem[];
  received_trend: TrendPoint[];
  files_trend: TrendPoint[];
  pending_buckets: PendingBucket[];
}

export interface FileItem {
  id: number;
  name: string;
  ext: string;
  folder: string;
  rel_path: string;
  root: string;
  category: string;
  size: number;
  modified: number;
  drive_url: string;
  view_url: string;
  download_url: string;
  log_descriptions?: string[];
  revisions?: string[];
}

export interface FilesPage {
  items: FileItem[];
  total: number;
  offset: number;
  limit: number;
  extensions: Record<string, number>;
  categories: Record<string, number>;
  roots: Record<string, number>;
}

export interface FolderEntry {
  name: string;
  path: string;
  count: number;
}

export interface LetterLocalInfo {
  available: boolean;
  kind: string; // "file" | "folder" | "missing" | "none"
  label: string;
  primary_file: string;
  view_url: string;
  download_url: string;
  browse_url: string;
}

export interface LetterItem {
  id: number;
  sn: string;
  direction: string;
  letter_no: string;
  subject: string;
  tags: string[];
  lot: string;
  lot_raw: string;
  date_ad: string;
  date_bs: string;
  date_source: string;
  sender: string;
  recipient: string;
  cc: string;
  in_response_to: string[];
  status: string;
  status_raw: string;
  remarks: string;
  sheet: string;
  row_number: number;
  drive_link: string;
  drive_file_name: string;
  pending: boolean;
  pending_days: number;
  is_stale: boolean;
  pending_badge: PendingBadge | null;
  local: LetterLocalInfo;
  file_id?: number | null;
}

export interface LettersPage {
  items: LetterItem[];
  total: number;
  offset: number;
  limit: number | null;
}

export interface LetterTrace {
  letter: LetterItem;
  /** Related letter collections, newest first; dateless letters last. */
  ancestors: LetterItem[];
  descendants: LetterItem[];
  same_number: LetterItem[];
  unresolved_refs: string[];
  /** Flat chain (this letter included), newest first. */
  history: LetterItem[];
}

export interface LettersSummary {
  total: number;
  incoming: number;
  outgoing: number;
  pending: number;
  stale: number;
  with_drive_link: number;
  with_local: number;
  by_status: Record<string, number>;
  by_sheet: Record<string, number>;
  by_lot: Record<string, number>;
  sheets: string[];
}

export interface LetterLocalFile {
  name: string;
  size: number;
  view_url: string;
  download_url: string;
}

export interface LetterLocalBrowse {
  kind: string;
  label: string;
  primary_file: string;
  view_url: string;
  download_url: string;
  files: LetterLocalFile[];
}

/** Filter values for the letters endpoint (mirrors `domain.LetterQuery`). */
export interface LetterFilter {
  direction?: string;
  sheet?: string;
  lots?: string[];
  status?: string;
  text?: string;
  pendingOnly?: boolean;
  hasLink?: boolean;
  hasLocal?: boolean;
  sort?: string;
}

/** Letter document search (web-only OCR over the letters' PDFs). */
export interface LetterSearchEngines {
  liteparse: boolean;
  paddleocr: boolean;
  paddlex: boolean;
  renderer: string;
  pillow: boolean;
  ocra_name: string;
  ocra_version: string;
  paddle_cache_home: string;
}

export interface LetterSearchJob {
  job_id: string;
  state: string; // "running" | "done" | "failed" | "cancelled"
  force: boolean;
  force_unwarp: boolean;
  total: number;
  done: number;
  skipped: number;
  failed: number;
  pages_indexed: number;
  current_file: string;
  started_at: number | null;
  finished_at: number | null;
  error: string;
}

export interface LetterSearchStatus {
  enabled: boolean;
  auto_index: boolean;
  settings_hash: string;
  dpi: number;
  min_confidence: number;
  orientation_probe: boolean;
  force_unwarp: boolean;
  fallback: boolean;
  engines: LetterSearchEngines;
  documents: number;
  indexed_documents: number;
  error_documents: number;
  pages: number;
  error_pages: number;
  chunks: number;
  review_open: number;
  candidate_pdfs: number;
  letters_with_local: number;
  skipped_nonpdf: number;
  pending_pdfs: number;
  job: LetterSearchJob | null;
  last_index: Record<string, unknown> | null;
}

export interface LetterSearchHit {
  chunk_id: number;
  document_id: number;
  page_no: number;
  filename: string;
  letter_no: string;
  subject: string;
  sender: string;
  recipient: string;
  sheet: string;
  direction: string;
  lot: string;
  date_ad: string;
  drive_link: string;
  ocr_engine: string;
  ocr_model: string;
  ocr_confidence: number | null;
  rotation: number;
  unwarped: boolean;
  route: string;
  page_status: string;
  snippet: string;
  letter_id: number;
  view_url: string;
  image_url: string;
}

export interface LetterSearchPage {
  items: LetterSearchHit[];
  total: number;
  offset: number;
  limit: number;
}

export interface WordBox {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface LineBox {
  text: string;
  x: number;
  y: number;
  w: number;
  h: number;
  words: WordBox[];
}

export interface LetterSearchPageDetail {
  document_id: number;
  page_no: number;
  filename: string;
  letter_no: string;
  width_pt: number;
  height_pt: number;
  rotation: number;
  unwarped: boolean;
  route: string;
  ocr_engine: string;
  ocr_model: string;
  ocr_confidence: number | null;
  status: string;
  text: string;
  meta: Record<string, unknown>;
  lines: LineBox[];
  image_url: string;
  page_count: number;
}

/** Filter values for the records endpoint (mirrors `domain.RecordQuery`). */
export interface RecordFilter {
  cfgIndex?: number;
  status?: string;
  lots: string[];
  text?: string;
  pendingOnly?: boolean;
  hasLink?: boolean;
}
