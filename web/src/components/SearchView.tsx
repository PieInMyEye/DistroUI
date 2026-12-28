import { WorkspaceToolbar } from './WorkspaceToolbar';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { SearchInput } from './SearchInput';
import { getRecords, getStatusOptions } from '../api';
import { recordBasketItem, type BasketItem } from '../basket';
import type { Meta, RecordItem } from '../types';
import { capitalize } from '../lib/format';
import { cn } from '../lib/utils';
import { chipClass } from '../lib/filterChips';
import { PaneSplitter } from './Splitter';
import { usePersistedBool } from '../lib/persisted';
import { PaneBar, PaneRail } from './PaneBar';
import ColumnPicker from './ColumnPicker';
import RecordDetail, { isPdf } from './RecordDetail';
import RecordTable from './RecordTable';
import { buildRecordRevisions } from '../lib/recordRevisions';
import ViewError from './ViewError';
import { useColumnVisibility } from '../useColumnVisibility';
import type { PickableColumn } from '../lib/columns';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

export interface SearchSeed {
  cfgIndex: number; // -1 = all categories
  text: string;
  status?: string;
  hasLink?: boolean;
  nonce: number;
}

interface SearchViewProps {
  meta: Meta;
  refreshNonce: number;
  seed: SearchSeed;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
  onOpenFile: (fileId: number, siblings?: number[]) => void;
  /** Open the record's full-screen studio report page. */
  onOpenFocus?: (record: RecordItem) => void;
  onCategoryChange?: (cfgIndex: number) => void;
  detailWidth: number;
  onDetailWidthChange: (width: number) => void;
  basketRecordIds?: ReadonlySet<number>;
  onToggleBasket?: (item: BasketItem) => void;
  onAddItems?: (items: BasketItem[]) => void;
  /** Library name shown as the page title (Drawings, Documents, …). */
  title: string;
}

const ALL_LOTS = ['LOT-1', 'LOT-2'] as const;
/** Secondary columns tucked into Column Picker by default so rows show key details only. */
const DEFAULT_HIDDEN_RECORD_COLS = ['sn', 'request_no', 'gdrive_dis', 'gdrive_approved', 'local'] as const;

/** Toggle-chip styling shared by the LOT / pending / Drive-link filters. */
function toggleChipClass(checked: boolean): string {
  return chipClass(checked);
}

/**
 * Whole-dataset exploration: one prominent search box, a compact filter
 * row (category / status / LOTs / pending-only / has-drive-link), the
 * spec-driven results table, and a record inspector. Filtering is the
 * server-side domain query — the same one the desktop runs.
 *
 * The page header stops at the whole view; everything about the table
 * lives on the table's own 32px bar — which columns it shows, and the
 * toggle that raises or drops the preview beside it — so the preview's
 * bar is left to the document.
 */
