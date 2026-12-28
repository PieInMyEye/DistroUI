/**
 * Deterministic seeded dataset for DistroBGC web preview.
 * Mirrors tools/dev_server.py with stable IDs, real Hamro Patro BS dates,
 * reply chains, cross-linked indexed files, and searchable letter OCR pages.
 */

import { bsFromIsoAd } from './bs_calendar.ts';
import type { LetterPageLine } from './pdf.ts';

export const STALE_DAYS = 15;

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

export interface SeededStore {
  records: RecordEntry[];
  letters: LetterEntry[];
  files: IndexedFileEntry[];
  letterDocs: LetterSearchDoc[];
  loadedAt: string;
}

const MS_PER_DAY = 86_400_000;
const BASE_DATE_UTC = Date.UTC(2026, 11, 22); // 2026-12-22

function createRng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randInt(rng: () => number, min: number, max: number): number {
  return min + Math.floor(rng() * (max - min + 1));
}

function pick<T>(rng: () => number, arr: readonly T[]): T {
  return arr[Math.floor(rng() * arr.length)];
}

function isoDaysAgo(daysAgo: number): string {
  return new Date(BASE_DATE_UTC - daysAgo * MS_PER_DAY).toISOString().slice(0, 10);
}

function isoDayBetween(rng: () => number, startUtc: number, endUtc: number): string {
  const span = Math.max(0, Math.floor((endUtc - startUtc) / MS_PER_DAY));
  const offset = randInt(rng, 0, span);
  return new Date(startUtc + offset * MS_PER_DAY).toISOString().slice(0, 10);
}

export function normalizeStatus(value: string): string {
  const text = value.trim().replace(/\s+/g, ' ').toLowerCase().replace(/^[ .:-]+|[ .:-]+$/g, '');
  if (text === 'distrubte' || text === 'distributed' || text === 'distribution') return 'distribute';
  if (text === 'completed' || text === 'completion') return 'complete';
  return text;
}

export function badgeForDays(days: number): PendingBadge {
  if (days < 0) return { ...UNKNOWN_BADGE };
  const label = `${days} Day${days === 1 ? '' : 's'}`;
  for (const tier of PENDING_TIERS) {
    if (tier.up_to_days === null || days <= tier.up_to_days) {
      return {
        label,
        text_color: tier.text_color,
        background: tier.background,
        dot_color: tier.dot_color,
      };
    }
  }
  const last = PENDING_TIERS[PENDING_TIERS.length - 1];
  return {
    label,
    text_color: last.text_color,
    background: last.background,
    dot_color: last.dot_color,
  };
}

export function computePendingDays(pendingSince: string): number {
  const raw = pendingSince.trim();
  if (!raw) return -1;
  if (/^\d{4}-\d{2}-\d{2}/.test(raw)) {
    const parsed = Date.parse(raw.slice(0, 10) + 'T00:00:00Z');
    if (!Number.isNaN(parsed)) {
      return Math.max(0, Math.floor((BASE_DATE_UTC - parsed) / MS_PER_DAY));
    }
  }
  const match = /\d+(?:\.\d+)?/.exec(raw);
  if (!match) return -1;
  return Math.max(0, Math.floor(Number(match[0])));
}

export function canonicalLetterKey(letterNo: string): string {
  return letterNo.trim().toLowerCase().replace(/[^a-z0-9]+/g, '');
}

