import type { LetterPageLine } from './pdf.ts';

export interface PendingBadge {
  label: string;
  text_color: string;
  background: string;
  dot_color: string;
}

export interface LocalFileRef {
  id: number;
  role: string;
  label: string;
  kind: string;
}

export interface RecordEntry {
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
  local: {
    available: boolean;
    kind: string;
    source: string;
    label: string;
    has_approved: boolean;
    has_distributed: boolean;
    approved_label: string;
    distributed_label: string;
    files: LocalFileRef[];
  };
  search_blob: string;
}

export interface LetterEntry {
  id: number;
  sn: string;
  direction: string;
  direction_norm: string;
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
  local: {
    available: boolean;
    kind: string;
    label: string;
    primary_file: string;
    view_url: string;
    download_url: string;
    browse_url: string;
  };
  order: number;
  file_id: number | null;
  search_blob: string;
}

export interface IndexedFileEntry {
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
  record_ids: number[];
  letter_ids: number[];
  search_blob: string;
}

export interface LetterSearchDoc {
  document_id: number;
  letter_id: number;
  file_id: number | null;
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
  ocr_confidence: number;
  rotation: number;
  unwarped: boolean;
  route: string;
  status: string;
  page_count: number;
  text: string;
  lines: LetterPageLine[];
}

export type UnifiedHitKind = 'record' | 'letter' | 'file' | 'ocr';

export interface UnifiedSearchHit {
  kind: UnifiedHitKind;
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
