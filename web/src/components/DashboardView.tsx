import { useEffect, useState } from 'react';
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Pie,
  PieChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getDashboard, getLettersSummary } from '../api';
import type { DashboardData, LettersSummary, StaleItem } from '../types';
import { capitalize, formatDuration, shortCategoryName } from '../lib/format';
import { buildStatusColors, STATUS_PALETTE } from '../lib/dashboardColors';
import { LETTERS_SCOPE } from '../lib/pendingScope';
import { activateRowOnKeyboard } from '../lib/keyboard';
import { cn } from '../lib/utils';
import ViewSkeleton from './ViewSkeleton';
import ViewError from './ViewError';
import ColumnPicker from './ColumnPicker';
import { useColumnVisibility } from '../useColumnVisibility';
import { Button } from './ui/button';
import CollapsiblePanel from './CollapsiblePanel';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { Tabs, TabsList, TabsTrigger } from './ui/tabs';

interface DashboardViewProps {
  refreshNonce: number;
  staleDays: number;
  onViewPending: (cfgIndex: number) => void;
  onExploreCategory: (cfgIndex: number) => void;
  onInspectStale: (item: StaleItem) => void;
  onSearchStatus: (status: string) => void;
  onSearchLinked: () => void;
  onOpenFiles: () => void;
  onOpenLetters: () => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
}

function pct(part: number, total: number): number {
  return total > 0 ? Math.round((part / total) * 100) : 0;
}

function monthLabel(label: string): string {
  const [year, month] = label.split('-').map(Number);
  if (!year || !month) return label;
  const names = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
  return `${names[month - 1]} ’${String(year).slice(2)}`;
}

const TOOLTIP_STYLE = {
  background: 'var(--card)',
  border: '1px solid var(--border)',
  borderRadius: 8,
  color: 'var(--foreground)',
  fontSize: 12,
} as const;

const AXIS_TICK = { fill: 'var(--muted-foreground)', fontSize: 11 } as const;

const CHART_CARD_CLASS =
  'col-span-12 min-w-0 rounded-lg border border-border bg-card p-4 max-[880px]:col-span-12';
const WIDE_CLASS = 'col-span-8 max-[880px]:col-span-12';
const NARROW_CLASS = 'col-span-4 max-[880px]:col-span-12';
const QUEUE_COLUMNS = [
  { key: 'file_no', label: 'File number' },
  { key: 'description', label: 'Description' },
  { key: 'category', label: 'Category' },
  { key: 'rev', label: 'Revision' },
  { key: 'lot', label: 'LOT' },
  { key: 'pending_days', label: 'Days pending' },
];

/**
 * Landing overview: KPI strip, then charts —
 * status donut (click = filtered Search), received & files trends,
 * pending-ageing buckets, category×LOT stacked bars — over the existing
 * per-category cards and longest-pending attention list.
 */
