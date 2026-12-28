export const STALE_DAYS = 15;
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024; // 10 MB
export const MAX_IMPORT_ROWS = 10_000;

export const PENDING_TIERS = [
  { up_to_days: 7, text_color: '#8FE6B0', background: '#173321', dot_color: '#10B981' },
  { up_to_days: 14, text_color: '#F7C873', background: '#3A2A0C', dot_color: '#D97706' },
  { up_to_days: null as number | null, text_color: '#FCA5A5', background: '#3B1616', dot_color: '#DC2626' },
];

export const UNKNOWN_BADGE = {
  label: '—',
  text_color: '#6E6E6E',
  background: '#232323',
  dot_color: '#6E6E6E',
};

export const CATEGORIES = [
  {
    index: 0,
    display_name: 'Transmittal of Drawings',
    email_label: 'Transmittal of Drawings',
    subject_prefix: 'Internal - DRW',
    sheet1: 'DRW-LOT1',
    sheet2: 'DRW-LOT2',
  },
  {
    index: 1,
    display_name: 'Transmittal of Documents',
    email_label: 'Transmittal of Documents',
    subject_prefix: 'Internal - TOD',
    sheet1: 'TOD-LOT1',
    sheet2: 'TOD-LOT2',
  },
  {
    index: 2,
    display_name: 'Approval of Materials',
    email_label: 'Approval of Materials',
    subject_prefix: 'Internal - MAR',
    sheet1: 'MAR-LOT1',
    sheet2: 'MAR-LOT2',
  },
];

export const COLUMNS = [
  { key: 'sn', header: 'SN', width: 46, align: 'center', kind: 'text', link_label: '', show_in_email: true },
  { key: 'description', header: 'Description', width: 260, align: 'left', kind: 'text', link_label: '', show_in_email: true },
  { key: 'rev', header: 'Rev', width: 62, align: 'center', kind: 'text', link_label: '', show_in_email: true },
  { key: 'file_no', header: 'File No', width: 190, align: 'left', kind: 'text', link_label: '', show_in_email: true },
  { key: 'request_no', header: 'Submittal Ref', width: 145, align: 'left', kind: 'text', link_label: '', show_in_email: true },
  { key: 'gdrive_dis', header: 'GDrive Dis', width: 86, align: 'center', kind: 'link', link_label: 'Open', show_in_email: true },
  { key: 'gdrive_approved', header: 'GDrive Approved', width: 104, align: 'center', kind: 'link', link_label: 'Approved', show_in_email: true },
  { key: 'local', header: 'Local Files', width: 118, align: 'center', kind: 'local', link_label: '', show_in_email: false },
];

export const LETTER_SHEETS = [
  'ALL-OUT',
  'IN-LOT1',
  'IN-LOT2',
  'IN-PIC',
  'IN-DOR',
  'IN-Others',
];

export const ALLOWED_EXCEL_EXTS = new Set(['.xlsx', '.xlsm', '.xls', '.csv']);
