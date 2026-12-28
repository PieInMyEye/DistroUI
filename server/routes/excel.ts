import path from 'node:path';
import { Router } from 'express';
import JSZip from 'jszip';
import multer from 'multer';
import { ALLOWED_EXCEL_EXTS, MAX_UPLOAD_BYTES } from '../config.ts';
import {
  buildTemplateBuffer,
  buildWorkbookBuffer,
  inspectExcelBuffer,
  parseMultipleExcelSheets,
} from '../excel.ts';
import type { AppStore } from '../store.ts';
import { buildFilePreviewBytes } from './files.ts';
import { buildLetterPdf } from './letters.ts';

const XLSX_MIME = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
const ALLOWED_EXCEL_MIMES = new Set([
  XLSX_MIME,
  'application/vnd.ms-excel',
  'application/vnd.ms-excel.sheet.macroenabled.12',
  'text/csv',
  'application/csv',
]);

const upload = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES },
  fileFilter: (_req, file, cb) => {
    const ext = path.extname(file.originalname || '').toLowerCase();
    const mime = (file.mimetype || '').toLowerCase();
    if (!ALLOWED_EXCEL_EXTS.has(ext) && !ALLOWED_EXCEL_MIMES.has(mime)) {
      cb(new Error('Only .xlsx, .xlsm, .xls, and .csv files are allowed.'));
      return;
    }
    cb(null, true);
  },
});

function parseKindParam(raw: unknown): 'auto' | 'records' | 'letters' {
  const val = String(raw ?? 'auto').toLowerCase();
  return val === 'records' || val === 'letters' ? val : 'auto';
}

function parseSheetsParam(raw: unknown): string[] | undefined {
  if (Array.isArray(raw)) {
    const names = raw.map((item) => String(item).trim()).filter(Boolean);
    return names.length > 0 ? names : undefined;
  }
  if (typeof raw !== 'string' || !raw.trim()) return undefined;
  const trimmed = raw.trim();
  if (trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      if (Array.isArray(parsed)) {
        const names = parsed.map((item) => String(item).trim()).filter(Boolean);
        return names.length > 0 ? names : undefined;
      }
    } catch {
      /* fall back to single sheet name */
    }
  }
  return trimmed
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

