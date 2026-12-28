import { Router } from 'express';
import { LETTER_SHEETS } from '../config.ts';
import { generateSimplePdf } from '../pdf.ts';
import { canonicalLetterKey, normalizeStatus } from '../seed.ts';
import type { AppStore } from '../store.ts';
import type { LetterEntry } from '../types.ts';

function queryStrings(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  return arr.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean);
}

function queryBool(raw: unknown): boolean {
  return typeof raw === 'string' && ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

export function toPublicLetter(letter: LetterEntry) {
  const { search_blob: _blob, order: _order, direction_norm: _dn, ...pub } = letter;
  return { ...pub, file_id: letter.file_id ?? null };
}

export function sortLetters(items: LetterEntry[], sort: string): LetterEntry[] {
  const dated = items.filter((l) => Boolean(l.date_ad));
  const undated = items.filter((l) => !l.date_ad);
  dated.sort((a, b) =>
    sort === 'date_asc'
      ? a.date_ad.localeCompare(b.date_ad) || a.order - b.order
      : b.date_ad.localeCompare(a.date_ad) || a.order - b.order,
  );
  undated.sort((a, b) => a.order - b.order);
  return [...dated, ...undated];
}

export function buildLetterPdf(letter: LetterEntry): Buffer {
  return generateSimplePdf({
    title: letter.subject,
    subtitle: `Correspondence · ${letter.sheet} · ${letter.direction}`,
    metaLines: [
      `Letter No: ${letter.letter_no}`,
      `Date: ${letter.date_ad} AD (${letter.date_bs} BS)   |   LOT: ${letter.lot}`,
      `From: ${letter.sender}   |   To: ${letter.recipient}`,
      `Status: ${letter.status_raw || 'Unspecified'}${letter.in_response_to.length ? `   |   Ref: ${letter.in_response_to.join(', ')}` : ''}`,
    ],
    bodyLines: [
      'Dear Sir/Madam,',
      '',
      `With reference to ${letter.subject.toLowerCase()}, please find the relevant documentation for your review under ${letter.lot}.`,
      '',
      letter.remarks || 'Kindly acknowledge receipt and advise of any comments at your earliest convenience.',
      '',
      'Yours faithfully,',
      letter.sender,
      `${letter.sheet} Desk`,
    ],
    footer: `DistroBGC Correspondence Archive · ${letter.local.primary_file || letter.letter_no}`,
  });
}

function buildTrace(letters: LetterEntry[], target: LetterEntry) {
  const byKey = new Map<string, LetterEntry[]>();
  const childrenByKey = new Map<string, LetterEntry[]>();
  for (const l of letters) {
    const key = canonicalLetterKey(l.letter_no);
    if (key) byKey.set(key, [...(byKey.get(key) ?? []), l]);
    for (const ref of l.in_response_to) {
      const rKey = canonicalLetterKey(ref);
      if (rKey) childrenByKey.set(rKey, [...(childrenByKey.get(rKey) ?? []), l]);
    }
  }

  const targetKey = canonicalLetterKey(target.letter_no);
  const sameNumber = (byKey.get(targetKey) ?? []).filter((l) => l.id !== target.id);

  const ancestors = new Map<number, LetterEntry>();
  const unresolved: string[] = [];
  const seenKeys = new Set<string>([targetKey]);
  const ancQueue = [target];
  while (ancQueue.length > 0) {
    const cur = ancQueue.shift()!;
    for (const ref of cur.in_response_to) {
      const rKey = canonicalLetterKey(ref);
      if (!rKey) continue;
      const matches = byKey.get(rKey);
      if (!matches?.length) {
        if (!unresolved.includes(ref)) unresolved.push(ref);
        continue;
      }
      if (!seenKeys.has(rKey)) {
        seenKeys.add(rKey);
        for (const m of matches) {
          if (m.id !== target.id) {
            ancestors.set(m.id, m);
            ancQueue.push(m);
          }
        }
      }
    }
  }

  const descendants = new Map<number, LetterEntry>();
  const seenIds = new Set<number>([target.id]);
  const descQueue = [target];
  while (descQueue.length > 0) {
    const cur = descQueue.shift()!;
    for (const child of childrenByKey.get(canonicalLetterKey(cur.letter_no)) ?? []) {
      if (!seenIds.has(child.id)) {
        seenIds.add(child.id);
        descendants.set(child.id, child);
        descQueue.push(child);
      }
    }
  }

  const history = sortLetters(
    [...new Map([[target.id, target], ...ancestors, ...descendants, ...sameNumber.map((l) => [l.id, l] as const)]).values()],
    'date_desc',
  );

  return {
    letter: toPublicLetter(target),
    ancestors: sortLetters([...ancestors.values()], 'date_desc').map(toPublicLetter),
    descendants: sortLetters([...descendants.values()], 'date_desc').map(toPublicLetter),
    same_number: sameNumber.map(toPublicLetter),
    unresolved_refs: unresolved,
    history: history.map(toPublicLetter),
  };
}

export function createLettersRouter(store: AppStore): Router {
  const router = Router();

  router.get('/api/letters/summary', (_req, res) => {
    const byStatus: Record<string, number> = {};
    const bySheet: Record<string, number> = {};
    const byLot: Record<string, number> = {};
    let incoming = 0, outgoing = 0, pending = 0, stale = 0, withDrive = 0, withLocal = 0;

    for (const l of store.letters) {
      if (l.direction_norm === 'incoming') incoming++;
      else if (l.direction_norm === 'outgoing') outgoing++;
      if (l.pending) { pending++; if (l.is_stale) stale++; }
      if (l.drive_link) withDrive++;
      if (l.local.available) withLocal++;
      if (l.status) byStatus[l.status] = (byStatus[l.status] ?? 0) + 1;
      if (l.sheet) bySheet[l.sheet] = (bySheet[l.sheet] ?? 0) + 1;
      if (l.lot) byLot[l.lot] = (byLot[l.lot] ?? 0) + 1;
    }
    res.json({
      total: store.letters.length,
      incoming,
      outgoing,
      pending,
      stale,
      with_drive_link: withDrive,
      with_local: withLocal,
      by_status: byStatus,
      by_sheet: Object.fromEntries(LETTER_SHEETS.map((s) => [s, bySheet[s] ?? 0])),
      by_lot: byLot,
      sheets: LETTER_SHEETS,
    });
  });

  router.get('/api/letters/options', (_req, res) => {
    const seen = new Map<string, { letter_no: string; subject: string; sheet: string }>();
    for (const l of store.letters) {
      const no = l.letter_no.trim();
      if (no && !seen.has(no)) seen.set(no, { letter_no: no, subject: l.subject, sheet: l.sheet });
    }
    res.json({
      items: [...seen.values()].sort((a, b) => a.letter_no.toLowerCase().localeCompare(b.letter_no.toLowerCase())),
    });
  });

  router.get('/api/letters', (req, res) => {
    const dir = String(req.query.direction ?? '').trim().toLowerCase();
    const sheet = String(req.query.sheet ?? '');
    const status = normalizeStatus(String(req.query.status ?? ''));
    const lots =
      req.query.lots !== undefined
        ? new Set(queryStrings(req.query.lots).map((l) => l.toUpperCase()))
        : null;
    const tokens = String(req.query.text ?? '').trim().toLowerCase().split(/\s+/).filter(Boolean);
    const pendingOnly = queryBool(req.query.pending_only);
    const hasLink = queryBool(req.query.has_link);
    const hasLocal = queryBool(req.query.has_local);

    const filtered = store.letters.filter((l) => {
      if (dir && l.direction_norm !== dir) return false;
      if (sheet && l.sheet !== sheet) return false;
      if (lots && lots.size > 0 && l.lot !== 'BGC' && !lots.has(l.lot)) return false;
      if (status && l.status !== status) return false;
      if (pendingOnly && !l.pending) return false;
      if (hasLink && !l.drive_link) return false;
      if (hasLocal && !l.local.available) return false;
      if (tokens.length > 0 && !tokens.every((t) => l.search_blob.includes(t))) return false;
      return true;
    });

    const sorted = sortLetters(filtered, String(req.query.sort ?? 'date_desc'));
    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const limitRaw = req.query.limit;
    const limit =
      limitRaw !== undefined && limitRaw !== '' && Number(limitRaw) >= 1
        ? Math.floor(Number(limitRaw))
        : null;
    const page = limit === null ? sorted.slice(offset) : sorted.slice(offset, offset + limit);
    res.json({ items: page.map(toPublicLetter), total: sorted.length, offset, limit });
  });

  router.post('/api/letters', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!String(body.letter_no ?? '').trim() && !String(body.subject ?? '').trim()) {
      res.status(400).json({ detail: 'Provide at least a letter number or subject.' });
      return;
    }
    res.status(201).json(toPublicLetter(store.createLetter(body)));
  });

  router.get('/api/letters/:id', (req, res) => {
    const letter = store.findLetter(Number(req.params.id));
    if (!letter) { res.status(404).json({ detail: 'Letter not found.' }); return; }
    res.json(toPublicLetter(letter));
  });

  router.patch('/api/letters/:id', (req, res) => {
    const updated = store.updateLetter(Number(req.params.id), (req.body ?? {}) as Record<string, unknown>);
    if (!updated) { res.status(404).json({ detail: 'Letter not found.' }); return; }
    res.json(toPublicLetter(updated));
  });

  router.delete('/api/letters/:id', (req, res) => {
    if (!store.deleteLetter(Number(req.params.id))) {
      res.status(404).json({ detail: 'Letter not found.' });
      return;
    }
    res.json({ deleted: true });
  });

  router.get('/api/letters/:id/trace', (req, res) => {
    const letter = store.findLetter(Number(req.params.id));
    if (!letter) { res.status(404).json({ detail: 'Letter not found.' }); return; }
    res.json(buildTrace(store.letters, letter));
  });

  router.get('/api/letters/:id/local', (req, res) => {
    const letter = store.findLetter(Number(req.params.id));
    if (!letter) { res.status(404).json({ detail: 'Letter not found.' }); return; }
    res.json({
      kind: letter.local.kind,
      label: letter.local.label,
      primary_file: letter.local.primary_file,
      view_url: letter.local.view_url,
      download_url: letter.local.download_url,
      files: letter.local.available
        ? [{ name: letter.local.primary_file, size: 48_200, view_url: letter.local.view_url, download_url: letter.local.download_url }]
        : [],
    });
  });

  const servePdf = (req: import('express').Request, res: import('express').Response, isBundle: boolean) => {
    const letter = store.findLetter(Number(req.params.id));
    if (!letter || !letter.local.available) {
      res.status(404).json({ detail: 'No local letter file is available.' });
      return;
    }
    const embed = queryBool(req.query.embed);
    const inline = isBundle ? queryBool(req.query.inline) : !queryBool(req.query.download);
    const pdf = buildLetterPdf(letter);
    res.setHeader('Content-Length', String(pdf.length));
    if (embed) {
      res.setHeader('Content-Type', 'application/octet-stream');
      res.setHeader('Cache-Control', 'no-store');
    } else {
      res.setHeader('Content-Type', 'application/pdf');
      res.setHeader('Content-Disposition', `${inline ? 'inline' : 'attachment'}; filename="${letter.local.primary_file}"`);
    }
    if (req.method === 'HEAD') { res.status(200).end(); return; }
    res.send(pdf);
  };

  router.all('/api/letters/:id/local/view', (req, res) => servePdf(req, res, false));
  router.get('/api/letters/:id/local/file', (req, res) => servePdf(req, res, true));

  return router;
}
