/**
 * Centralized in-memory data store with automatic search-index rebuilds,
 * CRUD mutations for records & letters, Excel import merge/replace, and SSE fan-out.
 */

import type { Response } from 'express';
import { bsFromIsoAd } from './bs_calendar.ts';
import { CATEGORIES, STALE_DAYS } from './config.ts';
import { SearchEngine } from './search.ts';
import {
  badgeForDays,
  buildSeededStore,
  computePendingDays,
  normalizeStatus,
} from './seed.ts';
import type {
  IndexedFileEntry,
  LetterEntry,
  LetterSearchDoc,
  RecordEntry,
} from './types.ts';

export function buildRecordBlob(r: Partial<RecordEntry>): string {
  return [
    r.sn,
    r.description,
    r.rev,
    r.file_no,
    r.request_no,
    r.engineer_comments,
    r.action_status,
    r.categories,
    r.sub_categories,
    r.action_assign_to,
    r.info_given_to,
    r.file_currently_at,
    r.filters,
    r.category,
    r.sheet,
    r.lot,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

export function buildLetterBlob(l: Partial<LetterEntry>): string {
  return [
    l.letter_no,
    l.subject,
    l.direction,
    l.lot,
    l.lot_raw,
    l.date_ad,
    l.date_bs,
    l.sender,
    l.recipient,
    (l.in_response_to ?? []).join(' '),
    l.status_raw,
    l.sheet,
    l.remarks,
    l.local?.primary_file,
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

function safeDriveUrl(raw: unknown): string {
  const s = String(raw ?? '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    if ((u.protocol === 'https:' || u.protocol === 'http:') && u.hostname === 'drive.google.com') {
      return u.toString();
    }
  } catch {
    return '';
  }
  return '';
}

function normalizeLot(raw: string): string {
  const s = raw.trim().toUpperCase();
  if (s === '1' || s === 'L1' || s === 'LOT1' || s === 'LOT-1' || s === 'LOT 1') return 'LOT-1';
  if (s === '2' || s === 'L2' || s === 'LOT2' || s === 'LOT-2' || s === 'LOT 2') return 'LOT-2';
  return s || 'LOT-1';
}

function categoryIndexFor(name: string, fileNo: string): number {
  const lower = name.toLowerCase();
  if (lower.includes('document') || lower.includes('tod')) return 1;
  if (lower.includes('material') || lower.includes('mar')) return 2;
  if (lower.includes('drawing') || lower.includes('drw')) return 0;
  const f = fileNo.toUpperCase();
  if (f.includes('/DOC/') || f.includes('TOD')) return 1;
  if (f.includes('/MAT/') || f.includes('MAR')) return 2;
  return 0;
}

export class AppStore {
  records: RecordEntry[] = [];
  letters: LetterEntry[] = [];
  files: IndexedFileEntry[] = [];
  letterDocs: LetterSearchDoc[] = [];
  loadedAt = new Date().toISOString();
  readonly searchEngine = new SearchEngine();
  private sseClients = new Set<Response>();

  constructor() {
    this.resetToSeed();
  }

  resetToSeed(): void {
    const seeded = buildSeededStore();
    this.records = seeded.records;
    this.letters = seeded.letters;
    this.files = seeded.files;
    this.letterDocs = seeded.letterDocs;
    this.loadedAt = new Date().toISOString();
    this.rebuildIndex();
  }

  rebuildIndex(): void {
    this.searchEngine.rebuild(this.records, this.letters, this.files, this.letterDocs);
  }

  addSseClient(res: Response): void {
    this.sseClients.add(res);
  }

  removeSseClient(res: Response): void {
    this.sseClients.delete(res);
  }

  broadcast(type: string, payload: Record<string, unknown> = {}): void {
    const message = `event: ${type}\ndata: ${JSON.stringify({ type, ...payload })}\n\n`;
    for (const res of this.sseClients) {
      try {
        res.write(message);
      } catch {
        this.sseClients.delete(res);
      }
    }
  }

  private nextRecordId(): number {
    return this.records.reduce((max, r) => Math.max(max, r.id), -1) + 1;
  }

  private nextLetterId(): number {
    return this.letters.reduce((max, l) => Math.max(max, l.id), -1) + 1;
  }

  findRecord(id: number): RecordEntry | undefined {
    return this.records.find((r) => r.id === id);
  }

  findLetter(id: number): LetterEntry | undefined {
    return this.letters.find((l) => l.id === id);
  }

  findFile(id: number): IndexedFileEntry | undefined {
    return this.files.find((f) => f.id === id);
  }

  createRecord(input: Record<string, unknown>, emit = true): RecordEntry {
    const id = this.nextRecordId();
    const fileNo = String(input.file_no ?? '').trim();
    const catName = String(input.category ?? input.categories ?? '').trim();
    const cfgIndex =
      typeof input.cfg_index === 'number' && input.cfg_index >= 0 && input.cfg_index < CATEGORIES.length
        ? input.cfg_index
        : categoryIndexFor(catName, fileNo);
    const cat = CATEGORIES[cfgIndex];
    const lot = normalizeLot(String(input.lot ?? 'LOT-1'));
    const statusRaw = String(input.action_status ?? input.status ?? 'Pending').trim();
    const statusNorm = normalizeStatus(statusRaw);
    const pendingSince = String(input.pending_since ?? (statusNorm === 'pending' ? new Date().toISOString().slice(0, 10) : '')).trim();
    const days = computePendingDays(pendingSince);

    const rec: RecordEntry = {
      id,
      sn: String(input.sn ?? this.records.length + 1).trim(),
      description: String(input.description ?? '').trim(),
      rev: String(input.rev ?? 'Rev.0').trim(),
      file_no: fileNo,
      request_no: String(input.request_no ?? '').trim(),
      receive_date: String(input.receive_date ?? new Date().toISOString().slice(0, 10)).trim(),
      engineer_comments: String(input.engineer_comments ?? '').trim(),
      action_status: statusRaw,
      gdrive_dis: safeDriveUrl(input.gdrive_dis),
      gdrive_approved: safeDriveUrl(input.gdrive_approved),
      categories: String(input.categories ?? '').trim(),
      sub_categories: String(input.sub_categories ?? '').trim(),
      action_assign_to: String(input.action_assign_to ?? '').trim(),
      info_given_to: String(input.info_given_to ?? '').trim(),
      file_currently_at: String(input.file_currently_at ?? '').trim(),
      action_taken_date: String(input.action_taken_date ?? '').trim(),
      pending_since: pendingSince,
      filters: String(input.filters ?? '').trim(),
      category: cat.display_name,
      sheet: String(input.sheet ?? (lot === 'LOT-2' ? cat.sheet2 : cat.sheet1)).trim(),
      cfg_index: cfgIndex,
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
      search_blob: '',
    };
    rec.search_blob = buildRecordBlob(rec);
    this.records.push(rec);
    if (emit) {
      this.loadedAt = new Date().toISOString();
      this.rebuildIndex();
      this.broadcast('data_loaded');
    }
    return rec;
  }

  updateRecord(id: number, patch: Record<string, unknown>, emit = true): RecordEntry | null {
    const rec = this.findRecord(id);
    if (!rec) return null;

    const textFields = [
      'description',
      'rev',
      'file_no',
      'request_no',
      'receive_date',
      'engineer_comments',
      'categories',
      'sub_categories',
      'action_assign_to',
      'info_given_to',
      'file_currently_at',
      'action_taken_date',
      'pending_since',
      'filters',
      'sheet',
    ] as const;

    for (const field of textFields) {
      if (field in patch) rec[field] = String(patch[field] ?? '').trim();
    }
    if ('action_status' in patch || 'status' in patch) {
      rec.action_status = String(patch.action_status ?? patch.status ?? '').trim();
      rec.status = normalizeStatus(rec.action_status);
    }
    if ('lot' in patch) rec.lot = normalizeLot(String(patch.lot ?? ''));
    if ('gdrive_dis' in patch) rec.gdrive_dis = safeDriveUrl(patch.gdrive_dis);
    if ('gdrive_approved' in patch) rec.gdrive_approved = safeDriveUrl(patch.gdrive_approved);
    if ('cfg_index' in patch && typeof patch.cfg_index === 'number' && CATEGORIES[patch.cfg_index]) {
      rec.cfg_index = patch.cfg_index;
      rec.category = CATEGORIES[patch.cfg_index].display_name;
    }

    rec.pending_days = computePendingDays(rec.pending_since);
    rec.is_stale = rec.pending_days >= STALE_DAYS;
    rec.pending_badge = badgeForDays(rec.pending_days);
    rec.search_blob = buildRecordBlob(rec);

    if (emit) {
      this.loadedAt = new Date().toISOString();
      this.rebuildIndex();
      this.broadcast('data_loaded');
    }
    return rec;
  }

  deleteRecord(id: number): boolean {
    const idx = this.records.findIndex((r) => r.id === id);
    if (idx < 0) return false;
    this.records.splice(idx, 1);
    this.loadedAt = new Date().toISOString();
    this.rebuildIndex();
    this.broadcast('data_loaded');
    return true;
  }

  createLetter(input: Record<string, unknown>, emit = true): LetterEntry {
    const id = this.nextLetterId();
    const dateAd = String(input.date_ad ?? new Date().toISOString().slice(0, 10)).trim();
    const dateBs = String(input.date_bs ?? '').trim() || bsFromIsoAd(dateAd);
    const direction = String(input.direction ?? 'Incoming').trim();
    const statusRaw = String(input.status ?? '').trim();
    const statusNorm = normalizeStatus(statusRaw);
    const pending = statusNorm === 'pending' || statusNorm === '';
    const lotRaw = String(input.lot ?? 'LOT-1').trim();
    const lot = normalizeLot(lotRaw);
    const refsRaw = input.in_response_to;
    const refs = Array.isArray(refsRaw)
      ? refsRaw.map(String).map((s) => s.trim()).filter(Boolean)
      : String(refsRaw ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);
    const tagsRaw = input.tags;
    const tags = Array.isArray(tagsRaw)
      ? tagsRaw.map(String).map((s) => s.trim()).filter(Boolean)
      : String(tagsRaw ?? '')
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean);

    const letter: LetterEntry = {
      id,
      sn: String(input.sn ?? this.letters.length + 1).trim(),
      direction,
      direction_norm: direction.toLowerCase(),
      letter_no: String(input.letter_no ?? '').trim(),
      subject: String(input.subject ?? '').trim(),
      tags: tags.length > 0 ? tags : ['RE'],
      lot,
      lot_raw: lotRaw || lot,
      date_ad: dateAd,
      date_bs: dateBs,
      date_source: input.date_bs ? 'bs' : 'ad',
      sender: String(input.sender ?? '').trim(),
      recipient: String(input.recipient ?? '').trim(),
      cc: String(input.cc ?? '').trim(),
      in_response_to: refs,
      status: statusNorm,
      status_raw: statusRaw,
      remarks: String(input.remarks ?? '').trim(),
      sheet: String(input.sheet ?? (direction.toLowerCase() === 'outgoing' ? 'ALL-OUT' : 'IN-LOT1')).trim(),
      row_number: id + 2,
      drive_link: safeDriveUrl(input.link ?? input.drive_link),
      drive_file_name: '',
      pending,
      pending_days: pending ? 0 : -1,
      is_stale: false,
      pending_badge: badgeForDays(pending ? 0 : -1),
      local: {
        available: false,
        kind: 'none',
        label: '',
        primary_file: '',
        view_url: '',
        download_url: '',
        browse_url: '',
      },
      order: id,
      file_id: null,
      search_blob: '',
    };
    letter.search_blob = buildLetterBlob(letter);
    this.letters.push(letter);
    if (emit) {
      this.loadedAt = new Date().toISOString();
      this.rebuildIndex();
      this.broadcast('data_loaded');
    }
    return letter;
  }

  updateLetter(id: number, patch: Record<string, unknown>, emit = true): LetterEntry | null {
    const letter = this.findLetter(id);
    if (!letter) return null;

    if ('subject' in patch) letter.subject = String(patch.subject ?? '').trim();
    if ('direction' in patch) {
      letter.direction = String(patch.direction ?? '').trim();
      letter.direction_norm = letter.direction.toLowerCase();
    }
    if ('letter_no' in patch) letter.letter_no = String(patch.letter_no ?? '').trim();
    if ('lot' in patch) {
      letter.lot_raw = String(patch.lot ?? '').trim();
      letter.lot = normalizeLot(letter.lot_raw);
    }
    if ('status' in patch) {
      letter.status_raw = String(patch.status ?? '').trim();
      letter.status = normalizeStatus(letter.status_raw);
      letter.pending = letter.status === 'pending' || letter.status === '';
      letter.is_stale = letter.pending && letter.pending_days >= STALE_DAYS;
      letter.pending_badge = badgeForDays(letter.pending ? Math.max(0, letter.pending_days) : -1);
    }
    if ('sender' in patch) letter.sender = String(patch.sender ?? '').trim();
    if ('recipient' in patch) letter.recipient = String(patch.recipient ?? '').trim();
    if ('cc' in patch) letter.cc = String(patch.cc ?? '').trim();
    if ('remarks' in patch) letter.remarks = String(patch.remarks ?? '').trim();
    if ('sheet' in patch) letter.sheet = String(patch.sheet ?? '').trim();
    if ('link' in patch || 'drive_link' in patch) {
      letter.drive_link = safeDriveUrl(patch.link ?? patch.drive_link);
    }
    if ('date_ad' in patch) {
      const raw = String(patch.date_ad ?? '').trim();
      letter.date_ad = raw;
      if (raw) letter.date_bs = bsFromIsoAd(raw);
    }
    if ('tags' in patch) {
      letter.tags = Array.isArray(patch.tags)
        ? patch.tags.map(String)
        : String(patch.tags ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    }
    if ('in_response_to' in patch) {
      letter.in_response_to = Array.isArray(patch.in_response_to)
        ? patch.in_response_to.map(String)
        : String(patch.in_response_to ?? '').split(',').map((s) => s.trim()).filter(Boolean);
    }
    letter.search_blob = buildLetterBlob(letter);

    if (emit) {
      this.loadedAt = new Date().toISOString();
      this.rebuildIndex();
      this.broadcast('data_loaded');
    }
    return letter;
  }

  deleteLetter(id: number): boolean {
    const idx = this.letters.findIndex((l) => l.id === id);
    if (idx < 0) return false;
    this.letters.splice(idx, 1);
    this.loadedAt = new Date().toISOString();
    this.rebuildIndex();
    this.broadcast('data_loaded');
    return true;
  }

  applyExcelImport(
    kind: 'records' | 'letters',
    rows: Record<string, string>[],
    mode: 'merge' | 'replace',
  ): { imported: number; updated: number; skipped: number } {
    let imported = 0;
    let updated = 0;
    let skipped = 0;

    if (kind === 'records') {
      if (mode === 'replace') this.records = [];
      const byKey = new Map<string, RecordEntry>();
      for (const r of this.records) {
        if (r.file_no) byKey.set(`${r.file_no.toLowerCase()}|${r.rev.toLowerCase()}`, r);
      }
      for (const row of rows) {
        if (!row.description && !row.file_no) {
          skipped++;
          continue;
        }
        const key = `${(row.file_no ?? '').toLowerCase()}|${(row.rev ?? '').toLowerCase()}`;
        const existing = row.file_no ? byKey.get(key) : undefined;
        if (existing) {
          this.updateRecord(existing.id, row, false);
          updated++;
        } else {
          const created = this.createRecord(row, false);
          if (created.file_no) byKey.set(key, created);
          imported++;
        }
      }
    } else {
      if (mode === 'replace') this.letters = [];
      const byNo = new Map<string, LetterEntry>();
      for (const l of this.letters) {
        if (l.letter_no) byNo.set(l.letter_no.toLowerCase(), l);
      }
      for (const row of rows) {
        if (!row.letter_no && !row.subject) {
          skipped++;
          continue;
        }
        const key = (row.letter_no ?? '').toLowerCase();
        const existing = key ? byNo.get(key) : undefined;
        if (existing) {
          this.updateLetter(existing.id, row, false);
          updated++;
        } else {
          const created = this.createLetter(row, false);
          if (created.letter_no) byNo.set(key, created);
          imported++;
        }
      }
    }

    this.loadedAt = new Date().toISOString();
    this.rebuildIndex();
    this.broadcast('data_loaded');
    return { imported, updated, skipped };
  }
}