export default function DashboardView({
  refreshNonce,
  staleDays,
  onViewPending,
  onExploreCategory,
  onInspectStale,
  onSearchStatus,
  onSearchLinked,
  onOpenFiles,
  onOpenLetters,
  onNotice,
}: DashboardViewProps) {
  const [data, setData] = useState<DashboardData | null>(null);
  const [letters, setLetters] = useState<LettersSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [queueScope, setQueueScope] = useState<'all' | 'stale'>('all');
  const queueColumns = useColumnVisibility('dashboard-queue', QUEUE_COLUMNS);

  useEffect(() => {
    let cancelled = false;
    setError(null);
    getDashboard()
      .then((dashboard) => {
        if (!cancelled) setData(dashboard);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          const message =
            loadError instanceof Error ? loadError.message : 'Could not load the dashboard.';
          setError(message);
          onNotice(message, 'error');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [refreshNonce, retryNonce, onNotice]);

  // Letters live outside the records dashboard payload; the card also
  // provides a Dashboard entry point to the Letters tab.
  useEffect(() => {
    let cancelled = false;
    getLettersSummary()
      .then((next) => {
        if (!cancelled) setLetters(next);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [refreshNonce]);

  if (!data) {
    if (error) {
      return (
        <ViewError
          message={error}
          onRetry={() => setRetryNonce((value) => value + 1)}
          className="m-4"
        />
      );
    }
    // Skeleton in the dashboard's own shape (charts take a beat to load).
    return <ViewSkeleton />;
  }

  const statusEntries = Object.entries(data.by_status)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6);
  const donutData = statusEntries.map(([name, value]) => ({ name, value }));
  const statusColors = buildStatusColors(statusEntries.map(([name]) => name));
  const colorForStatus = (name: string) => statusColors.get(name) ?? STATUS_PALETTE[0];
  const categoryChart = data.categories.map((category) => ({
    name: shortCategoryName(category.display_name),
    'LOT-1': category.lot1,
    'LOT-2': category.lot2,
  }));
  const bucketData = data.pending_buckets.map((bucket, index) => ({
    ...bucket,
    fill: ['#34c759', '#ff9f0a', '#ff9f0a', '#ff3b30', '#d70015'][index],
  }));
  const letterStatusData = Object.entries(letters?.by_status ?? {})
    .map(([name, value]) => ({ name: capitalize(name), value }))
    .sort((a, b) => b.value - a.value)
    .slice(0, 7);
  const letterSheetData = Object.entries(letters?.by_sheet ?? {})
    .map(([name, value]) => ({ name: shortCategoryName(name), value }))
    .filter((item) => item.value > 0);
  const queueItems = data.top_stale.filter((item) => queueScope === 'all' || item.pending_days >= staleDays);

  return (
    <div className="mx-auto flex min-h-0 w-full max-w-[1500px] flex-1 flex-col gap-4 overflow-y-auto px-1 pb-6 pr-1">
      <header className="flex flex-wrap items-center gap-x-3 gap-y-1 px-1 pt-1 pb-0.5">
        <h1 className="m-0 shrink-0 text-[17px] leading-tight font-semibold tracking-[-0.017em] text-ink">
          Overview
        </h1>
        <p className="m-0 min-w-0 flex-1 truncate text-[12px] text-muted-foreground">
          Records, delivery progress, and items that need attention.
        </p>
        <Button type="button" variant="ghost" size="sm" onClick={onOpenFiles}>
          Browse files
        </Button>
      </header>
      {error && (
        <ViewError
          message={error}
          onRetry={() => setRetryNonce((value) => value + 1)}
          className="shrink-0"
        />
      )}
      <section className="grid gap-3 sm:grid-cols-3" aria-label="Attention and records">
        <button
          type="button"
          onClick={() => onViewPending(-1)}
          title="Open the Pending board"
          className="flex cursor-pointer flex-col items-start gap-2 rounded-lg border border-border bg-card p-5 text-left transition-colors hover:border-[var(--input)]"
        >
          <span className="text-[13px] font-normal text-muted-foreground">Pending</span>
          <span className="text-[36px] leading-none font-semibold tabular-nums tracking-[-0.04em] text-accent-amber">{data.pending.toLocaleString()}</span>
          <span className="text-xs text-muted-foreground">{pct(data.pending, data.total)}% of all records</span>
        </button>
        <button
          type="button"
          onClick={() => onViewPending(-1)}
          title="Open the Pending board (stale items first)"
          className="flex cursor-pointer flex-col items-start gap-2 rounded-lg border border-border bg-card p-5 text-left transition-colors hover:border-[var(--input)]"
        >
          <span className="text-[13px] font-normal text-muted-foreground">Needs attention</span>
          <span className={cn('text-[36px] leading-none font-semibold tabular-nums tracking-[-0.04em]', data.stale > 0 ? 'text-accent-red' : 'text-ink')}>
            {data.stale.toLocaleString()}
          </span>
          <span className="text-xs text-muted-foreground">Stale at {staleDays} days or more</span>
        </button>
        <button
          type="button"
          onClick={() => onExploreCategory(-1)}
          title="Explore all records in Search"
          className="flex cursor-pointer flex-col items-start gap-2 rounded-lg border border-border bg-card p-5 text-left transition-colors hover:border-[var(--input)]"
        >
          <span className="text-[13px] font-normal text-muted-foreground">Records loaded</span>
          <span className="text-[36px] leading-none font-semibold tabular-nums tracking-[-0.04em] text-ink">{data.total.toLocaleString()}</span>
          <span className="text-xs text-muted-foreground">Across all libraries</span>
        </button>
      </section>

      <section className="grid grid-cols-3 overflow-hidden rounded-lg border border-border bg-card max-[600px]:grid-cols-1" aria-label="Document links">
        <button
          type="button"
          onClick={onSearchLinked}
          title="Search records that have a Drive link"
          className="border-0 border-r border-row-border bg-transparent px-4 py-3 text-left transition-colors hover:bg-header max-[600px]:border-r-0 max-[600px]:border-b"
        >
          <span className="block text-xl font-semibold tabular-nums text-ink">{pct(data.with_dis_link, data.total)}%</span>
          <span className="text-xs text-muted-foreground">Drive linked <span className="ml-1">{data.with_dis_link.toLocaleString()} records</span></span>
        </button>
        <button
          type="button"
          onClick={() => onExploreCategory(-1)}
          title="Explore records with approved document links"
          className="border-0 border-r border-row-border bg-transparent px-4 py-3 text-left transition-colors hover:bg-header max-[600px]:border-r-0 max-[600px]:border-b"
        >
          <span className="block text-xl font-semibold tabular-nums text-ink">{data.with_approved_link.toLocaleString()}</span>
          <span className="text-xs text-muted-foreground">Approved links <span className="ml-1">{pct(data.with_approved_link, data.total)}% coverage</span></span>
        </button>
        <button
          type="button"
          onClick={onOpenFiles}
          title="Browse locally indexed copies"
          className="border-0 bg-transparent px-4 py-3 text-left transition-colors hover:bg-header"
        >
          <span className="block text-xl font-semibold tabular-nums text-ink">{data.with_local.toLocaleString()}</span>
          <span className="text-xs text-muted-foreground">Local copies <span className="ml-1">{pct(data.with_local, data.total)}% indexed</span></span>
        </button>
      </section>

      <section
        className="grid grid-cols-[repeat(auto-fit,minmax(240px,1fr))] gap-3 max-[1100px]:grid-cols-1"
        aria-label="By category"
      >
        {data.categories.map((category) => (
          <article key={category.index} className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-4">
            <header className="flex items-center justify-between gap-2">
              <h3 className="m-0 text-[15px] font-semibold text-ink">{category.display_name}</h3>
              {category.stale > 0 && (
                <span className="inline-block rounded-full border border-[var(--pill-red-border)] bg-danger-bg px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-accent-red">
                  {category.stale} stale
                </span>
              )}
            </header>
            <div className="flex items-baseline gap-2">
              <span className="text-[30px] leading-none font-semibold text-ink">{category.pending}</span>
              <span className="text-muted-foreground">pending of {category.total}</span>
            </div>
            <div className="h-2 overflow-hidden rounded-full bg-bar" aria-hidden="true">
              <span
                className="block h-full rounded-full bg-accent-amber transition-[width] duration-300"
                style={{ width: `${pct(category.pending, category.total)}%` }}
              />
            </div>
            <dl className="m-0 grid grid-cols-2 gap-x-3.5 gap-y-1.5">
              <div className="flex justify-between text-[13px]">
                <dt className="text-muted-foreground">LOT-1</dt>
                <dd className="m-0 font-semibold text-foreground">{category.lot1}</dd>
              </div>
              <div className="flex justify-between text-[13px]">
                <dt className="text-muted-foreground">LOT-2</dt>
                <dd className="m-0 font-semibold text-foreground">{category.lot2}</dd>
              </div>
              <div className="flex justify-between text-[13px]">
                <dt className="text-muted-foreground">Drive links</dt>
                <dd className="m-0 font-semibold text-foreground">
                  {pct(category.with_dis_link, category.total)}%
                </dd>
              </div>
              <div className="flex justify-between text-[13px]">
                <dt className="text-muted-foreground">Local copies</dt>
                <dd className="m-0 font-semibold text-foreground">{category.with_local}</dd>
              </div>
            </dl>
            <div className="mt-auto flex gap-2">
              <Button
                type="button"
                variant="outline"
                disabled={category.pending === 0}
                onClick={() => onViewPending(category.index)}
              >
                Pending ({category.pending})
              </Button>
              <Button
                type="button"
                variant="default"
                disabled={category.total === 0}
                onClick={() => onExploreCategory(category.index)}
              >
                Explore
              </Button>
            </div>
          </article>
        ))}

        <article className="flex flex-col gap-2.5 rounded-lg border border-border bg-card p-4">
          <header className="flex items-center justify-between gap-2">
            <h3 className="m-0 text-[15px] font-semibold text-ink">Correspondence Letters</h3>
            {letters && letters.stale > 0 && (
              <span className="inline-block rounded-full border border-[var(--pill-red-border)] bg-danger-bg px-2 py-0.5 text-xs font-semibold whitespace-nowrap text-accent-red">
                {letters.stale} stale
              </span>
            )}
          </header>
          <div className="flex items-baseline gap-2">
            <span className="text-[30px] leading-none font-semibold text-ink">
              {letters ? letters.pending : '—'}
            </span>
            <span className="text-muted-foreground">
              pending of {letters ? letters.total : '…'}
            </span>
          </div>
          <div className="h-2 overflow-hidden rounded-full bg-bar" aria-hidden="true">
            <span
              className="block h-full rounded-full bg-accent-amber transition-[width] duration-300"
              style={{ width: `${letters ? pct(letters.pending, letters.total) : 0}%` }}
            />
          </div>
          <dl className="m-0 grid grid-cols-2 gap-x-3.5 gap-y-1.5">
            <div className="flex justify-between text-[13px]">
              <dt className="text-muted-foreground">Incoming</dt>
              <dd className="m-0 font-semibold text-foreground">{letters ? letters.incoming : '—'}</dd>
            </div>
            <div className="flex justify-between text-[13px]">
              <dt className="text-muted-foreground">Outgoing</dt>
              <dd className="m-0 font-semibold text-foreground">{letters ? letters.outgoing : '—'}</dd>
            </div>
            <div className="flex justify-between text-[13px]">
              <dt className="text-muted-foreground">Drive links</dt>
              <dd className="m-0 font-semibold text-foreground">{letters ? letters.with_drive_link : '—'}</dd>
            </div>
            <div className="flex justify-between text-[13px]">
              <dt className="text-muted-foreground">Local copies</dt>
              <dd className="m-0 font-semibold text-foreground">{letters ? letters.with_local : '—'}</dd>
            </div>
          </dl>
          <div className="mt-auto flex gap-2">
            <Button
              type="button"
              variant="outline"
              disabled={!letters || letters.pending === 0}
              onClick={() => onViewPending(LETTERS_SCOPE)}
            >
              Pending ({letters ? letters.pending : 0})
            </Button>
            <Button type="button" variant="default" onClick={onOpenLetters}>
              Explore
            </Button>
          </div>
        </article>
      </section>

      <CollapsiblePanel variant="plain" title="Charts" subtitle="Status, intake and the priority queue" storageKey="ed-dash-charts" className="border-0">
      <section className="grid grid-cols-12 gap-3">
        <div className={cn(CHART_CARD_CLASS, NARROW_CLASS)}>
          <h3 className="m-0 mb-1 text-sm font-semibold text-ink">By status</h3>
          <p className="m-0 mb-2.5 text-xs text-muted-foreground">Click a slice to search it</p>
          <div className="relative mx-auto mt-1 w-[230px] max-w-full">
            <ResponsiveContainer width="100%" height={170}>
              <PieChart>
                <Tooltip contentStyle={TOOLTIP_STYLE} formatter={(value, name) => [`${value} records`, name]} />
                <Pie
                  data={donutData}
                  dataKey="value"
                  nameKey="name"
                  innerRadius={55}
                  outerRadius={77}
                  paddingAngle={2}
                  strokeWidth={0}
                >
                  {donutData.map((entry) => (
                    <Cell
                      key={entry.name}
                      fill={colorForStatus(entry.name)}
                      cursor="pointer"
                      onClick={() => onSearchStatus(entry.name)}
                    />
                  ))}
                </Pie>
              </PieChart>
            </ResponsiveContainer>
            <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
              <strong className="text-[22px] text-ink">{data.total.toLocaleString()}</strong>
              <span className="text-[11.5px] text-muted-foreground">records</span>
            </div>
          </div>
          <ul className="m-0 mt-1 grid list-none grid-cols-2 gap-1 p-0 text-[12.5px]">
            {statusEntries.map(([name, count]) => (
              <li key={name} className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onSearchStatus(name)}
                  title={`Search records with status “${capitalize(name)}”`}
                  className="flex w-full cursor-pointer items-center gap-3 rounded-md border border-transparent bg-transparent px-1 py-1 text-left text-[13px] text-foreground hover:border-border hover:bg-header"
                >
                  <span
                    className="size-[9px] shrink-0 rounded-[3px]"
                    style={{ background: colorForStatus(name) }}
                  />
                  <span className="flex-1">{capitalize(name)}</span>
                  <span className="font-semibold text-secondary-foreground">{count.toLocaleString()}</span>
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div className={cn(CHART_CARD_CLASS, WIDE_CLASS)}>
          <h3 className="m-0 mb-1 text-sm font-semibold text-ink">Records received</h3>
          <p className="m-0 mb-2.5 text-xs text-muted-foreground">
            Per month, from Receive Date (last 12 months)
          </p>
          <ResponsiveContainer width="100%" height={248}>
            <AreaChart data={data.received_trend} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="receivedFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#0066cc" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#0066cc" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--row-border)" vertical={false} />
              <XAxis dataKey="label" tickFormatter={monthLabel} tick={AXIS_TICK} axisLine={false} tickLine={false} />
              <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(label) => monthLabel(String(label))} />
              <Area
                type="monotone"
                dataKey="count"
                name="Received"
                stroke="#0066cc"
                strokeWidth={2}
                fill="url(#receivedFill)"
                onClick={() => onExploreCategory(-1)}
                cursor="pointer"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className={cn(CHART_CARD_CLASS, WIDE_CLASS)}>
          <h3 className="m-0 mb-1 text-sm font-semibold text-ink">Files indexed</h3>
          <p className="m-0 mb-2.5 text-xs text-muted-foreground">
            Per month, from file modification time — click to browse files
          </p>
          <ResponsiveContainer width="100%" height={190}>
            <AreaChart data={data.files_trend} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
              <defs>
                <linearGradient id="filesFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor="#34c759" stopOpacity={0.35} />
                  <stop offset="100%" stopColor="#34c759" stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid stroke="var(--row-border)" vertical={false} />
              <XAxis dataKey="label" tickFormatter={monthLabel} tick={AXIS_TICK} axisLine={false} tickLine={false} />
              <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip contentStyle={TOOLTIP_STYLE} labelFormatter={(label) => monthLabel(String(label))} />
              <Area
                type="monotone"
                dataKey="count"
                name="Files"
                stroke="#34c759"
                strokeWidth={2}
                fill="url(#filesFill)"
                onClick={onOpenFiles}
                cursor="pointer"
              />
            </AreaChart>
          </ResponsiveContainer>
        </div>

        <div className={cn(CHART_CARD_CLASS, NARROW_CLASS)}>
          <h3 className="m-0 mb-1 text-sm font-semibold text-ink">Pending by age</h3>
          <p className="m-0 mb-2.5 text-xs text-muted-foreground">
            Days pending — click to open the board
          </p>
          <ResponsiveContainer width="100%" height={190}>
            <BarChart data={bucketData} margin={{ top: 6, right: 6, left: -18, bottom: 0 }}>
              <CartesianGrid stroke="var(--row-border)" vertical={false} />
              <XAxis dataKey="label" tick={AXIS_TICK} axisLine={false} tickLine={false} />
              <YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} />
              <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'var(--row-border)', opacity: 0.35 }} />
              <Bar dataKey="count" name="Pending" radius={[5, 5, 0, 0]} onClick={() => onViewPending(-1)} cursor="pointer">
                {bucketData.map((bucket) => (
                  <Cell key={bucket.label} fill={bucket.fill} />
                ))}
              </Bar>
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className={cn(CHART_CARD_CLASS, WIDE_CLASS)}>
          <h3 className="m-0 mb-1 text-sm font-semibold text-ink">Records by category & LOT</h3>
          <p className="m-0 mb-2.5 text-xs text-muted-foreground">
            Workbook totals split LOT-1 / LOT-2 — click a bar to explore it
          </p>
          <ResponsiveContainer width="100%" height={170}>
            <BarChart
              data={categoryChart}
              layout="vertical"
              margin={{ top: 4, right: 12, left: 12, bottom: 0 }}
            >
              <CartesianGrid stroke="var(--row-border)" horizontal={false} />
              <XAxis type="number" tick={AXIS_TICK} axisLine={false} tickLine={false} />
              <YAxis type="category" dataKey="name" tick={{ fill: 'var(--foreground)', fontSize: 12 }} axisLine={false} tickLine={false} width={86} />
              <Tooltip contentStyle={TOOLTIP_STYLE} cursor={{ fill: 'var(--row-border)', opacity: 0.35 }} />
              <Bar
                dataKey="LOT-1"
                stackId="lot"
                fill="#0066cc"
                onClick={(_d, index) => {
                  const category = data.categories[index];
                  if (category) onExploreCategory(category.index);
                }}
                cursor="pointer"
              />
              <Bar
                dataKey="LOT-2"
                stackId="lot"
                fill="#30b0c7"
                radius={[0, 5, 5, 0]}
                onClick={(_d, index) => {
                  const category = data.categories[index];
                  if (category) onExploreCategory(category.index);
                }}
                cursor="pointer"
              />
            </BarChart>
          </ResponsiveContainer>
        </div>

        <div className={cn(CHART_CARD_CLASS, 'col-span-12')}>
          <div className="mb-3 flex flex-wrap items-start justify-between gap-3">
            <div>
              <h3 className="m-0 text-base font-semibold tracking-tight text-ink">Pending work queue</h3>
              <p className="mb-0 mt-1 text-xs text-muted-foreground">The 10 longest-pending records. Select a row to inspect; customize the columns to focus the view.</p>
            </div>
            <ColumnPicker
              sections={[{ columns: QUEUE_COLUMNS, visible: queueColumns.visible, onToggle: queueColumns.toggle }]}
              onShowAll={queueColumns.showAll}
            />
          </div>
          <Tabs value={queueScope} onValueChange={(value) => setQueueScope(value as 'all' | 'stale')}>
            <TabsList className="mb-3 h-8">
              <TabsTrigger value="all" className="px-3 text-xs">Longest pending <span className="ml-1 text-muted-foreground">{data.top_stale.length}</span></TabsTrigger>
              <TabsTrigger value="stale" className="px-3 text-xs">Overdue <span className="ml-1 text-muted-foreground">{data.top_stale.filter((item) => item.pending_days >= staleDays).length}</span></TabsTrigger>
            </TabsList>
          </Tabs>
          {queueItems.length === 0 ? (
            <div className="rounded-lg border border-dashed border-border px-4 py-10 text-center text-sm text-muted-foreground">{queueScope === 'stale' ? 'No overdue records in the priority queue.' : 'Nothing is pending. All caught up.'}</div>
          ) : (
            <>
              <Table wrapperClassName="rounded-lg border border-border">
                <TableHeader><TableRow>{QUEUE_COLUMNS.filter(({ key }) => queueColumns.visible.has(key)).map(({ key, label }) => <TableHead key={key}>{label}</TableHead>)}</TableRow></TableHeader>
                <TableBody>
                  {queueItems.map((item) => (
                    <TableRow
                      key={item.id}
                      className="cursor-pointer"
                      aria-label={`Inspect ${item.file_no || item.description || `record ${item.id}`}`}
                      tabIndex={0}
                      onClick={() => onInspectStale(item)}
                      onKeyDown={(event) =>
                        activateRowOnKeyboard(event, () => onInspectStale(item))
                      }
                    >
                      {queueColumns.visible.has('file_no') && <TableCell className="font-semibold text-ink">{item.file_no || '—'}</TableCell>}
                      {queueColumns.visible.has('description') && <TableCell className="max-w-[360px] truncate" title={item.description}>{item.description || '—'}</TableCell>}
                      {queueColumns.visible.has('category') && <TableCell>{item.category || '—'}</TableCell>}
                      {queueColumns.visible.has('rev') && (
                        <TableCell>
                          {item.rev ? (
                            <span className="inline-flex items-center rounded-md border border-border bg-header px-1.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink">
                              {item.rev}
                            </span>
                          ) : (
                            <span className="text-muted-foreground">—</span>
                          )}
                        </TableCell>
                      )}
                      {queueColumns.visible.has('lot') && <TableCell>{item.lot || '—'}</TableCell>}
                      {queueColumns.visible.has('pending_days') && <TableCell><span className={cn('inline-flex rounded-full border px-2 py-0.5 text-xs font-semibold tabular-nums', item.pending_days >= staleDays ? 'border-[var(--pill-red-border)] bg-danger-bg text-accent-red' : 'border-border bg-header text-secondary-foreground')}>{item.pending_days >= 0 ? formatDuration(item.pending_days) : '—'}</span></TableCell>}
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              <div className="mt-2 text-xs text-muted-foreground">Showing {queueItems.length} of {data.pending.toLocaleString()} pending records · priority queue is limited to the 10 longest pending.</div>
            </>
          )}
        </div>
      </section>
      </CollapsiblePanel>

      {letters && (
        <CollapsiblePanel
          title="Letters at a glance"
          subtitle="Incoming and outgoing workload and register totals."
          storageKey="ed-dash-letters"
        >
          <div className="mb-4 flex flex-wrap gap-2">
              <div className="rounded-lg border border-border bg-background px-3 py-2"><span className="block text-lg font-semibold tabular-nums text-ink">{letters.incoming.toLocaleString()}</span><span className="text-[11px] text-muted-foreground">Incoming</span></div>
              <div className="rounded-lg border border-border bg-background px-3 py-2"><span className="block text-lg font-semibold tabular-nums text-ink">{letters.outgoing.toLocaleString()}</span><span className="text-[11px] text-muted-foreground">Outgoing</span></div>
              <div className="rounded-lg border border-[var(--pill-red-border)] bg-danger-bg px-3 py-2"><span className="block text-lg font-semibold tabular-nums text-accent-red">{letters.stale.toLocaleString()}</span><span className="text-[11px] text-muted-foreground">Overdue</span></div>
              <div className="rounded-lg border border-border bg-background px-3 py-2"><span className="block text-lg font-semibold tabular-nums text-ink">{pct(letters.with_drive_link, letters.total)}%</span><span className="text-[11px] text-muted-foreground">Drive linked</span></div>
          </div>
          <div className="grid grid-cols-2 gap-4 max-[760px]:grid-cols-1">
            <div className="min-w-0 rounded-lg border border-border p-3">
              <h3 className="m-0 text-sm font-semibold text-ink">Letters by status</h3>
              <p className="mb-2 mt-1 text-xs text-muted-foreground">Where correspondence is in its workflow</p>
              {letterStatusData.length ? <ResponsiveContainer width="100%" height={190}><BarChart data={letterStatusData} layout="vertical" margin={{ top: 0, right: 12, left: 4, bottom: 0 }}><CartesianGrid stroke="var(--row-border)" horizontal={false} /><XAxis type="number" tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} /><YAxis type="category" dataKey="name" width={96} tick={{ fill: 'var(--foreground)', fontSize: 11 }} axisLine={false} tickLine={false} /><Tooltip contentStyle={TOOLTIP_STYLE} /><Bar dataKey="value" name="Letters" fill="#0066cc" radius={[0, 5, 5, 0]} /></BarChart></ResponsiveContainer> : <p className="text-sm text-muted-foreground">No status data available.</p>}
            </div>
            <div className="min-w-0 rounded-lg border border-border p-3">
              <h3 className="m-0 text-sm font-semibold text-ink">Letters by register</h3>
              <p className="mb-2 mt-1 text-xs text-muted-foreground">Distribution across correspondence sheets</p>
              {letterSheetData.length ? <ResponsiveContainer width="100%" height={190}><BarChart data={letterSheetData} margin={{ top: 8, right: 8, left: -18, bottom: 0 }}><CartesianGrid stroke="var(--row-border)" vertical={false} /><XAxis dataKey="name" tick={AXIS_TICK} axisLine={false} tickLine={false} /><YAxis tick={AXIS_TICK} axisLine={false} tickLine={false} allowDecimals={false} /><Tooltip contentStyle={TOOLTIP_STYLE} /><Bar dataKey="value" name="Letters" fill="#30b0c7" radius={[5, 5, 0, 0]} /></BarChart></ResponsiveContainer> : <p className="text-sm text-muted-foreground">No register data available.</p>}
            </div>
          </div>
        </CollapsiblePanel>
      )}
    </div>
  );
}