const CATEGORY_SPECS = [
  {
    cfg: 0,
    workbook: 'Transmittal of Drawings',
    prefix: 'DRW',
    kind: 'DRW',
    descriptions: [
      'Bridge elevation & plan drawing',
      'Culvert cross-section detail',
      'Retaining wall reinforcement layout',
      'Drainage pipe alignment plan',
      'Pier cap structural detail',
      'Approach slab detail drawing',
      'Fence & guardrail layout',
      'Bearings and expansion joints detail',
      'Site grading and earthwork plan',
      'Signage and pavement marking plan',
    ],
  },
  {
    cfg: 1,
    workbook: 'Transmittal of Documents',
    prefix: 'DOC',
    kind: 'DOC',
    descriptions: [
      'Method statement — piling works',
      'Material submittal: OPC cement',
      'Quality control plan update',
      'Site safety & health plan',
      'Concrete mix design calculation',
      'Survey control report',
      'Progress report — period 14',
      'Equipment calibration certificates',
      'Environmental management plan',
      'As-built drawing register',
    ],
  },
  {
    cfg: 2,
    workbook: 'Approval of Materials',
    prefix: 'MAT',
    kind: 'MAT',
    descriptions: [
      'Reinforcement steel — mill certificates',
      'Structural steel sections submittal',
      'Ready-mix concrete supplier approval',
      'Bearing pad material approval',
      'Waterproofing membrane submittal',
      'Aggregates source approval',
      'Anti-corrosion coating data sheet',
      'Anchor bolts material certificate',
      'Geotextile fabric submittal',
      'Paint system approval request',
    ],
  },
] as const;

const STATUSES = [
  'Pending',
  'Pending',
  'Pending',
  'Distributed',
  'Distributed',
  'Approved',
  'For Information',
  'Rejected',
  '',
] as const;

const PEOPLE = [
  'Santosh Gc',
  'R. Thapa',
  'A. Shrestha',
  'M. Gurung',
  'P. Karki',
  'B. Magar',
  'N. Rai',
  'K. Sharma',
] as const;

const LOCATIONS = ['Design Office', 'Site Office', 'Client Desk', 'Lab', 'Workshop'] as const;

const LETTER_SUBJECTS = [
  'Design submission — bridge drawings',
  'Reply to RFI on drainage alignment',
  'Progress payment certificate',
  'Request for information — bearings',
  'Site visit minutes',
  'Material submittal response',
  'Revised programme submission',
  'Safety observation notice',
  'Survey control point handover',
  'Monthly progress report',
  'Request for extension of time',
  'Drawing approval status follow-up',
] as const;

const FILE_SUFFIXES: Record<string, readonly string[]> = {
  Drawings: ['pdf', 'pdf', 'pdf', 'dwg', 'dxf'],
  Documents: ['pdf', 'xlsx', 'docx', 'pdf', 'csv'],
  Materials: ['pdf', 'xlsx', 'pdf', 'zip'],
  Approved: ['pdf', 'pdf', 'zip'],
  Correspondence: ['pdf', 'pdf', 'docx'],
};

const FILE_WORDS = [
  'bridge',
  'culvert',
  'retaining-wall',
  'drainage',
  'pier',
  'approach-slab',
  'guardrail',
  'bearing',
  'grading',
  'piling',
  'concrete',
  'survey',
  'rebar',
  'abutment',
  'expansion-joint',
] as const;

function buildLetterLines(letter: {
  letter_no: string;
  subject: string;
  sender: string;
  recipient: string;
  date_ad: string;
  date_bs: string;
  lot: string;
  in_response_to: string[];
  sheet: string;
  remarks: string;
}): { text: string; lines: LetterPageLine[] } {
  const paragraphs = [
    letter.subject,
    `Reference: ${letter.letter_no}`,
    `Date: ${letter.date_ad} AD (${letter.date_bs} BS)   |   Lot: ${letter.lot}`,
    `From: ${letter.sender}`,
    `To: ${letter.recipient}`,
    ...(letter.in_response_to.length > 0
      ? [`In Response To: ${letter.in_response_to.join(', ')}`]
      : []),
    'Dear Sir/Madam,',
    `With reference to the subject matter concerning ${letter.subject.toLowerCase()}, please find attached the relevant documentation for your review and necessary action under ${letter.lot}.`,
    'All technical specifications, shop drawings, and quality compliance certificates have been cross-checked against the approved contract requirements prior to submission.',
    letter.remarks ||
      'Kindly acknowledge receipt of this correspondence and advise of any comments or instructions at your earliest convenience.',
    'Yours faithfully,',
    letter.sender,
    `${letter.sheet} Desk · Document Control`,
  ];

  const lines: LetterPageLine[] = [];
  let y = 96;
  for (let idx = 0; idx < paragraphs.length; idx++) {
    const raw = paragraphs[idx];
    const lineHeight = idx === 0 ? 28 : idx === 1 ? 22 : 20;
    const chunks: string[] = [];
    if (raw.length <= 68) {
      chunks.push(raw);
    } else {
      let cur = '';
      for (const word of raw.split(' ')) {
        if (!cur) cur = word;
        else if (cur.length + 1 + word.length <= 68) cur += ` ${word}`;
        else {
          chunks.push(cur);
          cur = word;
        }
      }
      if (cur) chunks.push(cur);
    }

    for (const chunk of chunks) {
      const charW = idx === 0 ? 8.2 : idx === 1 ? 6.5 : 5.8;
      const lineW = Math.min(495, chunk.length * charW);
      const words: LetterPageLine['words'] = [];
      let wx = 48;
      for (const w of chunk.split(' ').filter(Boolean)) {
        const ww = w.length * charW;
        words.push({ text: w, x: wx, y, w: ww, h: lineHeight });
        wx += ww + charW * 0.6;
      }
      lines.push({ text: chunk, x: 48, y, w: lineW, h: lineHeight, words });
      y += lineHeight + (idx === 0 ? 4 : 3);
    }
    if (idx === 0 || idx === 5 || idx === 9) y += 10;
  }

  return { text: paragraphs.join('\n'), lines };
}

