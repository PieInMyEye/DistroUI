import { Router } from 'express';
import type { Request, Response } from 'express';
import { CATEGORIES, COLUMNS, LETTER_SHEETS, PENDING_TIERS, STALE_DAYS } from '../config.ts';
import type { AppStore } from '../store.ts';
import { normalizeStatus } from '../seed.ts';
import type { RecordEntry } from '../types.ts';

function queryStrings(raw: unknown): string[] {
  if (raw === undefined || raw === null) return [];
  const arr = Array.isArray(raw) ? raw : [raw];
  return arr.flatMap((v) => String(v).split(',')).map((s) => s.trim()).filter(Boolean);
}

function queryBool(raw: unknown): boolean {
  return typeof raw === 'string' && ['1', 'true', 'yes', 'on'].includes(raw.trim().toLowerCase());
}

export function toPublicRecord(rec: RecordEntry) {
  const { search_blob: _blob, ...pub } = rec;
  return pub;
}

export function createRecordsRouter(store: AppStore): Router {
  const router = Router();

  const health = (_req: Request, res: Response) => res.json({ status: 'ok' });
  router.get('/api/health', health);
  router.get('/health', health);

  router.get('/api/meta', (_req: Request, res: Response) => {
    res.json({
      categories: CATEGORIES,
      columns: COLUMNS,
      stale_days: STALE_DAYS,
      pending_tiers: PENDING_TIERS,
      outlook_available: false,
      letters_sheets: LETTER_SHEETS,
      version: '2.0',
    });
  });

  const statusPayload = () => ({
    loaded: true,
    loading: false,
    total: store.records.length,
    failed_sources: [],
    errors: [],
    loaded_at: store.loadedAt,
    letters_total: store.letters.length,
    letters_failed: false,
    letters_loaded: true,
  });

  router.get('/api/status', (_req, res) => res.json(statusPayload()));
  router.post('/api/refresh', (_req, res) => {
    store.loadedAt = new Date().toISOString();
    store.rebuildIndex();
    store.broadcast('data_loaded');
    res.json(statusPayload());
  });

  router.get('/api/status-options', (req, res) => {
    const cfgRaw = req.query.cfg_index;
    const cfgIndex = cfgRaw !== undefined && cfgRaw !== '' ? Number(cfgRaw) : undefined;
    const statuses = new Set<string>();
    for (const r of store.records) {
      if (cfgIndex !== undefined && !Number.isNaN(cfgIndex) && r.cfg_index !== cfgIndex) continue;
      if (r.status) statuses.add(r.status);
    }
    res.json({ statuses: [...statuses].sort() });
  });

  router.get('/api/records', (req, res) => {
    const cfgRaw = req.query.cfg_index;
    const cfgIndex =
      cfgRaw !== undefined && cfgRaw !== '' && !Number.isNaN(Number(cfgRaw))
        ? Number(cfgRaw)
        : undefined;
    const statusRaw = String(req.query.status ?? 'all');
    const wantedStatus = statusRaw !== 'all' ? normalizeStatus(statusRaw) : '';
    const wantedLots =
      req.query.lots !== undefined
        ? new Set(queryStrings(req.query.lots).map((l) => l.toUpperCase()))
        : null;
    const textTokens = String(req.query.text ?? '')
      .trim()
      .toLowerCase()
      .split(/\s+/)
      .filter(Boolean);
    const pendingOnly = queryBool(req.query.pending_only);
    const hasLink = queryBool(req.query.has_link);

    const matched = store.records.filter((r) => {
      if (cfgIndex !== undefined && r.cfg_index !== cfgIndex) return false;
      if (wantedStatus && r.status !== wantedStatus) return false;
      if (wantedLots && !wantedLots.has(r.lot.toUpperCase())) return false;
      if (pendingOnly && r.status !== 'pending') return false;
      if (hasLink && !r.gdrive_dis && !r.gdrive_approved) return false;
      if (textTokens.length > 0 && !textTokens.every((t) => r.search_blob.includes(t))) return false;
      return true;
    });

    const offset = Math.max(0, Number(req.query.offset ?? 0) || 0);
    const limitRaw = req.query.limit;
    const limit =
      limitRaw !== undefined && limitRaw !== '' && Number(limitRaw) >= 1
        ? Math.floor(Number(limitRaw))
        : null;
    const page = limit === null ? matched.slice(offset) : matched.slice(offset, offset + limit);
    res.json({ items: page.map(toPublicRecord), total: matched.length, offset, limit });
  });

  router.post('/api/records', (req, res) => {
    const body = (req.body ?? {}) as Record<string, unknown>;
    if (!String(body.description ?? '').trim() && !String(body.file_no ?? '').trim()) {
      res.status(400).json({ detail: 'Provide at least a description or file number.' });
      return;
    }
    const created = store.createRecord(body);
    res.status(201).json(toPublicRecord(created));
  });

  router.get('/api/records/:id', (req, res) => {
    const rec = store.findRecord(Number(req.params.id));
    if (!rec) {
      res.status(404).json({ detail: `No record with id ${req.params.id}.` });
      return;
    }
    res.json(toPublicRecord(rec));
  });

  router.patch('/api/records/:id', (req, res) => {
    const updated = store.updateRecord(Number(req.params.id), (req.body ?? {}) as Record<string, unknown>);
    if (!updated) {
      res.status(404).json({ detail: `No record with id ${req.params.id}.` });
      return;
    }
    res.json(toPublicRecord(updated));
  });

  router.delete('/api/records/:id', (req, res) => {
    if (!store.deleteRecord(Number(req.params.id))) {
      res.status(404).json({ detail: `No record with id ${req.params.id}.` });
      return;
    }
    res.json({ deleted: true });
  });

  router.get('/api/pending/summary', (_req, res) => {
    let pending = 0;
    let stale = 0;
    const byCategory: Record<string, number> = {};
    const staleByCategory: Record<string, number> = {};
    for (const r of store.records) {
      if (r.status !== 'pending') continue;
      pending++;
      const k = String(r.cfg_index);
      byCategory[k] = (byCategory[k] ?? 0) + 1;
      if (r.is_stale) {
        stale++;
        staleByCategory[k] = (staleByCategory[k] ?? 0) + 1;
      }
    }
    let lettersPending = 0;
    let lettersStale = 0;
    for (const l of store.letters) {
      if (!l.pending) continue;
      lettersPending++;
      if (l.is_stale) lettersStale++;
    }
    res.json({
      pending,
      stale,
      letters_pending: lettersPending,
      letters_stale: lettersStale,
      by_category: byCategory,
      stale_by_category: staleByCategory,
    });
  });

  router.get('/api/dashboard', (_req, res) => {
    const categories = CATEGORIES.map((c) => ({
      index: c.index,
      display_name: c.display_name,
      total: 0,
      pending: 0,
      stale: 0,
      with_dis_link: 0,
      with_approved_link: 0,
      with_local: 0,
      lot1: 0,
      lot2: 0,
    }));
    const byStatus: Record<string, number> = {};
    const receivedCounts = new Map<string, number>();
    const bounds = [
      { label: '0-7d', max: 7 },
      { label: '8-14d', max: 14 },
      { label: '15-30d', max: 30 },
      { label: '31-60d', max: 60 },
      { label: '60d+', max: Infinity },
    ];
    const buckets = new Map<string, number>(bounds.map((b) => [b.label, 0]));
    const pendingList: RecordEntry[] = [];
    let pending = 0;
    let stale = 0;
    let withDis = 0;
    let withApproved = 0;
    let withLocal = 0;

    for (const r of store.records) {
      if (r.status) byStatus[r.status] = (byStatus[r.status] ?? 0) + 1;
      const isPending = r.status === 'pending';
      if (isPending) pending++;
      if (r.is_stale) stale++;
      if (r.gdrive_dis) withDis++;
      if (r.gdrive_approved) withApproved++;
      if (r.local.available) withLocal++;
      if (/^\d{4}-\d{2}/.test(r.receive_date)) {
        const ym = r.receive_date.slice(0, 7);
        receivedCounts.set(ym, (receivedCounts.get(ym) ?? 0) + 1);
      }
      if (isPending) {
        pendingList.push(r);
        if (r.pending_days >= 0) {
          const b = bounds.find((x) => r.pending_days <= x.max)!;
          buckets.set(b.label, (buckets.get(b.label) ?? 0) + 1);
        }
      }
      const cat = categories[r.cfg_index];
      if (cat) {
        cat.total++;
        if (isPending) cat.pending++;
        if (r.is_stale) cat.stale++;
        if (r.gdrive_dis) cat.with_dis_link++;
        if (r.gdrive_approved) cat.with_approved_link++;
        if (r.local.available) cat.with_local++;
        if (r.lot === 'LOT-1') cat.lot1++;
        else if (r.lot === 'LOT-2') cat.lot2++;
      }
    }

    pendingList.sort((a, b) => b.pending_days - a.pending_days || a.id - b.id);
    const fileMonths = new Map<string, number>();
    for (const f of store.files) {
      const ym = new Date(f.modified * 1000).toISOString().slice(0, 7);
      fileMonths.set(ym, (fileMonths.get(ym) ?? 0) + 1);
    }

    const toTrend = (counts: Map<string, number>) => {
      const newest = counts.size > 0 ? [...counts.keys()].sort().at(-1)! : '2026-12';
      const ey = Number(newest.slice(0, 4));
      const em = Number(newest.slice(5, 7));
      return Array.from({ length: 12 }, (_, i) => {
        const total = ey * 12 + (em - 1) + (i - 11);
        const label = `${Math.floor(total / 12)}-${String((total % 12) + 1).padStart(2, '0')}`;
        return { label, count: counts.get(label) ?? 0 };
      });
    };

    res.json({
      total: store.records.length,
      pending,
      stale,
      with_dis_link: withDis,
      with_approved_link: withApproved,
      with_local: withLocal,
      by_status: byStatus,
      categories,
      top_stale: pendingList.slice(0, 10).map((r) => ({
        id: r.id,
        description: r.description,
        file_no: r.file_no,
        rev: r.rev,
        category: r.category,
        cfg_index: r.cfg_index,
        lot: r.lot,
        pending_days: r.pending_days,
      })),
      received_trend: toTrend(receivedCounts),
      files_trend: toTrend(fileMonths),
      pending_buckets: bounds.map((b) => ({ label: b.label, count: buckets.get(b.label) ?? 0 })),
    });
  });

  return router;
}