export default function SearchView({ meta, refreshNonce, seed, onNotice, onOpenFile, onOpenFocus, onCategoryChange, detailWidth, onDetailWidthChange, basketRecordIds, onToggleBasket, onAddItems, title }: SearchViewProps) {
  const [categoryValue, setCategoryValue] = useState(-1);
  const [statusValue, setStatusValue] = useState('all');
  const [statusOptions, setStatusOptions] = useState<string[]>(['all', 'distribute']);
  const [lots, setLots] = useState<string[]>([...ALL_LOTS]);
  const [pendingOnly, setPendingOnly] = useState(false);
  const [hasLink, setHasLink] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [listOpen, setListOpen] = usePersistedBool('ed-search-list-open', true);
  const [detailOpen, setDetailOpen] = usePersistedBool('ed-search-detail-open', true);
  const [items, setItems] = useState<RecordItem[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);
  const [preferPdf, setPreferPdf] = useState(true);
  const [choice, setChoice] = useState<{ record: number; file: number }>();
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const selectedRef = useRef<number | null>(null);
  selectedRef.current = selectedId;

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  // Cross-tab seeding (dashboard card / status row / stale-row clicks).
  useEffect(() => {
    if (seed.nonce === 0) return;
    setCategoryValue(seed.cfgIndex);
    setSearch(seed.text);
    setDebouncedSearch(seed.text);
    setStatusValue(seed.status ?? 'all');
    setPendingOnly(false);
    setHasLink(seed.hasLink ?? false);
  }, [seed]);

  // Status options follow the category (pinned defaults first, like desktop).
  useEffect(() => {
    let cancelled = false;
    getStatusOptions(categoryValue >= 0 ? categoryValue : undefined)
      .then((options) => {
        if (cancelled) return;
        setStatusOptions(options);
        if (!options.includes(statusValue)) setStatusValue('all');
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [categoryValue, statusValue]);

  // Structural filter changes reset the selection; text search keeps it
  // when the selected row survives, mirroring the desktop proxy behavior.
  const lotsKey = lots.join(',');
  useEffect(() => {
    setSelectedId(null);
  }, [categoryValue, statusValue, lotsKey, pendingOnly, hasLink]);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getRecords({
      cfgIndex: categoryValue >= 0 ? categoryValue : undefined,
      status: statusValue,
      lots,
      text: debouncedSearch,
      pendingOnly,
      hasLink,
    })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setTotal(page.total ?? page.items.length);
        // Master-detail: keep the inspector alive by falling back to the
        // first result whenever the previous selection no longer exists.
        const selected = selectedRef.current;
        const stillValid =
          selected !== null && page.items.some((item) => item.id === selected);
        if (!stillValid) setSelectedId(page.items[0]?.id ?? null);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          const message =
            loadError instanceof Error ? loadError.message : 'Could not load records.';
          setError(message);
          setItems([]);
          setTotal(0);
          onNotice(message, 'error');
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [categoryValue, statusValue, lots, pendingOnly, hasLink, debouncedSearch, refreshNonce, retryNonce, onNotice]);

  const toggleLot = (lot: string, checked: boolean) => {
    const next = checked ? [...lots, lot] : lots.filter((item) => item !== lot);
    setLots(ALL_LOTS.filter((item) => next.includes(item)));
  };

  const selected = items.find((item) => item.id === selectedId) ?? null;
  const revisionGroups = useMemo(() => buildRecordRevisions(items), [items]);
  const revisionCounts = useMemo(() => {
    const counts = new Map<number, number>();
    for (const [id, group] of revisionGroups.entries()) {
      counts.set(id, group.records.length);
    }
    return counts;
  }, [revisionGroups]);
  const selectedRevisions = selected ? (revisionGroups.get(selected.id)?.records ?? [selected]) : [];

  // Referentially stable so the memoised RecordTable only re-renders when
  // the rows or the selection actually change — typing stays cheap.
  const handleOpenFile = useCallback(
    (id: number, siblings?: number[]) => {
      const row = items.find((item) =>
        item.local.files.some((file) => file.id === id && isPdf(file)),
      );
      if (!row) return onOpenFile(id, siblings);
      setSelectedId(row.id);
      setChoice({ record: row.id, file: id });
      setPreferPdf(true);
    },
    [items, onOpenFile],
  );
  const handleToggleBasket = useCallback(
    (record: RecordItem) => onToggleBasket?.(recordBasketItem(record)),
    [onToggleBasket],
  );

  // One picker drives the table's TanStack visibility state; the basket
  // checkbox column is part of the spec so it can be hidden like any other.
  const columnSpecs = useMemo<PickableColumn[]>(() => {
    const specs = meta.columns.map((column) => ({ key: column.key, label: column.header }));
    if (onToggleBasket) specs.unshift({ key: 'basket', label: 'Basket' });
    return specs;
  }, [meta.columns, onToggleBasket]);
  const tableColumns = useColumnVisibility('records-v2', columnSpecs, DEFAULT_HIDDEN_RECORD_COLS);

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-1">
      <WorkspaceToolbar
        title={title}
        meta={
          loading
            ? 'Loading…'
            : `${items.length.toLocaleString()} of ${total.toLocaleString()} record${total === 1 ? '' : 's'}`
        }
        count={Number(statusValue !== 'all') + Number(categoryValue !== -1) + Number(lots.length !== ALL_LOTS.length) + Number(pendingOnly) + Number(hasLink)}
        search={
          <SearchInput
            value={search}
            onChange={setSearch}
            autoFocus
            loading={loading}
            placeholder={`Filter ${title.toLowerCase()} — description, file no, request ref, engineer, assignee…`}
            ariaLabel="Filter these records"
            className="flex-1"
          />
        }
        filters={<>
          <Select
            value={String(categoryValue)}
            onValueChange={(value) => {
              const next = Number(value);
              setCategoryValue(next);
              onCategoryChange?.(next);
            }}
          >
            <SelectTrigger className="max-w-[280px] min-h-[30px]" aria-label="Category">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value="-1">All categories</SelectItem>
              {meta.categories.map((category) => (
                <SelectItem key={category.index} value={String(category.index)}>
                  {category.display_name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <div className="flex gap-1.5" role="group" aria-label="Lots">
            {ALL_LOTS.map((lot) => (
              <label
                key={lot}
                className={toggleChipClass(lots.includes(lot))}
                title="At least one LOT stays selected"
              >
                <Checkbox
                  checked={lots.includes(lot)}
                  disabled={lots.length === 1 && lots.includes(lot)}
                  onCheckedChange={(checked) => toggleLot(lot, checked === true)}
                />
                {lot}
              </label>
            ))}
          </div>

          <Select value={statusValue} onValueChange={setStatusValue}>
            <SelectTrigger className="max-w-[280px] min-h-[30px]" aria-label="Status">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {statusOptions.map((option) => (
                <SelectItem key={option} value={option}>
                  {capitalize(option)}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <label className={toggleChipClass(pendingOnly)}>
            <Checkbox
              checked={pendingOnly}
              onCheckedChange={(checked) => setPendingOnly(checked === true)}
            />
            Pending only
          </label>
          <label className={toggleChipClass(hasLink)}>
            <Checkbox checked={hasLink} onCheckedChange={(checked) => setHasLink(checked === true)} />
            Has Drive link
          </label>
        </>}
      >

        <Button
          type="button"
          size="sm"
          variant="outline"
          disabled={items.length === 0}
          title={`Add the ${items.length} record(s) currently loaded to the basket`}
          onClick={() => onAddItems?.(items.map(recordBasketItem))}
        >
          Add {items.length} shown
        </Button>
      </WorkspaceToolbar>

      {error && (
        <ViewError
          message={error}
          onRetry={() => setRetryNonce((value) => value + 1)}
          className="shrink-0"
        />
      )}

      <div
        className={cn(
          'grid min-h-0 flex-1 gap-0 max-[960px]:grid-cols-1',
          listOpen && detailOpen
            ? 'grid-cols-[minmax(160px,1fr)_12px_clamp(180px,var(--detail-width,580px),calc(100%-172px))] max-[960px]:grid-rows-[2fr_3fr]'
            : detailOpen
              ? 'grid-cols-[36px_minmax(0,1fr)]'
              : 'grid-cols-[minmax(0,1fr)_36px]',
        )}
        style={{ '--detail-width': `${detailWidth}px` } as React.CSSProperties}
      >
        {listOpen ? (
        <section className="flex min-h-0 min-w-0 flex-col overflow-hidden rounded-[18px] border border-border bg-card">
          <PaneBar
            label={title}
            meta={[lots.join(' · '), pendingOnly ? 'pending' : '', hasLink ? 'Drive linked' : '']
              .filter(Boolean)
              .join(' · ')}
            onCollapse={() => setListOpen(false)}
            collapseDisabled={!detailOpen}
            collapseTitle={detailOpen ? 'Hide the table' : 'Show the preview first to hide the table'}
          >
            <ColumnPicker
              iconOnly
              sections={[
                { columns: columnSpecs, visible: tableColumns.visible, onToggle: tableColumns.toggle },
              ]}
              onShowAll={tableColumns.showAll}
            />
          </PaneBar>
          <RecordTable
            columns={meta.columns}
            items={items}
            selectedId={selectedId}
            onSelect={setSelectedId}
            emptyMessage={
              error
                ? 'Records could not be loaded. Use Try again above.'
                : 'No records match — try clearing a filter or two.'
            }
            onOpenFile={handleOpenFile}
            onOpenFocus={onOpenFocus}
            basketIds={basketRecordIds}
            onToggleBasket={handleToggleBasket}
            visibleKeys={tableColumns.visible}
            revisionCounts={revisionCounts}
          />
        </section>
        ) : (
        <PaneRail label={title} side="right" title="Show the table" onExpand={() => setListOpen(true)} />
        )}

        {listOpen && detailOpen && (
        <PaneSplitter
          width={detailWidth}
          onResize={onDetailWidthChange}
          label="Resize table and preview panes"
          className="max-[960px]:hidden"
        />
        )}
        {detailOpen ? (
        <RecordDetail
          preferPdf={preferPdf}
          setPreferPdf={setPreferPdf}
          choice={choice}
          setChoice={setChoice}
          record={selected}
          revisions={selectedRevisions}
          onSelectRecord={setSelectedId}
          onNotice={onNotice}
          onOpenFile={onOpenFile}
          onOpenFocus={onOpenFocus}
          inBasket={selected ? basketRecordIds?.has(selected.id) ?? false : false}
          onToggleBasket={(record) => onToggleBasket?.(recordBasketItem(record))}
          paneLabel="Preview"
          onCollapse={() => setDetailOpen(false)}
          collapseDisabled={!listOpen}
          collapseTitle={listOpen ? 'Hide preview' : 'Show the table first to hide preview'}
        />
        ) : (
        <PaneRail label="Preview" side="left" title="Show the preview" onExpand={() => setDetailOpen(true)} />
        )}
      </div>
    </div>
  );
}
