/**
 * Fast in-memory inverted search index across records, letters, files, and letter OCR text.
 * Supports multi-token prefix matching, exact reference boosting, and instant filtering
 * with zero external dependencies. Rebuilds in <5ms whenever data mutates.
 */

import type {
  IndexedFileEntry,
  LetterEntry,
  LetterSearchDoc,
  RecordEntry,
  UnifiedHitKind,
  UnifiedSearchHit,
} from './types.ts';

interface IndexDoc {
  key: string;
  kind: UnifiedHitKind;
  id: number;
  refLower: string;
  titleLower: string;
  blob: string;
  tokens: Set<string>;
  category: string;
  lot: string;
  hit: Omit<UnifiedSearchHit, 'score' | 'snippet'>;
  rawText: string;
}

const TOKEN_RE = /[a-z0-9]+/g;

function tokenize(text: string): string[] {
  const matches = text.toLowerCase().match(TOKEN_RE);
  return matches ?? [];
}

function buildSnippet(text: string, query: string): string {
  const flat = text.replace(/\s+/g, ' ').trim();
  if (!flat) return '';
  const q = query.trim().toLowerCase();
  if (!q) return flat.slice(0, 140) + (flat.length > 140 ? '…' : '');
  const first = tokenize(q)[0] ?? q;
  const idx = flat.toLowerCase().indexOf(first);
  if (idx < 0) return flat.slice(0, 140) + (flat.length > 140 ? '…' : '');
  const start = Math.max(0, idx - 45);
  const end = Math.min(flat.length, idx + 115);
  return (start > 0 ? '…' : '') + flat.slice(start, end) + (end < flat.length ? '…' : '');
}

export class SearchEngine {
  private docs: IndexDoc[] = [];
  private postings = new Map<string, number[]>();

  rebuild(
    records: readonly RecordEntry[],
    letters: readonly LetterEntry[],
    files: readonly IndexedFileEntry[],
    letterDocs: readonly LetterSearchDoc[],
  ): void {
    this.docs = [];
    this.postings.clear();

    const addDoc = (doc: IndexDoc) => {
      const idx = this.docs.length;
      this.docs.push(doc);
      for (const tok of doc.tokens) {
        let list = this.postings.get(tok);
        if (!list) {
          list = [];
          this.postings.set(tok, list);
        }
        list.push(idx);
      }
    };

    for (const r of records) {
      const blob = r.search_blob;
      addDoc({
        key: `record:${r.id}`,
        kind: 'record',
        id: r.id,
        refLower: r.file_no.toLowerCase(),
        titleLower: r.description.toLowerCase(),
        blob,
        tokens: new Set(tokenize(blob)),
        category: r.category,
        lot: r.lot,
        rawText: `${r.description} ${r.engineer_comments}`,
        hit: {
          kind: 'record',
          id: r.id,
          title: r.description || r.file_no,
          ref: r.file_no,
          subtitle: `${r.category} · ${r.rev || 'No rev'}`,
          category: r.category,
          lot: r.lot,
          status: r.action_status,
          date: r.receive_date,
          view_url: r.local.files[0] ? `/api/files/${r.local.files[0].id}/view` : '',
          drive_url: r.gdrive_approved || r.gdrive_dis,
          cfg_index: r.cfg_index,
        },
      });
    }

    for (const l of letters) {
      const blob = l.search_blob;
      addDoc({
        key: `letter:${l.id}`,
        kind: 'letter',
        id: l.id,
        refLower: l.letter_no.toLowerCase(),
        titleLower: l.subject.toLowerCase(),
        blob,
        tokens: new Set(tokenize(blob)),
        category: 'Letters',
        lot: l.lot,
        rawText: `${l.subject} ${l.sender} ${l.recipient} ${l.remarks}`,
        hit: {
          kind: 'letter',
          id: l.id,
          title: l.subject || l.letter_no,
          ref: l.letter_no,
          subtitle: `${l.sheet} · ${l.direction}`,
          category: 'Letters',
          lot: l.lot,
          status: l.status_raw,
          date: l.date_ad,
          view_url: l.local.view_url,
          drive_url: l.drive_link,
          letter_id: l.id,
        },
      });
    }

    for (const f of files) {
      const blob = f.search_blob;
      addDoc({
        key: `file:${f.id}`,
        kind: 'file',
        id: f.id,
        refLower: f.name.toLowerCase(),
        titleLower: f.name.toLowerCase(),
        blob,
        tokens: new Set(tokenize(blob)),
        category: f.category,
        lot: '',
        rawText: `${f.name} ${f.folder} ${f.root}`,
        hit: {
          kind: 'file',
          id: f.id,
          title: f.name,
          ref: f.rel_path,
          subtitle: `${f.category} · ${f.ext.toUpperCase()}`,
          category: f.category,
          lot: '',
          status: '',
          date: new Date(f.modified * 1000).toISOString().slice(0, 10),
          view_url: f.view_url,
          drive_url: f.drive_url,
        },
      });
    }

    for (const d of letterDocs) {
      const blob = `${d.letter_no} ${d.subject} ${d.sender} ${d.recipient} ${d.text}`.toLowerCase();
      addDoc({
        key: `ocr:${d.document_id}`,
        kind: 'ocr',
        id: d.letter_id,
        refLower: d.letter_no.toLowerCase(),
        titleLower: d.subject.toLowerCase(),
        blob,
        tokens: new Set(tokenize(blob)),
        category: 'Letters',
        lot: d.lot,
        rawText: d.text,
        hit: {
          kind: 'ocr',
          id: d.letter_id,
          title: d.subject || d.filename,
          ref: d.letter_no,
          subtitle: `${d.sheet} · Letter text (${Math.round(d.ocr_confidence * 100)}%)`,
          category: 'Letters',
          lot: d.lot,
          status: 'indexed',
          date: d.date_ad,
          view_url: `/api/letters/${d.letter_id}/local/view`,
          drive_url: d.drive_link,
          letter_id: d.letter_id,
          document_id: d.document_id,
        },
      });
    }
  }

