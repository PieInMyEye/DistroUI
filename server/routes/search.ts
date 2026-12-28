import { Router } from 'express';
import { renderPageSvg } from '../pdf.ts';
import type { AppStore } from '../store.ts';
import type { LetterSearchDoc } from '../types.ts';

function snippetForDoc(doc: LetterSearchDoc, query: string): string {
  const flat = doc.text.replace(/\s+/g, ' ').trim();
  const q = query.trim().toLowerCase();
  if (!q) return flat.slice(0, 180) + (flat.length > 180 ? '…' : '');
  const idx = flat.toLowerCase().indexOf(q.split(/\s+/)[0]);
  if (idx < 0) return flat.slice(0, 180) + (flat.length > 180 ? '…' : '');
  const start = Math.max(0, idx - 60);
  const end = Math.min(flat.length, idx + 140);
  return (start > 0 ? '…' : '') + flat.slice(start, end) + (end < flat.length ? '…' : '');
}

export function createSearchRouter(store: AppStore): Router {
  const router = Router();

  // Unified instant search across records, letters, files, and letter OCR text
  router.get('/api/search', (req, res) => {
    const result = store.searchEngine.search({
      q: String(req.query.q ?? ''),
      kind: String(req.query.kind ?? req.query.type ?? 'all'),
      category: String(req.query.category ?? ''),
      lot: String(req.query.lot ?? ''),
      limit: Number(req.query.limit ?? 30) || 30,
    });
    res.json(result);
  });

  router.get('/api/letter-search/status', (_req, res) => {
    const total = store.letterDocs.length;
    res.json({
      enabled: true,
      auto_index: false,
      settings_hash: 'indexed-v2',
      dpi: 250,
      min_confidence: 0.75,
      orientation_probe: true,
      force_unwarp: false,
      fallback: true,
      engines: {
        liteparse: true,
        paddleocr: false,
        paddlex: false,
        renderer: 'svg',
        pillow: false,
        ocra_name: 'OCRia-nano',
        ocra_version: '1.5.1',
        paddle_cache_home: '',
      },
      documents: total,
      indexed_documents: total,
      error_documents: 0,
      pages: total,
      error_pages: 0,
      chunks: total,
      review_open: 0,
      candidate_pdfs: total,
      letters_with_local: total,
      skipped_nonpdf: 0,
      pending_pdfs: 0,
      job: null,
      last_index: null,
    });
  });

  router.post('/api/letter-search/index', (_req, res) => {
    const now = Date.now() / 1000;
    const total = store.letterDocs.length;
    res.json({
      job_id: 'indexed-noop',
      state: 'done',
      force: false,
      force_unwarp: false,
      total,
      done: total,
      skipped: total,
      failed: 0,
      pages_indexed: total,
      current_file: '',
      started_at: now,
      finished_at: now,
      error: '',
    });
  });

  router.post('/api/letter-search/index/cancel', (_req, res) => {
    res.json({ cancelled: false });
  });

  router.get('/api/letter-search/search', (req, res) => {
    const q = String(req.query.q ?? '').trim();
    const lot = String(req.query.lot ?? '').trim().toUpperCase();
    const sheet = String(req.query.sheet ?? '').trim();
    const direction = String(req.query.direction ?? '').trim().toLowerCase();
    const minConfRaw = req.query.min_confidence;
    const minConf =
      minConfRaw !== undefined && minConfRaw !== '' && !Number.isNaN(Number(minConfRaw))
        ? Number(minConfRaw)
        : null;
    const mode = String(req.query.mode ?? 'phrase');
    const limit = Math.min(100, Math.max(1, Number(req.query.limit ?? 30) || 30));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const tokens = q.toLowerCase().split(/\s+/).filter(Boolean);

    const filtered = store.letterDocs.filter((doc) => {
      if (lot && doc.lot.toUpperCase() !== lot) return false;
      if (sheet && doc.sheet !== sheet) return false;
      if (direction && doc.direction.toLowerCase() !== direction) return false;
      if (minConf !== null && doc.ocr_confidence < minConf) return false;
      if (tokens.length > 0) {
        const hay = `${doc.letter_no} ${doc.subject} ${doc.sender} ${doc.recipient} ${doc.text}`.toLowerCase();
        if (mode === 'phrase' && !hay.includes(q.toLowerCase())) return false;
        if (mode === 'any' && !tokens.some((t) => hay.includes(t))) return false;
        if (mode === 'all' && !tokens.every((t) => hay.includes(t))) return false;
      }
      return true;
    });

    filtered.sort((a, b) => b.date_ad.localeCompare(a.date_ad) || a.document_id - b.document_id);
    const page = filtered.slice(offset, offset + limit).map((doc) => ({
      chunk_id: doc.document_id,
      document_id: doc.document_id,
      page_no: 1,
      filename: doc.filename,
      letter_no: doc.letter_no,
      subject: doc.subject,
      sender: doc.sender,
      recipient: doc.recipient,
      sheet: doc.sheet,
      direction: doc.direction,
      lot: doc.lot,
      date_ad: doc.date_ad,
      drive_link: doc.drive_link,
      ocr_engine: doc.ocr_engine,
      ocr_model: doc.ocr_model,
      ocr_confidence: doc.ocr_confidence,
      rotation: doc.rotation,
      unwarped: doc.unwarped,
      route: doc.route,
      page_status: 'indexed',
      snippet: snippetForDoc(doc, q),
      letter_id: doc.letter_id,
      view_url: `/api/letters/${doc.letter_id}/local/view`,
      image_url: `/api/letter-search/documents/${doc.document_id}/pages/1/image`,
    }));

    res.json({ items: page, total: filtered.length, offset, limit });
  });

  router.get('/api/letter-search/documents/:docId', (req, res) => {
    const doc = store.letterDocs.find((d) => d.document_id === Number(req.params.docId));
    if (!doc) { res.status(404).json({ detail: 'Document not found.' }); return; }
    res.json({
      document_id: doc.document_id,
      filename: doc.filename,
      letter_no: doc.letter_no,
      subject: doc.subject,
      sender: doc.sender,
      recipient: doc.recipient,
      sheet: doc.sheet,
      direction: doc.direction,
      lot: doc.lot,
      date_ad: doc.date_ad,
      drive_link: doc.drive_link,
      status: doc.status,
      page_count: doc.page_count,
      letter_id: doc.letter_id,
      view_url: `/api/letters/${doc.letter_id}/local/view`,
      pages: [{ page_no: 1, status: 'indexed', ocr_confidence: doc.ocr_confidence }],
    });
  });

  router.get('/api/letter-search/documents/:docId/pages/:pageNo', (req, res) => {
    const doc = store.letterDocs.find((d) => d.document_id === Number(req.params.docId));
    if (!doc || Number(req.params.pageNo) !== 1) { res.status(404).json({ detail: 'Page not found.' }); return; }
    res.json({
      document_id: doc.document_id,
      page_no: 1,
      filename: doc.filename,
      letter_no: doc.letter_no,
      width_pt: 595,
      height_pt: 842,
      rotation: doc.rotation,
      unwarped: doc.unwarped,
      route: doc.route,
      ocr_engine: doc.ocr_engine,
      ocr_model: doc.ocr_model,
      ocr_confidence: doc.ocr_confidence,
      status: 'indexed',
      text: doc.text,
      meta: { engine: doc.ocr_engine, model: doc.ocr_model },
      lines: doc.lines,
      image_url: `/api/letter-search/documents/${doc.document_id}/pages/1/image`,
      page_count: doc.page_count,
    });
  });

  router.get('/api/letter-search/documents/:docId/pages/:pageNo/image', (req, res) => {
    const doc = store.letterDocs.find((d) => d.document_id === Number(req.params.docId));
    if (!doc || Number(req.params.pageNo) !== 1) { res.status(404).json({ detail: 'Page not found.' }); return; }
    res.setHeader('Content-Type', 'image/svg+xml; charset=utf-8');
    res.send(
      renderPageSvg({
        widthPt: 595,
        heightPt: 842,
        letterNo: doc.letter_no,
        sheet: doc.sheet,
        dateAd: doc.date_ad,
        lines: doc.lines,
      }),
    );
  });

  return router;
}
