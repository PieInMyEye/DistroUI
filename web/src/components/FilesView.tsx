import { useEffect, useMemo, useState, type ReactNode } from 'react';
import { ExternalLink, PanelLeftClose } from 'lucide-react';
import { SearchInput } from './SearchInput';
import { getFiles, getFolders } from '../api';
import { fileBasketItem, type BasketItem } from '../basket';
import type { FileItem, FolderEntry } from '../types';
import { formatDate, formatSize } from '../lib/format';
import { EXT_CHIP_BASE, extClass, sortParams, type SortChoice } from '../lib/files';
import { cn } from '../lib/utils';
import { chipClass } from '../lib/filterChips';
import { activateRowOnKeyboard } from '../lib/keyboard';
import { usePersistedBool } from '../lib/persisted';
import ColumnPicker from './ColumnPicker';
import { PaneRail } from './PaneBar';
import { PaneSplitter } from './Splitter';
import ViewError from './ViewError';
import { useColumnVisibility } from '../useColumnVisibility';
import { useDetailWidth } from '../useDetailWidth';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from './ui/table';
import { columnPriority, proportionalWidths } from '../lib/tableLayout';

interface FilesViewProps {
  filesNonce: number;
  onOpenFile: (fileId: number, siblings?: number[]) => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
  basketFileIds?: ReadonlySet<number>;
  onToggleBasket?: (item: BasketItem) => void;
  onAddItems?: (items: BasketItem[]) => void;
}

const PAGE_SIZE = 100;

/** Shared body-cell chrome for the files table. */
const LOG_CELL = 'border-b border-row-border px-2.5 dense:text-[13px]';

/** One files-table column: header, colgroup width and body cell together. */
interface FileColumnSpec {
  key: string;
  label: string;
  width: number | string;
  headTitle?: string;
  headClass?: string;
  cellClass?: string;
  cell: (item: FileItem) => ReactNode;
}

/** Radix Select rejects empty-string items; '' (all) maps to this value. */
const ALL = 'all';

/**
 * File browser over the SQLite index: FTS name search, root/folder
 * drill-down, extension facets, paged results. Clicking a file opens the
 * in-browser viewer; nothing here ever exposes a server path.
 */
