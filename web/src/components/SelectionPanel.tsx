import { useMemo, useState } from 'react';
import { Download, Upload, X } from 'lucide-react';
import { exportSelection } from '../api';
import {
  basketCounts,
  compareLetterBasketItemsNewestFirst,
  selectionPayload,
  type BasketItem,
} from '../basket';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import CollapsiblePanel from './CollapsiblePanel';

interface SelectionPanelProps {
  open: boolean;
  items: BasketItem[];
  onClose: () => void;
  onRemove: (item: BasketItem) => void;
  onClear: () => void;
  onOpenImport?: () => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
}

const KIND_LABEL: Record<BasketItem['kind'], string> = {
  record: 'Record',
  letter: 'Letter',
  file: 'File',
};

/**
 * The web basket: everything ticked in Search / Letters / Pending / Files,
 * grouped for review, with one exit - an export whose parts are ticked at
 * export time (ZIP when several parts or local files are included, else the
 * single part file). The web client is read-only: it never composes or
 * sends email, so there is no draft preview or Outlook action here.
 */
export default function SelectionPanel({
  open,
  items,
  onClose,
  onRemove,
  onClear,
  onOpenImport,
  onNotice,
}: SelectionPanelProps) {
  const [includeExcel, setIncludeExcel] = useState(true);
  const [includeLocal, setIncludeLocal] = useState(true);
  const [includeDrive, setIncludeDrive] = useState(true);
  const [exporting, setExporting] = useState(false);

  const counts = useMemo(() => basketCounts(items), [items]);
  const partCount = Number(includeExcel) + Number(includeLocal) + Number(includeDrive);
  const asZip = includeLocal || partCount > 1;

  if (!open) return null;

  const doExport = async () => {
    if (exporting || items.length === 0 || partCount === 0) return;
    setExporting(true);
    try {
      const { blob, filename } = await exportSelection({
        ...selectionPayload(items),
        include_excel: includeExcel,
        include_local_files: includeLocal,
        include_drive_links: includeDrive,
        include_email_html: false,
      });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      // Some browsers start the download asynchronously; revoking in the
      // same task can cancel it. Keep the object URL alive for that tick.
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      onNotice(`Exported ${filename} (${items.length} item(s)).`);
    } catch (error) {
      onNotice(error instanceof Error ? error.message : 'Export failed.', 'error');
    } finally {
      setExporting(false);
    }
  };

  const grouped = (['record', 'letter', 'file'] as const)
    .map((kind) => {
      const rows = items.filter((item) => item.kind === kind);
      if (kind === 'letter') rows.sort(compareLetterBasketItemsNewestFirst);
      return { kind, rows };
    })
    .filter((group) => group.rows.length > 0);

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent className="w-[min(680px,94vw)] gap-3">
        <DialogHeader>
          <DialogTitle>Selection Basket ({items.length})</DialogTitle>
          <DialogDescription className="text-secondary-foreground">
            {counts.records} record(s) · {counts.letters} letter(s) · {counts.files} file(s)
            {' · '}{counts.local} with a local copy · {counts.drive} with a Drive link
          </DialogDescription>
        </DialogHeader>

        <div className="flex max-h-[45vh] flex-col gap-3 overflow-y-auto pr-1">
          {items.length === 0 ? (
            <p className="m-0 text-sm text-muted-foreground">
              Basket is empty — tick the checkbox on records or letters in
              Search, Letters and Pending, or files in Files (or use “Add visible”).
              Items stay here across tabs until the workbooks reload.
            </p>
          ) : (
            grouped.map((group) => (
              <CollapsiblePanel
                key={group.kind}
                variant="plain"
                title={`${KIND_LABEL[group.kind]}s`}
                subtitle={`(${group.rows.length})`}
                storageKey={`ed-basket-${group.kind}`}
              >
                <div className="flex flex-col gap-1.5">
                {group.rows.map((item) => (
                  <div
                    key={`${item.kind}:${item.id}`}
                    className="flex items-center justify-between gap-2 rounded-md bg-header px-2.5 py-1.5"
                  >
                    <span className="flex min-w-0 flex-col">
                      <span className="truncate text-[13.5px] font-normal" title={item.title}>
                        {item.title}
                      </span>
                      {item.detail && (
                        <span className="truncate text-xs text-muted-foreground">{item.detail}</span>
                      )}
                      {(item.localUrl || item.driveUrl) && <span className="flex gap-3 text-xs">
                        {item.localUrl && <a className="text-primary underline-offset-2 hover:underline" href={item.localUrl} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>Open local copy</a>}
                        {item.driveUrl && <a className="text-primary underline-offset-2 hover:underline" href={item.driveUrl} target="_blank" rel="noreferrer" onClick={(event) => event.stopPropagation()}>Open Drive</a>}
                      </span>}
                    </span>
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      className="size-7 shrink-0"
                      aria-label={`Remove ${item.title} from basket`}
                      onClick={() => onRemove(item)}
                    >
                      <X size={14} aria-hidden="true" />
                    </Button>
                  </div>
                ))}
                </div>
              </CollapsiblePanel>
            ))
          )}
        </div>

        {items.length > 0 && (
          <fieldset className="m-0 flex flex-col gap-2 rounded-md border border-border p-3">
            <legend className="px-1 text-xs font-semibold tracking-wider text-muted-foreground uppercase">
              Export — choose what to include
            </legend>
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-secondary-foreground">
              <Checkbox
                checked={includeExcel}
                onCheckedChange={(checked) => setIncludeExcel(checked === true)}
              />
              Excel log (.xlsx) — selected record &amp; letter rows
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-secondary-foreground">
              <Checkbox
                checked={includeLocal}
                onCheckedChange={(checked) => setIncludeLocal(checked === true)}
              />
              Local copy files — actual files ({counts.local} item(s) with a copy)
            </label>
            <label className="flex cursor-pointer items-center gap-2 text-[13px] text-secondary-foreground">
              <Checkbox
                checked={includeDrive}
                onCheckedChange={(checked) => setIncludeDrive(checked === true)}
              />
              Google Drive links list ({counts.drive} item(s) with a link)
            </label>
            <p className="m-0 text-xs text-muted-foreground">
              {partCount === 0
                ? 'Tick at least one part.'
                : asZip
                  ? 'Downloads as one .zip with the ticked parts.'
                  : 'Downloads as the single ticked file.'}
            </p>
          </fieldset>
        )}

        <div className="flex items-center gap-2">
          <Button
            type="button"
            size="sm"
            variant="outline"
            disabled={items.length === 0}
            onClick={onClear}
          >
            Clear basket
          </Button>
          {onOpenImport && (
            <Button
              type="button"
              size="sm"
              variant="outline"
              onClick={() => {
                onClose();
                onOpenImport();
              }}
            >
              <Upload size={13} aria-hidden="true" /> Import Excel
            </Button>
          )}
          <span className="flex-1" />
          <Button
            type="button"
            size="sm"
            disabled={items.length === 0 || partCount === 0 || exporting}
            onClick={() => void doExport()}
          >
            <Download size={13} aria-hidden="true" /> {exporting ? 'Exporting…' : 'Export'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