  search(opts: {
    q: string;
    kind?: string;
    category?: string;
    lot?: string;
    limit?: number;
  }): { items: UnifiedSearchHit[]; total: number; counts: Record<string, number>; tookMs: number } {
    const start = performance.now();
    const rawQ = opts.q.trim().toLowerCase();
    const qTokens = tokenize(rawQ);
    const kindFilter = (opts.kind ?? '').trim().toLowerCase();
    const catFilter = (opts.category ?? '').trim().toLowerCase();
    const lotFilter = (opts.lot ?? '').trim().toUpperCase();
    const limit = Math.min(100, Math.max(1, opts.limit ?? 30));

    let candidates: number[];
    if (qTokens.length === 0) {
      candidates = this.docs.map((_, idx) => idx);
    } else {
      // Intersect inverted postings for the first token (supports prefix match)
      const first = qTokens[0];
      const matched = new Set<number>();
      for (const [tok, docIds] of this.postings) {
        if (tok === first || (first.length >= 2 && tok.startsWith(first))) {
          for (const id of docIds) matched.add(id);
        }
      }
      candidates = [...matched];
    }

    const scored: UnifiedSearchHit[] = [];
    const counts: Record<string, number> = { record: 0, letter: 0, file: 0, ocr: 0 };

    for (const idx of candidates) {
      const doc = this.docs[idx];
      if (kindFilter && kindFilter !== 'all' && doc.kind !== kindFilter) continue;
      if (catFilter && doc.category.toLowerCase() !== catFilter) continue;
      if (lotFilter && doc.lot.toUpperCase() !== lotFilter) continue;

      let score = 0;
      if (qTokens.length === 0) {
        score = 1;
      } else {
        let allMatched = true;
        for (const qt of qTokens) {
          if (doc.tokens.has(qt)) {
            score += 10;
          } else if (doc.blob.includes(qt)) {
            score += 5;
          } else {
            allMatched = false;
            break;
          }
        }
        if (!allMatched) continue;

        if (doc.refLower === rawQ) score += 100;
        else if (doc.refLower.includes(rawQ)) score += 45;
        if (doc.titleLower.startsWith(rawQ)) score += 35;
        else if (doc.titleLower.includes(rawQ)) score += 20;
        if (doc.kind === 'record') score += 4;
        if (doc.kind === 'letter') score += 3;
      }

      counts[doc.kind] = (counts[doc.kind] ?? 0) + 1;
      scored.push({
        ...doc.hit,
        score,
        snippet: buildSnippet(doc.rawText, rawQ),
      });
    }

    scored.sort((a, b) => b.score - a.score || b.date.localeCompare(a.date));
    return {
      items: scored.slice(0, limit),
      total: scored.length,
      counts,
      tookMs: Math.round((performance.now() - start) * 100) / 100,
    };
  }
}