export default function FilesView({ filesNonce, onOpenFile, onNotice, basketFileIds, onToggleBasket, onAddItems }: FilesViewProps) {
  const [search, setSearch] = useState('');
  const [treeOpen, setTreeOpen] = usePersistedBool('ed-files-tree-open', true);
  const [treeWidth, setTreeWidth] = useDetailWidth('ed-files-tree-width', 250);
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [category, setCategory] = useState('');
  const [root, setRoot] = useState('');
  const [ext, setExt] = useState('');
  const [prefix, setPrefix] = useState('');
  const [sortChoice, setSortChoice] = useState<SortChoice>('relevance');
  const [items, setItems] = useState<FileItem[]>([]);
  const [total, setTotal] = useState(0);
  const [rootsFacet, setRootsFacet] = useState<Record<string, number>>({});
  const [categoriesFacet, setCategoriesFacet] = useState<Record<string, number>>({});
  const [extensionsFacet, setExtensionsFacet] = useState<Record<string, number>>({});
  const [folders, setFolders] = useState<FolderEntry[]>([]);
  const [loading, setLoading] = useState(false);
  const [appending, setAppending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [retryNonce, setRetryNonce] = useState(0);

  useEffect(() => {
    const timer = window.setTimeout(() => setDebouncedSearch(search), 200);
    return () => window.clearTimeout(timer);
  }, [search]);

  // A new folder context starts at the root of that tree.
  useEffect(() => {
    setPrefix('');
  }, [root]);

  useEffect(() => {
    let cancelled = false;
    getFolders(root, prefix)
      .then((entries) => {
        if (!cancelled) setFolders(entries);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [root, prefix, filesNonce]);

  const { sort, descending } = sortParams(sortChoice);
  const folderParam = prefix ? `${prefix}/` : '';

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    setError(null);
    getFiles({
      q: debouncedSearch,
      category,
      root,
      ext,
      folder: folderParam || undefined,
      sort,
      descending,
      limit: PAGE_SIZE,
      offset: 0,
    })
      .then((page) => {
        if (cancelled) return;
        setItems(page.items);
        setTotal(page.total);
        setRootsFacet(page.roots);
        setCategoriesFacet(page.categories);
        setExtensionsFacet(page.extensions);
      })
      .catch((loadError: unknown) => {
        if (!cancelled) {
          const message =
            loadError instanceof Error ? loadError.message : 'Could not load files.';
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
  }, [debouncedSearch, category, root, ext, folderParam, sort, descending, filesNonce, retryNonce, onNotice]);

  const loadMore = async () => {
    if (appending || items.length >= total) return;
    setAppending(true);
    try {
      const page = await getFiles({
        q: debouncedSearch,
        category,
        root,
        ext,
        folder: folderParam || undefined,
        sort,
        descending,
        limit: PAGE_SIZE,
        offset: items.length,
      });
      setItems((current) => {
        const seen = new Set(current.map((item) => item.id));
        return [...current, ...page.items.filter((item) => !seen.has(item.id))];
      });
      setTotal(page.total);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'Could not load more files.', 'error');
    } finally {
      setAppending(false);
    }
  };

  const segments = useMemo(() => (prefix ? prefix.split('/') : []), [prefix]);
  const rootOptions = Object.entries(rootsFacet).sort((a, b) => b[1] - a[1]);
  const extOptions = Object.entries(extensionsFacet)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12);

  // One spec per column drives the colgroup, the header, the body and the
  // picker, so hiding a column cannot desync them (or the empty colSpan).
  const fileColumns = useMemo<FileColumnSpec[]>(() => {
    const specs: FileColumnSpec[] = [
      {
        key: 'name',
        label: 'Name',
        width: '36%',
        cellClass: 'break-words whitespace-normal',
        cell: (item) => (
          <span className="flex min-w-0 items-center gap-2">
            <span className={cn(EXT_CHIP_BASE, extClass(item.ext))}>.{item.ext || '—'}</span>
            <span className="min-w-0 break-words" title={item.name}>{item.name}</span>
          </span>
        ),
      },
      {
        key: 'folder',
        label: 'Folder',
        width: '30%',
        cellClass: 'break-words whitespace-normal text-muted-foreground',
        cell: (item) => <span title={`${item.root} — ${item.folder}`}>{item.folder || '—'}</span>,
      },
      { key: 'size', label: 'Size', width: '10%', cell: (item) => formatSize(item.size) },
      {
        key: 'modified',
        label: 'Modified',
        width: '13%',
        cellClass: 'text-muted-foreground',
        cell: (item) => formatDate(item.modified),
      },
      {
        key: 'drive',
        label: 'Drive',
        width: '11%',
        cell: (item) =>
          item.drive_url ? (
            <a
              className="inline-flex max-w-[180px] items-center gap-1 overflow-hidden text-ellipsis whitespace-nowrap rounded-[5px] border border-[var(--pill-blue-border)] bg-link-blue px-2.5 py-[3px] align-middle text-xs font-semibold text-accent-blue no-underline hover:border-current"
              href={item.drive_url}
              target="_blank"
              rel="noreferrer"
              onClick={(event) => event.stopPropagation()}
            >
              Drive
              <ExternalLink size={12} aria-hidden="true" />
            </a>
          ) : (
            <span className="text-muted-foreground">—</span>
          ),
      },
    ];
    if (onToggleBasket) {
      specs.unshift({
        key: 'basket',
        label: 'Basket',
        width: 52,
        headTitle: 'Add to basket',
        headClass: 'w-9 text-center',
        cellClass: 'w-9 text-center',
        cell: (item) => (
          <Checkbox
            aria-label={`Add ${item.name} to basket`}
            checked={basketFileIds?.has(item.id) ?? false}
            onClick={(event) => event.stopPropagation()}
            onCheckedChange={() => onToggleBasket(fileBasketItem(item))}
            title={basketFileIds?.has(item.id) ? 'Remove from basket' : 'Add to basket'}
          />
        ),
      });
    }
    return specs;
  }, [onToggleBasket, basketFileIds]);
  const fileVisibility = useColumnVisibility('files', fileColumns);
  const visibleFileColumns = fileColumns.filter((column) =>
    fileVisibility.visible.has(column.key),
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col gap-2">
      <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 px-0.5">
        <h1 className="m-0 shrink-0 text-[17px] leading-tight font-semibold tracking-[-0.017em] text-ink">
          Files
        </h1>
        <span className="min-w-0 shrink truncate text-[12px] text-muted-foreground">
          {loading ? 'Loading…' : `${total.toLocaleString()} file${total === 1 ? '' : 's'}`}
          {prefix && (
            <>
              {' '}
              in <strong className="font-semibold text-foreground">{prefix}</strong>
            </>
          )}
        </span>
        <SearchInput
          value={search}
          onChange={setSearch}
          loading={loading}
          placeholder="Search files by name or folder — e.g. bridge, rev-2, 2025-001…"
          ariaLabel="Search files"
          className="ml-auto min-w-40 flex-[0_1_460px]"
        />
      </div>

      <div
        className={cn(
          'grid min-h-0 flex-1 gap-0 max-[900px]:grid-cols-1 max-[900px]:gap-2',
          treeOpen
            ? 'grid-cols-[clamp(160px,var(--tree-width,250px),calc(100%-220px))_12px_minmax(0,1fr)]'
            : 'grid-cols-[36px_minmax(0,1fr)] gap-2',
        )}
        style={{ '--tree-width': `${treeWidth}px` } as React.CSSProperties}
      >
        {treeOpen ? (
        <aside className="flex min-h-0 flex-col overflow-y-auto rounded-[18px] border border-border bg-card p-2.5 max-[900px]:max-h-[320px]">
          <div className="flex flex-col">
            <div className="mb-2 mt-0 flex items-center justify-between gap-1">
              <h4 className="m-0 text-[11.5px] font-semibold tracking-[0.6px] text-muted-foreground uppercase">
                Location
              </h4>
              <button
                type="button"
                onClick={() => setTreeOpen(false)}
                aria-label="Hide the location tree"
                title="Hide the location tree"
                className="rounded-md p-1 text-muted-foreground hover:bg-header hover:text-ink"
              >
                <PanelLeftClose size={14} aria-hidden="true" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => setRoot('')}
              className={cn(
                'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-transparent px-2 py-1.5 text-left text-[13px] text-secondary-foreground hover:bg-muted',
                root === '' && 'border-[var(--pill-blue-border)] bg-link-blue font-semibold text-accent-blue',
              )}
            >
              <span>All locations</span>
            </button>
            {rootOptions.map(([label, count]) => (
              <button
                key={label}
                type="button"
                onClick={() => setRoot(label)}
                className={cn(
                  'flex w-full cursor-pointer items-center justify-between gap-2 rounded-[8px] border border-transparent px-2 py-1.5 text-left text-[13px] text-secondary-foreground hover:bg-muted',
                  root === label && 'border-[var(--pill-blue-border)] bg-link-blue font-semibold text-accent-blue',
                )}
              >
                <span className="overflow-hidden text-ellipsis whitespace-nowrap" title={label}>
                  {label}
                </span>
                <span className="text-muted-foreground">{count.toLocaleString()}</span>
              </button>
            ))}
          </div>

          <div className="mt-[18px] flex flex-col">
            <h4 className="mb-2 mt-0 text-[11.5px] font-semibold tracking-[0.6px] text-muted-foreground uppercase">
              Folders
            </h4>
            <nav className="mb-2 flex flex-wrap items-center gap-[3px] text-[13px]" aria-label="Folder path">
              <button
                type="button"
                className="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-accent-blue hover:underline"
                onClick={() => setPrefix('')}
              >
                {root ? root.split(' ').slice(-1)[0] : 'Top level'}
              </button>
              {segments.map((segment, index) => (
                <span key={index} className="inline-flex items-center gap-[3px]">
                  <span className="text-muted-foreground">/</span>
                  <button
                    type="button"
                    className="cursor-pointer rounded border-0 bg-transparent px-1 py-0.5 text-accent-blue hover:underline"
                    onClick={() => setPrefix(segments.slice(0, index + 1).join('/'))}
                  >
                    {segment}
                  </button>
                </span>
              ))}
            </nav>
            {folders.length === 0 ? (
              <p className="mx-0.5 my-1 text-[12.5px] text-muted-foreground">No subfolders here.</p>
            ) : (
              folders.map((folder) => (
                <button
                  key={folder.path}
                  type="button"
                  onClick={() => setPrefix(folder.path)}
                  className="flex w-full cursor-pointer items-center justify-between gap-2 rounded-md border border-transparent px-[9px] py-2.5 text-left text-[13px] text-secondary-foreground hover:bg-header"
                >
                  <span className="overflow-hidden text-ellipsis whitespace-nowrap" title={folder.path}>
                    {folder.name} /
                  </span>
                  <span className="text-muted-foreground">{folder.count.toLocaleString()}</span>
                </button>
              ))
            )}
          </div>

          <div className="mt-[18px] flex flex-col">
            <h4 className="mb-2 mt-0 text-[11.5px] font-semibold tracking-[0.6px] text-muted-foreground uppercase">
              Type
            </h4>
            <div className="flex flex-wrap gap-1.5">
              <button
                type="button"
                className={chipClass(ext === '')}
                onClick={() => setExt('')}
              >
                All
              </button>
              {extOptions.map(([value, count]) => (
                <button
                  key={value}
                  type="button"
                  className={chipClass(ext === value)}
                  onClick={() => setExt(ext === value ? '' : value)}
                >
                  .{value} · {count.toLocaleString()}
                </button>
              ))}
            </div>
          </div>
        </aside>
        ) : (
        <PaneRail
          label="Location"
          side="right"
          title="Show the location tree"
          onExpand={() => setTreeOpen(true)}
          className="max-[900px]:hidden"
        />
        )}

        {treeOpen && (
          <PaneSplitter
            width={treeWidth}
            side="left"
            min={160}
            defaultWidth={250}
            onResize={setTreeWidth}
            label="Resize location tree and files table"
            className="max-[900px]:hidden"
          />
        )}

        <div className="flex min-h-0 flex-col overflow-hidden rounded-[18px] border border-border bg-card">
          {error && (
            <ViewError
              message={error}
              onRetry={() => setRetryNonce((value) => value + 1)}
              className="m-2 shrink-0"
            />
          )}
          <div className="flex flex-wrap items-center gap-2 border-b border-border bg-card px-2.5 py-1.5">
            <Button
              type="button"
              size="sm"
              variant="outline"
              disabled={items.length === 0}
              title="Add every file currently loaded to the basket"
              onClick={() => onAddItems?.(items.map(fileBasketItem))}
            >
              Add loaded to basket
            </Button>
            <Select value={category || ALL} onValueChange={(value) => setCategory(value === ALL ? '' : value)}>
              <SelectTrigger className="h-8 max-w-[240px]" aria-label="Category">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALL}>All categories</SelectItem>
                {Object.keys(categoriesFacet).sort().map((label) => (
                  <SelectItem key={label} value={label}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            <Select value={sortChoice} onValueChange={(value) => setSortChoice(value as SortChoice)}>
              <SelectTrigger className="h-8 max-w-[240px]" aria-label="Sort files">
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="relevance">Best match</SelectItem>
                <SelectItem value="name">Name A–Z</SelectItem>
                <SelectItem value="newest">Newest first</SelectItem>
                <SelectItem value="oldest">Oldest first</SelectItem>
                <SelectItem value="largest">Largest first</SelectItem>
                <SelectItem value="smallest">Smallest first</SelectItem>
              </SelectContent>
            </Select>
            <ColumnPicker
              sections={[
                {
                  columns: fileColumns,
                  visible: fileVisibility.visible,
                  onToggle: fileVisibility.toggle,
                },
              ]}
              onShowAll={fileVisibility.showAll}
            />
          </div>

          <Table wrapperClassName="min-h-0 flex-1" className="w-full table-fixed border-collapse text-sm">
            <colgroup>
              {proportionalWidths(visibleFileColumns.map((column) => column.width)).map(
                (width, index) => (
                  <col
                    key={visibleFileColumns[index].key}
                    style={{ width }}
                    data-col-priority={columnPriority(visibleFileColumns[index].key)}
                  />
                ),
              )}
            </colgroup>
            <TableHeader>
              <TableRow className="hover:bg-transparent">
                {visibleFileColumns.map((column) => (
                  <TableHead
                    key={column.key}
                    className={cn(
                      'sticky top-0 z-1 bg-header text-[11px] font-semibold tracking-[0.02em] text-muted-foreground uppercase',
                      column.headClass,
                    )}
                    data-col-priority={columnPriority(column.key)}
                    title={column.headTitle}
                  >
                    {column.label}
                  </TableHead>
                ))}
              </TableRow>
            </TableHeader>
            <TableBody>
              {items.length === 0 ? (
                <TableRow className="hover:bg-transparent">
                  <TableCell colSpan={visibleFileColumns.length} className="px-4 py-10 text-center text-muted-foreground">
                    {loading
                      ? 'Searching…'
                      : error
                        ? 'Files could not be loaded. Use Try again above.'
                        : 'No files match — try a different search.'}
                  </TableCell>
                </TableRow>
              ) : (
                items.map((item) => (
                  <TableRow
                    key={item.id}
                    data-row
                    className="cursor-pointer odd:bg-zebra even:bg-card hover:bg-accent [content-visibility:auto] [contain-intrinsic-size:auto_42px]"
                    aria-label={`Open ${item.name}`}
                    tabIndex={0}
                    onClick={() => onOpenFile(item.id, items.map((entry) => entry.id))}
                    onKeyDown={(event) =>
                      activateRowOnKeyboard(event, () =>
                        onOpenFile(item.id, items.map((entry) => entry.id)),
                      )
                    }
                  >
                    {visibleFileColumns.map((column) => (
                      <TableCell
                        key={column.key}
                        data-col-priority={columnPriority(column.key)}
                        className={cn(LOG_CELL, column.cellClass)}
                      >
                        {column.cell(item)}
                      </TableCell>
                    ))}
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>

          {items.length < total && (
            <div className="flex items-center justify-between gap-3 border-t border-border px-2.5 py-2.5 text-[13px]">
              <span className="text-muted-foreground">
                Showing {items.length.toLocaleString()} of {total.toLocaleString()}
              </span>
              <Button type="button" variant="outline" disabled={appending} onClick={loadMore}>
                {appending ? 'Loading…' : 'Load more'}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