export function buildSeededStore(): SeededStore {
  const rng = createRng(20261222);
  const records: RecordEntry[] = [];
  const startUtc = Date.UTC(2025, 4, 1);

  // 1) Transmittal records (180)
  for (let i = 0; i < 180; i++) {
    const spec = CATEGORY_SPECS[i % CATEGORY_SPECS.length];
    const lot = Math.floor(i / CATEGORY_SPECS.length) % 2 === 0 ? 'LOT-1' : 'LOT-2';
    const lotKey = lot === 'LOT-1' ? 'L1' : 'L2';
    const description = pick(rng, spec.descriptions);
    const statusRaw = pick(rng, STATUSES);
    const isPending = statusRaw === 'Pending' || statusRaw === '';
    let pendingSince = '';
    if (isPending) {
      const age = pick(rng, [3, 6, 9, 14, 18, 22, 27, 35, 48, 70] as const);
      pendingSince = age < 30 ? String(age) : isoDaysAgo(age);
    }
    const receiveDate = isoDayBetween(rng, startUtc, BASE_DATE_UTC - MS_PER_DAY);
    const fileNo = `${lotKey}-IN-CON/${spec.kind}/2026-${String((i % 240) + 1).padStart(3, '0')}`;
    const reqNo = `SUB-${spec.kind}-${String((i % 300) + 1).padStart(3, '0')}`;
    const rev = `Rev.${randInt(rng, 0, 4)}`;
    const engComments = pick(rng, [
      'No Objection with Comments, Others',
      'No Objection',
      'Resubmit with revisions',
      'Noted',
      '',
    ] as const);
    const gdriveDis = `https://drive.google.com/file/d/DIS-${String(i + 1000).padStart(4, '0')}/view`;
    const gdriveApproved =
      rng() < 0.55
        ? `https://drive.google.com/file/d/APPR-${String(i + 1000).padStart(4, '0')}/view`
        : '';
    const categories = pick(rng, ['Structural', 'Drainage', 'Geotechnical', 'Road', 'General'] as const);
    const subCategories = pick(rng, ['Reinforcement', 'Alignment', 'Earthwork', 'Finishes', ''] as const);
    const actionAssignTo = pick(rng, PEOPLE);
    const infoGivenTo = pick(rng, PEOPLE);
    const fileCurrentlyAt = pick(rng, LOCATIONS);
    const actionTakenDate = isPending
      ? ''
      : isoDayBetween(rng, Date.UTC(2025, 5, 1), BASE_DATE_UTC);
    const filters = pick(rng, ['Bridge', 'Road', 'Drainage', 'Structure'] as const);
    const sheet = `${spec.prefix}-${lot.replace('-', '')}`;
    const statusNorm = normalizeStatus(statusRaw);
    const days = computePendingDays(pendingSince);

    const rec: RecordEntry = {
      id: i,
      sn: String(i + 1),
      description,
      rev,
      file_no: fileNo,
      request_no: reqNo,
      receive_date: receiveDate,
      engineer_comments: engComments,
      action_status: statusRaw,
      gdrive_dis: gdriveDis,
      gdrive_approved: gdriveApproved,
      categories,
      sub_categories: subCategories,
      action_assign_to: actionAssignTo,
      info_given_to: infoGivenTo,
      file_currently_at: fileCurrentlyAt,
      action_taken_date: actionTakenDate,
      pending_since: pendingSince,
      filters,
      category: spec.workbook,
      sheet,
      cfg_index: spec.cfg,
      lot,
      status: statusNorm,
      pending_days: days,
      is_stale: days >= STALE_DAYS,
      pending_badge: badgeForDays(days),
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
      search_blob: [
        String(i + 1),
        description,
        rev,
        fileNo,
        reqNo,
        engComments,
        statusRaw,
        categories,
        subCategories,
        actionAssignTo,
        infoGivenTo,
        fileCurrentlyAt,
        filters,
        spec.workbook,
        sheet,
        lot,
      ]
        .join(' ')
        .toLowerCase(),
    };
    records.push(rec);
  }

  // Assign clean sequential revisions (Rev.0, Rev.1, ...) ordered chronologically
  // within each (category, lot, description) family so drawings, documents, and
  // materials display authentic revision histories.
  const revFamilies = new Map<string, RecordEntry[]>();
  for (const rec of records) {
    const key = `${rec.cfg_index}|${rec.lot}|${rec.description.toLowerCase()}`;
    const bucket = revFamilies.get(key);
    if (bucket) bucket.push(rec);
    else revFamilies.set(key, [rec]);
  }
  for (const bucket of revFamilies.values()) {
    bucket.sort((a, b) => a.receive_date.localeCompare(b.receive_date) || a.id - b.id);
    bucket.forEach((rec, idx) => {
      const nextRev = `Rev.${idx}`;
      rec.rev = nextRev;
      rec.search_blob = [
        rec.sn,
        rec.description,
        rec.rev,
        rec.file_no,
        rec.request_no,
        rec.engineer_comments,
        rec.action_status,
        rec.categories,
        rec.sub_categories,
        rec.action_assign_to,
        rec.info_given_to,
        rec.file_currently_at,
        rec.filters,
        rec.category,
        rec.sheet,
        rec.lot,
      ]
        .join(' ')
        .toLowerCase();
    });
  }

  // 2) Correspondence letters (70)
  const letters: LetterEntry[] = [];
  const earlierNos: string[] = [];
  for (let i = 0; i < 70; i++) {
    const sheet = LETTER_SHEETS[i % LETTER_SHEETS.length];
    const outgoing = sheet === 'ALL-OUT';
    const lot = i % 3 !== 0 ? 'LOT-1' : 'LOT-2';
    const lotRaw = lot === 'LOT-1' ? 'Lot-1' : 'Lot-2';
    const daysBack = randInt(rng, 1, 540);
    const dateAd = isoDaysAgo(daysBack);
    const dateBs = bsFromIsoAd(dateAd);
    let letterNo: string;
    let direction: string;
    let sender: string;
    let recipient: string;
    if (outgoing) {
      letterNo = `LASA/80108/TL/BGC/2026/${String((i % 120) + 1).padStart(3, '0')}`;
      direction = 'Outgoing';
      sender = 'Project Manager';
      const targets = ['Client Rep', 'PIC', 'DOR', 'Contractor Lot 1', 'Contractor Lot 2'];
      recipient = targets[i % targets.length];
    } else {
      const prefix =
        sheet === 'IN-LOT1' ? 'BG LOT-1' : sheet === 'IN-LOT2' ? 'BG LOT-2' : 'BG';
      letterNo = `${prefix}-${String((i % 90) + 1).padStart(3, '0')}`;
      direction = 'Incoming';
      const senderBySheet: Record<string, string> = {
        'IN-LOT1': 'Contractor Lot 1',
        'IN-LOT2': 'Contractor Lot 2',
        'IN-PIC': 'PIC',
        'IN-DOR': 'DOR',
        'IN-Others': i % 2 === 0 ? 'Materials Lab' : 'Client Rep',
      };
      sender = senderBySheet[sheet] ?? 'Client Rep';
      recipient = 'Project Manager';
    }
    const statusRaw = pick(rng, ['Pending', 'Pending', 'Info', 'Closed', ''] as const);
    const statusNorm = normalizeStatus(statusRaw);
    const pending = statusNorm === 'pending' || statusNorm === '';
    const refs: string[] = [];
    if (earlierNos.length > 0 && rng() < 0.45) {
      refs.push(pick(rng, earlierNos));
    }
    const hasLocalFile = rng() < 0.55;
    const safeName = `${letterNo.replace(/\//g, '-')}.pdf`;
    const subject = pick(rng, LETTER_SUBJECTS);
    const pendingDays = pending ? Math.max(0, daysBack % 65) : -1;
    const isStale = pending && pendingDays >= STALE_DAYS;
    const driveLink = hasLocalFile
      ? `https://drive.google.com/file/d/LTR-${String(i + 2000).padStart(4, '0')}/view`
      : '';

    letters.push({
      id: i,
      sn: String(i + 1),
      direction,
      direction_norm: direction.toLowerCase(),
      letter_no: letterNo,
      subject,
      tags: ['RE'],
      lot,
      lot_raw: lotRaw,
      date_ad: dateAd,
      date_bs: dateBs,
      date_source: 'ad',
      sender,
      recipient,
      cc: '',
      in_response_to: refs,
      status: statusNorm,
      status_raw: statusRaw,
      remarks: '',
      sheet,
      row_number: i + 2,
      drive_link: driveLink,
      drive_file_name: hasLocalFile ? safeName : '',
      pending,
      pending_days: pendingDays,
      is_stale: isStale,
      pending_badge: badgeForDays(pendingDays),
      local: {
        available: hasLocalFile,
        kind: hasLocalFile ? 'file' : 'none',
        label: hasLocalFile ? safeName : '',
        primary_file: hasLocalFile ? safeName : '',
        view_url: hasLocalFile ? `/api/letters/${i}/local/view` : '',
        download_url: hasLocalFile ? `/api/letters/${i}/local/view?download=1` : '',
        browse_url: '',
      },
      order: i,
      file_id: null,
      search_blob: [
        letterNo,
        subject,
        direction,
        lot,
        lotRaw,
        dateAd,
        dateBs,
        sender,
        recipient,
        refs.join(' '),
        statusRaw,
        sheet,
        hasLocalFile ? safeName : '',
      ]
        .join(' ')
        .toLowerCase(),
    });
    earlierNos.push(letterNo);
  }

  // 3) Indexed files across 7 roots (~248 files)
  const fileSpecs = [
    { root: 'Transmittal of Drawings LOT-1', category: 'Drawings', count: 46 },
    { root: 'Transmittal of Drawings LOT-2', category: 'Drawings', count: 34 },
    { root: 'Transmittal of Documents LOT-1', category: 'Documents', count: 40 },
    { root: 'Transmittal of Documents LOT-2', category: 'Documents', count: 26 },
    { root: 'Approval of Materials LOT-1', category: 'Materials', count: 30 },
    { root: 'Approved Drawings & RFIs', category: 'Approved', count: 28 },
    { root: 'Correspondence', category: 'Correspondence', count: 44 },
  ];

  const files: IndexedFileEntry[] = [];
  let fileIdCounter = 1;
  const baseEpochSec = Math.floor(BASE_DATE_UTC / 1000);

  for (const spec of fileSpecs) {
    const suffixes = FILE_SUFFIXES[spec.category];
    for (let i = 0; i < spec.count; i++) {
      const word = pick(rng, FILE_WORDS);
      const ext = pick(rng, suffixes);
      const folder = `${spec.category.slice(0, 3).toUpperCase()}-2026-${String((i % 12) + 1).padStart(2, '0')}`;
      const prefix = spec.root.split(' ')[0];
      const name = `${prefix}-${word}-${String((i % 90) + 1).padStart(2, '0')}.${ext}`;
      const relPath = `${folder}/${name}`;
      const size = randInt(rng, 4_000, 900_000);
      const modified = baseEpochSec - randInt(rng, 1, 360) * 86_400;
      const driveUrl =
        rng() < 0.72
          ? `https://drive.google.com/file/d/IDX-${String(fileIdCounter + 5000).padStart(4, '0')}/view`
          : '';
      const id = fileIdCounter++;

      files.push({
        id,
        name,
        ext,
        folder,
        rel_path: relPath,
        root: spec.root,
        category: spec.category,
        size,
        modified,
        drive_url: driveUrl,
        view_url: `/api/files/${id}/view`,
        download_url: `/api/files/${id}/download`,
        record_ids: [],
        letter_ids: [],
        search_blob: [name, ext, folder, relPath, spec.root, spec.category].join(' ').toLowerCase(),
      });
    }
  }

  // Cross-link records -> local indexed files so RecordDetail / FileFocusPage / related logs feel real
  const filesByCategory: Record<string, IndexedFileEntry[]> = {
    Drawings: files.filter((f) => f.category === 'Drawings'),
    Documents: files.filter((f) => f.category === 'Documents'),
    Materials: files.filter((f) => f.category === 'Materials'),
    Approved: files.filter((f) => f.category === 'Approved'),
    Correspondence: files.filter((f) => f.category === 'Correspondence'),
  };

  for (const rec of records) {
    const catKey =
      rec.cfg_index === 0 ? 'Drawings' : rec.cfg_index === 1 ? 'Documents' : 'Materials';
    const pool = filesByCategory[catKey];
    const approvedPool = filesByCategory.Approved;
    const refs: LocalFileRef[] = [];
    if (pool.length > 0 && (rec.id % 5 !== 0)) {
      const disFile = pool[rec.id % pool.length];
      refs.push({ id: disFile.id, role: 'distributed', label: disFile.name, kind: 'file' });
      disFile.record_ids.push(rec.id);
      rec.local.has_distributed = true;
      rec.local.distributed_label = disFile.name;
    }
    if (approvedPool.length > 0 && rec.gdrive_approved && rec.id % 2 === 0) {
      const apprFile = approvedPool[rec.id % approvedPool.length];
      refs.push({ id: apprFile.id, role: 'approved', label: apprFile.name, kind: 'file' });
      apprFile.record_ids.push(rec.id);
      rec.local.has_approved = true;
      rec.local.approved_label = apprFile.name;
    }
    if (refs.length > 0) {
      const active = refs.find((r) => r.role === 'approved') ?? refs[0];
      rec.local.available = true;
      rec.local.kind = 'file';
      rec.local.source = active.role;
      rec.local.label = active.label;
      rec.local.files = refs;
    }
  }

  // Cross-link letters with local files -> Correspondence indexed files + LetterSearch docs
  const corrPdfs = filesByCategory.Correspondence.filter((f) => f.ext === 'pdf');
  const letterDocs: LetterSearchDoc[] = [];
  let docIdCounter = 1;

  for (const letter of letters) {
    if (!letter.local.available) continue;
    let linkedFile: IndexedFileEntry | null = null;
    if (corrPdfs.length > 0) {
      linkedFile = corrPdfs[letter.id % corrPdfs.length];
      linkedFile.letter_ids.push(letter.id);
      letter.file_id = linkedFile.id;
    }
    const { text, lines } = buildLetterLines(letter);
    letterDocs.push({
      document_id: docIdCounter++,
      letter_id: letter.id,
      file_id: linkedFile ? linkedFile.id : null,
      filename: letter.local.primary_file,
      letter_no: letter.letter_no,
      subject: letter.subject,
      sender: letter.sender,
      recipient: letter.recipient,
      sheet: letter.sheet,
      direction: letter.direction,
      lot: letter.lot,
      date_ad: letter.date_ad,
      drive_link: letter.drive_link,
      ocr_engine: 'liteparse',
      ocr_model: 'OCRia-nano 1.5.1',
      ocr_confidence: Number((0.86 + rng() * 0.13).toFixed(2)),
      rotation: 0,
      unwarped: false,
      route: 'primary',
      status: 'indexed',
      page_count: 1,
      text,
      lines,
    });
  }

  return {
    records,
    letters,
    files,
    letterDocs,
    loadedAt: new Date().toISOString(),
  };
}