export function createExcelRouter(store: AppStore): Router {
  const router = Router();

  // Real .xlsx workbook export for full workspace or one scope
  router.get('/api/excel/export', (req, res) => {
    const scope = String(req.query.scope ?? 'all').toLowerCase();
    const buffer = buildWorkbookBuffer({
      records: scope === 'all' || scope === 'records' ? store.records : undefined,
      letters: scope === 'all' || scope === 'letters' ? store.letters : undefined,
      files: scope === 'all' || scope === 'files' ? store.files : undefined,
    });
    const filename = `distrobgc-${scope}-${new Date().toISOString().slice(0, 10)}.xlsx`;
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="${filename}"`);
    res.send(buffer);
  });

  // Download clean blank import template (.xlsx)
  router.get('/api/excel/template', (req, res) => {
    const kind = String(req.query.kind ?? 'records').toLowerCase() === 'letters' ? 'letters' : 'records';
    const buffer = buildTemplateBuffer(kind);
    res.setHeader('Content-Type', XLSX_MIME);
    res.setHeader('Content-Disposition', `attachment; filename="distrobgc-${kind}-template.xlsx"`);
    res.send(buffer);
  });

  // Inspect sheets, detected datasets, row counts, and sample rows before importing
  router.post('/api/excel/preview', (req, res) => {
    upload.single('file')(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        const msg = uploadErr instanceof Error ? uploadErr.message : 'Upload failed.';
        res.status(400).json({ detail: msg });
        return;
      }
      if (!req.file?.buffer) {
        res.status(400).json({ detail: 'Attach a spreadsheet file under the "file" field.' });
        return;
      }
      try {
        const reqKind = parseKindParam(req.body?.kind ?? req.query.kind);
        const preview = inspectExcelBuffer(req.file.buffer, reqKind);
        res.json({
          filename: req.file.originalname || 'workbook.xlsx',
          size: req.file.size,
          ...preview,
        });
      } catch (err) {
        res.status(400).json({ detail: err instanceof Error ? err.message : 'Could not inspect workbook.' });
      }
    });
  });

  // Real Excel (.xlsx/.xlsm/.xls/.csv) import -> merge or replace store + rebuild search index
  router.post('/api/excel/import', (req, res) => {
    upload.single('file')(req, res, (uploadErr: unknown) => {
      if (uploadErr) {
        const msg = uploadErr instanceof Error ? uploadErr.message : 'Upload failed.';
        res.status(400).json({ detail: msg });
        return;
      }
      if (!req.file?.buffer) {
        res.status(400).json({ detail: 'Attach a spreadsheet file under the "file" field.' });
        return;
      }
      try {
        const reqKind = parseKindParam(req.body?.kind ?? req.query.kind);
        const mode: 'merge' | 'replace' =
          String(req.body?.mode ?? req.query.mode ?? 'merge').toLowerCase() === 'replace'
            ? 'replace'
            : 'merge';
        const requestedSheets =
          parseSheetsParam(req.body?.sheets) ??
          parseSheetsParam(req.body?.sheet);

        const parsedSheets = parseMultipleExcelSheets(req.file.buffer, reqKind, requestedSheets);
        const replacedKinds = new Set<'records' | 'letters'>();
        const sheetResults: {
          sheet: string;
          kind: 'records' | 'letters';
          imported: number;
          updated: number;
          skipped: number;
        }[] = [];
        const warnings: string[] = [];
        let totalImported = 0;
        let totalUpdated = 0;
        let totalSkipped = 0;

        for (const parsed of parsedSheets) {
          const effectiveMode =
            mode === 'replace' && !replacedKinds.has(parsed.kind) ? 'replace' : 'merge';
          if (effectiveMode === 'replace') replacedKinds.add(parsed.kind);
          const result = store.applyExcelImport(parsed.kind, parsed.rows, effectiveMode);
          sheetResults.push({ sheet: parsed.sheet, kind: parsed.kind, ...result });
          totalImported += result.imported;
          totalUpdated += result.updated;
          totalSkipped += result.skipped;
          warnings.push(...parsed.warnings);
        }

        const primary = sheetResults[0];
        res.json({
          kind: primary.kind,
          sheet: sheetResults.map((s) => s.sheet).join(', '),
          mode,
          imported: totalImported,
          updated: totalUpdated,
          skipped: totalSkipped,
          sheets: sheetResults,
          warnings,
          totals: {
            records: store.records.length,
            letters: store.letters.length,
            files: store.files.length,
          },
        });
      } catch (err) {
        res.status(400).json({ detail: err instanceof Error ? err.message : 'Could not parse workbook.' });
      }
    });
  });

  // Selection basket export — now writes a genuine .xlsx workbook!
  router.post('/api/export/selection', async (req, res) => {
    try {
      const body = (req.body ?? {}) as {
        record_ids?: number[];
        letter_ids?: number[];
        file_ids?: number[];
        include_excel?: boolean;
        include_local_files?: boolean;
        include_drive_links?: boolean;
      };
      const recordIds = Array.isArray(body.record_ids) ? [...new Set(body.record_ids)] : [];
      const letterIds = Array.isArray(body.letter_ids) ? [...new Set(body.letter_ids)] : [];
      const fileIds = Array.isArray(body.file_ids) ? [...new Set(body.file_ids)] : [];
      const includeExcel = Boolean(body.include_excel);
      const includeLocal = Boolean(body.include_local_files);
      const includeLinks = Boolean(body.include_drive_links);

      if (!includeExcel && !includeLocal && !includeLinks) {
        res.status(400).json({ detail: 'Select at least one export part.' });
        return;
      }
      if (recordIds.length === 0 && letterIds.length === 0 && fileIds.length === 0) {
        res.status(400).json({ detail: 'Select at least one record, letter or file first.' });
        return;
      }

      const records = recordIds.map((id) => store.findRecord(id)).filter((r): r is NonNullable<typeof r> => Boolean(r));
      const letters = letterIds.map((id) => store.findLetter(id)).filter((l): l is NonNullable<typeof l> => Boolean(l));
      const files = fileIds.map((id) => store.findFile(id)).filter((f): f is NonNullable<typeof f> => Boolean(f));

      const parts: { name: string; content: Buffer; mime: string }[] = [];
      if (includeExcel) {
        parts.push({
          name: 'selection.xlsx',
          content: buildWorkbookBuffer({ records, letters, files }),
          mime: XLSX_MIME,
        });
      }
      if (includeLinks) {
        const lines: string[] = [];
        for (const r of records) {
          if (r.gdrive_dis) lines.push(`${r.file_no} (Dis): ${r.gdrive_dis}`);
          if (r.gdrive_approved) lines.push(`${r.file_no} (Approved): ${r.gdrive_approved}`);
        }
        for (const l of letters) if (l.drive_link) lines.push(`${l.letter_no}: ${l.drive_link}`);
        for (const f of files) if (f.drive_url) lines.push(`${f.name}: ${f.drive_url}`);
        parts.push({
          name: 'drive_links.txt',
          content: Buffer.from(lines.join('\n') || 'No Google Drive links in selection.\n', 'utf-8'),
          mime: 'text/plain; charset=utf-8',
        });
      }

      if (parts.length === 1 && !includeLocal) {
        res.setHeader('Content-Type', parts[0].mime);
        res.setHeader('Content-Disposition', `attachment; filename="${parts[0].name}"`);
        res.send(parts[0].content);
        return;
      }

      const zip = new JSZip();
      for (const p of parts) zip.file(p.name, p.content);
      if (includeLocal) {
        const dir = zip.folder('files');
        for (const f of files) dir?.file(f.name, buildFilePreviewBytes(store, f).buffer);
        for (const l of letters) if (l.local.available) dir?.file(l.local.primary_file, buildLetterPdf(l));
      }
      const zipBuffer = await zip.generateAsync({ type: 'nodebuffer' });
      res.setHeader('Content-Type', 'application/zip');
      res.setHeader('Content-Disposition', 'attachment; filename="distrobgc-selection.zip"');
      res.send(zipBuffer);
    } catch (err) {
      res.status(500).json({ detail: err instanceof Error ? err.message : 'Export failed.' });
    }
  });

  return router;
}
