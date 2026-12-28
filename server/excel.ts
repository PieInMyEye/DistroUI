/**
 * Real Excel (.xlsx / .xlsm / .xls / .csv) read & write engine via SheetJS (`xlsx`).
 *
 * Security safeguards:
 * - Neutralizes formula-injection prefixes on CSV/string export.
 * - Enforces row count limits and safe type coercion on import.
 * - Never executes macros or reads external filesystem paths.
 */

import * as XLSX from 'xlsx';
import { CATEGORIES, MAX_IMPORT_ROWS } from './config.ts';
import type { IndexedFileEntry, LetterEntry, RecordEntry } from './types.ts';

function normalizeHeader(value: unknown): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

function safeCellText(value: unknown): string {
  if (value === null || value === undefined) return '';
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toISOString().slice(0, 10);
  }
  const s = String(value).trim();
  return s;
}

/** Neutralize spreadsheet formula triggers on untrusted string export. */
export function neutralizeCsvCell(value: string): string {
  const s = value ?? '';
  const safe = /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
  return /[",\n\r]/.test(safe) ? `"${safe.replace(/"/g, '""')}"` : safe;
}

function sanitizeExportText(value: string): string {
  const s = value ?? '';
  return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s;
}

const RECORD_HEADERS: Record<string, string[]> = {
  sn: ['s n', 'sn', 'no'],
  description: ['description', 'title', 'desc'],
  rev: ['rev', 'revision'],
  file_no: ['file no', 'file number', 'ref', 'reference'],
  request_no: ['request no', 'request number', 'submittal ref', 'submittal no', 'submittal'],
  receive_date: ['receive date', 'received date', 'date'],
  engineer_comments: ['engineer comments', 'engineers comments', 'engineer s representative comments', 'comments'],
  action_status: ['action status', 'status'],
  gdrive_dis: ['gdrive dis', 'gdrivedis', 'distribution link', 'drive link'],
  gdrive_approved: ['gdrive approved', 'gdriveapproved', 'approved link'],
  categories: ['categories', 'catagories', 'category', 'discipline'],
  sub_categories: ['sub categories', 'sub catagories', 'subcategory'],
  action_assign_to: ['action assign to', 'assigned to', 'owner'],
  info_given_to: ['info given to'],
  file_currently_at: ['file currently at', 'location'],
  action_taken_date: ['action taken date'],
  pending_since: ['pending since', 'age'],
  filters: ['filters', 'tag', 'tags'],
  lot: ['lot'],
  sheet: ['sheet'],
};

const LETTER_HEADERS: Record<string, string[]> = {
  sn: ['s n', 'sn'],
  direction: ['direction', 'dir'],
  letter_no: ['letter no', 'letter number', 'letter', 'ref no'],
  subject: ['subject', 'title'],
  tags: ['tags', 'tag'],
  lot: ['lot'],
  date_ad: ['date ad', 'date'],
  date_bs: ['date bs'],
  sender: ['sender', 'from'],
  recipient: ['recipient', 'to'],
  cc: ['cc'],
  in_response_to: ['in response to', 'ref', 'reference', 'reply to'],
  status: ['status'],
  link: ['link', 'drive link', 'gdrive link'],
  remarks: ['remarks', 'remark', 'notes'],
  sheet: ['sheet', 'desk'],
};

function buildAliasMap(spec: Record<string, string[]>): Map<string, string> {
  const map = new Map<string, string>();
  for (const [field, aliases] of Object.entries(spec)) {
    for (const alias of aliases) {
      map.set(normalizeHeader(alias), field);
    }
  }
  return map;
}

const RECORD_ALIAS_MAP = buildAliasMap(RECORD_HEADERS);
const LETTER_ALIAS_MAP = buildAliasMap(LETTER_HEADERS);

function detectHeaderRow(
  rows: unknown[][],
  aliasMap: Map<string, string>,
): { rowIndex: number; colMap: Map<number, string> } {
  let bestIdx = 0;
  let bestMap = new Map<number, string>();
  const scanLimit = Math.min(rows.length, 10);
  for (let i = 0; i < scanLimit; i++) {
    const row = rows[i] ?? [];
    const current = new Map<number, string>();
    for (let c = 0; c < row.length; c++) {
      const field = aliasMap.get(normalizeHeader(row[c]));
      if (field) current.set(c, field);
    }
    if (current.size > bestMap.size) {
      bestMap = current;
      bestIdx = i;
    }
  }
  return { rowIndex: bestIdx, colMap: bestMap };
}

function recordToRow(r: RecordEntry): Record<string, string> {
  return {
    SN: r.sn,
    Description: sanitizeExportText(r.description),
    Rev: r.rev,
    'File No': r.file_no,
    'Submittal Ref': r.request_no,
    Category: r.category,
    LOT: r.lot,
    Sheet: r.sheet,
    'Action Status': r.action_status,
    'Receive Date': r.receive_date,
    'Pending Since': r.pending_since,
    'Pending Days': r.pending_days >= 0 ? String(r.pending_days) : '',
    'Engineer Comments': sanitizeExportText(r.engineer_comments),
    Discipline: r.categories,
    'Sub Category': r.sub_categories,
    'Action Assign To': r.action_assign_to,
    'Info Given To': r.info_given_to,
    'File Currently At': r.file_currently_at,
    'Action Taken Date': r.action_taken_date,
    'GDrive Dis': r.gdrive_dis,
    'GDrive Approved': r.gdrive_approved,
    Filters: r.filters,
  };
}

function letterToRow(l: LetterEntry): Record<string, string> {
  return {
    SN: l.sn,
    Sheet: l.sheet,
    Direction: l.direction,
    LETTER_NO: l.letter_no,
    Subject: sanitizeExportText(l.subject),
    LOT: l.lot,
    DATE_AD: l.date_ad,
    DATE_BS: l.date_bs,
    Sender: sanitizeExportText(l.sender),
    Recipient: sanitizeExportText(l.recipient),
    CC: sanitizeExportText(l.cc),
    IN_RESPONSE_TO: l.in_response_to.join(', '),
    STATUS: l.status_raw,
    LINK: l.drive_link,
    REMARKS: sanitizeExportText(l.remarks),
  };
}

function fileToRow(f: IndexedFileEntry): Record<string, string | number> {
  return {
    ID: f.id,
    Name: sanitizeExportText(f.name),
    Ext: f.ext,
    Category: f.category,
    Root: f.root,
    Folder: f.folder,
    'Size (bytes)': f.size,
    Modified: new Date(f.modified * 1000).toISOString().slice(0, 10),
    'Drive URL': f.drive_url,
  };
}

function makeSheet(rows: Record<string, string | number>[], colWidths: number[]): XLSX.WorkSheet {
  const sheet = XLSX.utils.json_to_sheet(rows);
  sheet['!cols'] = colWidths.map((wch) => ({ wch }));
  return sheet;
}

export function buildWorkbookBuffer(opts: {
  records?: readonly RecordEntry[];
  letters?: readonly LetterEntry[];
  files?: readonly IndexedFileEntry[];
}): Buffer {
  const wb = XLSX.utils.book_new();
  if (opts.records && opts.records.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      makeSheet(
        opts.records.map(recordToRow),
        [6, 36, 8, 26, 18, 22, 9, 12, 16, 13, 13, 12, 28, 14, 14, 16, 16, 16, 13, 32, 32, 12],
      ),
      'Records',
    );
  }
  if (opts.letters && opts.letters.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      makeSheet(
        opts.letters.map(letterToRow),
        [6, 12, 11, 28, 38, 9, 12, 12, 18, 18, 14, 22, 12, 32, 26],
      ),
      'Letters',
    );
  }
  if (opts.files && opts.files.length > 0) {
    XLSX.utils.book_append_sheet(
      wb,
      makeSheet(
        opts.files.map(fileToRow),
        [6, 34, 8, 16, 28, 14, 14, 12, 34],
      ),
      'Files',
    );
  }
  if (wb.SheetNames.length === 0) {
    XLSX.utils.book_append_sheet(wb, XLSX.utils.json_to_sheet([{ Info: 'No matching rows' }]), 'Empty');
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export function buildTemplateBuffer(kind: 'records' | 'letters'): Buffer {
  const wb = XLSX.utils.book_new();
  if (kind === 'letters') {
    const sample = [
      {
        Sheet: 'IN-LOT1',
        Direction: 'Incoming',
        LETTER_NO: 'BG LOT-1-101',
        Subject: 'Example correspondence subject',
        LOT: 'LOT-1',
        DATE_AD: '2026-12-28',
        Sender: 'Client Rep',
        Recipient: 'PIC',
        IN_RESPONSE_TO: '',
        STATUS: 'Pending',
        LINK: '',
        REMARKS: '',
      },
    ];
    XLSX.utils.book_append_sheet(
      wb,
      makeSheet(sample, [12, 11, 24, 34, 9, 12, 16, 16, 20, 12, 30, 24]),
      'Letters',
    );
  } else {
    const sample = [
      {
        Description: 'Bridge deck reinforcement drawing',
        Rev: 'Rev.0',
        'File No': 'L1-IN-CON/DRW/2026-901',
        'Submittal Ref': 'SUB-DRW-901',
        Category: CATEGORIES[0].display_name,
        LOT: 'LOT-1',
        'Action Status': 'Pending',
        'Receive Date': '2026-12-28',
        'Pending Since': '2026-12-28',
        'Engineer Comments': '',
        'Action Assign To': '',
        'GDrive Dis': '',
        'GDrive Approved': '',
      },
    ];
    XLSX.utils.book_append_sheet(
      wb,
      makeSheet(sample, [34, 8, 26, 16, 22, 9, 14, 13, 13, 24, 16, 30, 30]),
      'Records',
    );
  }
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

export interface ExcelSheetPreview {
  name: string;
  kind: 'records' | 'letters' | 'unknown';
  rowCount: number;
  headerRow: number;
  matchedColumns: string[];
  sampleRows: string[][];
}

export interface ExcelImportPreview {
  sheets: ExcelSheetPreview[];
  defaultSelected: string[];
}

export interface ParsedExcelImport {
  kind: 'records' | 'letters';
  sheet: string;
  rows: Record<string, string>[];
  warnings: string[];
}

function readWorkbook(buffer: Buffer): XLSX.WorkBook {
  // Strip UTF-8 BOM when a CSV starts with EF BB BF so header 0 matches aliases cleanly.
  const hasBom =
    buffer.length >= 3 && buffer[0] === 0xef && buffer[1] === 0xbb && buffer[2] === 0xbf;
  const clean = hasBom ? buffer.subarray(3) : buffer;
  const wb = XLSX.read(clean, { type: 'buffer', cellDates: true });
  if (wb.SheetNames.length === 0) {
    throw new Error('The uploaded workbook contains no sheets.');
  }
  return wb;
}

function sheetToMatrix(sheet: XLSX.WorkSheet): unknown[][] {
  return XLSX.utils.sheet_to_json<unknown[]>(sheet, {
    header: 1,
    defval: '',
    blankrows: false,
  });
}

function classifySheet(
  matrix: unknown[][],
  requestedKind: 'auto' | 'records' | 'letters' = 'auto',
): {
  kind: 'records' | 'letters' | 'unknown';
  headerRow: number;
  colMap: Map<number, string>;
} {
  if (matrix.length === 0) {
    return { kind: 'unknown', headerRow: 0, colMap: new Map() };
  }
  const recHeader = detectHeaderRow(matrix, RECORD_ALIAS_MAP);
  const letHeader = detectHeaderRow(matrix, LETTER_ALIAS_MAP);

  if (requestedKind === 'records') {
    return {
      kind: recHeader.colMap.size >= 2 ? 'records' : 'unknown',
      headerRow: recHeader.rowIndex,
      colMap: recHeader.colMap,
    };
  }
  if (requestedKind === 'letters') {
    return {
      kind: letHeader.colMap.size >= 2 ? 'letters' : 'unknown',
      headerRow: letHeader.rowIndex,
      colMap: letHeader.colMap,
    };
  }

  const hasLetterAnchor = [...letHeader.colMap.values()].includes('letter_no');
  const hasRecordAnchor = [...recHeader.colMap.values()].includes('file_no');
  if (hasLetterAnchor && !hasRecordAnchor && letHeader.colMap.size >= 2) {
    return { kind: 'letters', headerRow: letHeader.rowIndex, colMap: letHeader.colMap };
  }
  if (hasRecordAnchor && !hasLetterAnchor && recHeader.colMap.size >= 2) {
    return { kind: 'records', headerRow: recHeader.rowIndex, colMap: recHeader.colMap };
  }
  if (letHeader.colMap.size > recHeader.colMap.size && letHeader.colMap.size >= 2) {
    return { kind: 'letters', headerRow: letHeader.rowIndex, colMap: letHeader.colMap };
  }
  if (recHeader.colMap.size >= 2) {
    return { kind: 'records', headerRow: recHeader.rowIndex, colMap: recHeader.colMap };
  }
  return { kind: 'unknown', headerRow: 0, colMap: new Map() };
}

function extractRows(
  matrix: unknown[][],
  headerRow: number,
  colMap: Map<number, string>,
): { rows: Record<string, string>[]; warnings: string[] } {
  const warnings: string[] = [];
  const dataRows = matrix.slice(headerRow + 1);
  if (dataRows.length > MAX_IMPORT_ROWS) {
    warnings.push(`Only the first ${MAX_IMPORT_ROWS} rows were imported.`);
  }
  const parsed: Record<string, string>[] = [];
  for (const row of dataRows.slice(0, MAX_IMPORT_ROWS)) {
    const obj: Record<string, string> = {};
    let nonEmpty = false;
    for (const [colIdx, field] of colMap) {
      const val = safeCellText(row[colIdx]);
      if (val) nonEmpty = true;
      obj[field] = val;
    }
    if (nonEmpty) parsed.push(obj);
  }
  return { rows: parsed, warnings };
}

export function inspectExcelBuffer(
  buffer: Buffer,
  requestedKind: 'auto' | 'records' | 'letters' = 'auto',
): ExcelImportPreview {
  const wb = readWorkbook(buffer);
  const sheets: ExcelSheetPreview[] = [];
  const defaultSelected: string[] = [];

  for (const name of wb.SheetNames) {
    const matrix = sheetToMatrix(wb.Sheets[name]);
    const info = classifySheet(matrix, requestedKind);
    const dataRows = info.kind === 'unknown' ? [] : matrix.slice(info.headerRow + 1);
    const nonEmptyCount = dataRows.filter((row) =>
      row.some((cell) => safeCellText(cell) !== ''),
    ).length;
    const cols = [...info.colMap.entries()];
    const sampleRows = dataRows
      .slice(0, 3)
      .map((row) => cols.slice(0, 5).map(([colIdx]) => safeCellText(row[colIdx])))
      .filter((r) => r.some(Boolean));

    sheets.push({
      name,
      kind: info.kind,
      rowCount: nonEmptyCount,
      headerRow: info.headerRow + 1,
      matchedColumns: cols.map(([, field]) => field),
      sampleRows,
    });
    if (info.kind !== 'unknown' && nonEmptyCount > 0) {
      defaultSelected.push(name);
    }
  }

  return { sheets, defaultSelected };
}

export function parseExcelBuffer(
  buffer: Buffer,
  requestedKind: 'auto' | 'records' | 'letters' = 'auto',
  sheetName?: string,
): ParsedExcelImport {
  const wb = readWorkbook(buffer);
  const candidates =
    sheetName && wb.SheetNames.includes(sheetName) ? [sheetName] : wb.SheetNames;

  let chosenName = candidates[0];
  let chosenMatrix: unknown[][] = [];
  let chosenInfo: ReturnType<typeof classifySheet> = {
    kind: 'unknown',
    headerRow: 0,
    colMap: new Map(),
  };

  for (const name of candidates) {
    const matrix = sheetToMatrix(wb.Sheets[name]);
    const info = classifySheet(matrix, requestedKind);
    if (info.kind !== 'unknown') {
      chosenName = name;
      chosenMatrix = matrix;
      chosenInfo = info;
      break;
    }
  }

  if (chosenInfo.kind === 'unknown') {
    throw new Error(
      `Could not recognize column headers in "${chosenName}". Download a template from the Excel dialog to see expected columns.`,
    );
  }

  const { rows, warnings } = extractRows(chosenMatrix, chosenInfo.headerRow, chosenInfo.colMap);
  return { kind: chosenInfo.kind, sheet: chosenName, rows, warnings };
}

export function parseMultipleExcelSheets(
  buffer: Buffer,
  requestedKind: 'auto' | 'records' | 'letters' = 'auto',
  sheetNames?: string[],
): ParsedExcelImport[] {
  const wb = readWorkbook(buffer);
  const targets =
    sheetNames && sheetNames.length > 0
      ? sheetNames.filter((name) => wb.SheetNames.includes(name))
      : wb.SheetNames;

  if (targets.length === 0) {
    throw new Error('None of the selected sheets exist in the uploaded workbook.');
  }

  const results: ParsedExcelImport[] = [];
  for (const name of targets) {
    const matrix = sheetToMatrix(wb.Sheets[name]);
    const info = classifySheet(matrix, requestedKind);
    if (info.kind === 'unknown') continue;
    const { rows, warnings } = extractRows(matrix, info.headerRow, info.colMap);
    if (rows.length > 0) {
      results.push({ kind: info.kind, sheet: name, rows, warnings });
    }
  }

  if (results.length === 0) {
    throw new Error(
      'No recognizable Records or Letters sheets with data were found. Download a template to check the expected column headers.',
    );
  }
  return results;
}
