import { useEffect, useId, useState } from 'react';
import {
  AlertCircle,
  Check,
  Download,
  FileSpreadsheet,
  Loader2,
  Upload,
  X,
} from 'lucide-react';
import {
  excelExportUrl,
  excelTemplateUrl,
  importExcel,
  previewExcel,
  type ExcelImportResult,
  type ExcelPreviewResult,
} from '../api';
import { formatSize } from '../lib/format';
import { cn } from '../lib/utils';
import { Button } from './ui/button';
import { Checkbox } from './ui/checkbox';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from './ui/dialog';
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from './ui/select';

interface ExcelDialogProps {
  open: boolean;
  initialTab?: 'import' | 'export';
  onClose: () => void;
  onImported: () => void;
  onNotice: (message: string, kind?: 'ok' | 'error' | 'info') => void;
}

export default function ExcelDialog({
  open,
  initialTab = 'import',
  onClose,
  onImported,
  onNotice,
}: ExcelDialogProps) {
  const inputId = useId();
  const [tab, setTab] = useState<'import' | 'export'>(initialTab);
  const [kind, setKind] = useState<'auto' | 'records' | 'letters'>('auto');
  const [mode, setMode] = useState<'merge' | 'replace'>('merge');
  const [dragging, setDragging] = useState(false);

  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const [preview, setPreview] = useState<ExcelPreviewResult | null>(null);
  const [chosenSheets, setChosenSheets] = useState<string[]>([]);
  const [inspecting, setInspecting] = useState(false);
  const [importing, setImporting] = useState(false);
  const [result, setResult] = useState<ExcelImportResult | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setTab(initialTab);
    setError(null);
    setResult(null);
  }, [open, initialTab]);

  const resetFile = () => {
    setSelectedFile(null);
    setPreview(null);
    setChosenSheets([]);
    setError(null);
    setResult(null);
  };

  const inspectFile = async (file: File, nextKind: 'auto' | 'records' | 'letters' = kind) => {
    setSelectedFile(file);
    setError(null);
    setResult(null);
    setInspecting(true);
    try {
      const info = await previewExcel(file, nextKind);
      setPreview(info);
      setChosenSheets(info.defaultSelected);
      if (info.defaultSelected.length === 0) {
        setError(
          'No recognizable Records or Letters headers were found. Try selecting the dataset manually or downloading a blank template.',
        );
      }
    } catch (err) {
      setPreview(null);
      setChosenSheets([]);
      setError(err instanceof Error ? err.message : 'Could not read spreadsheet.');
    } finally {
      setInspecting(false);
    }
  };

  const handleKindChange = (next: 'auto' | 'records' | 'letters') => {
    setKind(next);
    if (selectedFile) {
      void inspectFile(selectedFile, next);
    }
  };

  const toggleSheet = (name: string) => {
    setChosenSheets((current) =>
      current.includes(name) ? current.filter((item) => item !== name) : [...current, name],
    );
  };

  const selectedRowTotal = (preview?.sheets ?? [])
    .filter((sheet) => chosenSheets.includes(sheet.name))
    .reduce((sum, sheet) => sum + sheet.rowCount, 0);

  const runImport = async () => {
    if (!selectedFile || importing || chosenSheets.length === 0) return;
    setImporting(true);
    setError(null);
    try {
      const res = await importExcel(selectedFile, {
        kind,
        mode,
        sheets: chosenSheets,
      });
      setResult(res);
      onImported();
      const summaryText =
        res.sheets && res.sheets.length > 1
          ? `Imported ${res.imported} new and updated ${res.updated} rows across ${res.sheets.length} sheets.`
          : `Imported ${res.imported} new and updated ${res.updated} ${res.kind} row(s) from ${res.sheet}.`;
      onNotice(summaryText);
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Excel import failed.';
      setError(msg);
      onNotice(msg, 'error');
    } finally {
      setImporting(false);
    }
  };

  const onDropFile = (event: React.DragEvent) => {
    event.preventDefault();
    setDragging(false);
    const file = event.dataTransfer.files?.[0];
    if (file) {
      setTab('import');
      void inspectFile(file);
    }
  };

  return (
    <Dialog open={open} onOpenChange={(next) => { if (!next) onClose(); }}>
      <DialogContent
        className="w-[min(600px,94vw)] gap-4"
        onDragOver={(e) => {
          e.preventDefault();
          setDragging(true);
        }}
        onDragLeave={(e) => {
          if (e.currentTarget.contains(e.relatedTarget as Node | null)) return;
          setDragging(false);
        }}
        onDrop={onDropFile}
      >
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <FileSpreadsheet size={18} className="shrink-0 text-accent-blue" aria-hidden="true" />
            <span>Excel Import &amp; Export</span>
          </DialogTitle>
          <DialogDescription className="text-secondary-foreground">
            Upload .xlsx, .xlsm, .xls, or .csv sheets to preview and import into search, or export the live register.
          </DialogDescription>
        </DialogHeader>

        <div
          className="inline-flex w-fit items-center gap-1 rounded-[10px] border border-border bg-secondary p-1"
          role="tablist"
          aria-label="Excel action"
        >
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'import'}
            onClick={() => setTab('import')}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border-0 px-3 py-1.5 text-[12.5px] font-semibold transition-colors',
              tab === 'import'
                ? 'bg-card text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'bg-transparent text-muted-foreground hover:text-ink',
            )}
          >
            <Upload size={13} aria-hidden="true" />
            Import
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'export'}
            onClick={() => setTab('export')}
            className={cn(
              'inline-flex cursor-pointer items-center gap-1.5 rounded-[7px] border-0 px-3 py-1.5 text-[12.5px] font-semibold transition-colors',
              tab === 'export'
                ? 'bg-card text-ink shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                : 'bg-transparent text-muted-foreground hover:text-ink',
            )}
          >
            <Download size={13} aria-hidden="true" />
            Export
          </button>
        </div>

        {tab === 'import' ? (
          <section className="flex flex-col gap-3">
            <div className="grid grid-cols-2 gap-2.5 max-[480px]:grid-cols-1">
              <label className="flex flex-col gap-1 text-[12px] text-secondary-foreground">
                <span>Dataset detection</span>
                <Select
                  value={kind}
                  onValueChange={(v) => handleKindChange(v as 'auto' | 'records' | 'letters')}
                >
                  <SelectTrigger className="h-8 text-[12.5px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="auto">Auto-detect sheets</SelectItem>
                    <SelectItem value="records">Records log</SelectItem>
                    <SelectItem value="letters">Letters log</SelectItem>
                  </SelectContent>
                </Select>
              </label>
              <label className="flex flex-col gap-1 text-[12px] text-secondary-foreground">
                <span>Import mode</span>
                <Select value={mode} onValueChange={(v) => setMode(v as 'merge' | 'replace')}>
                  <SelectTrigger className="h-8 text-[12.5px]">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="merge">Merge (update matching)</SelectItem>
                    <SelectItem value="replace">Replace dataset</SelectItem>
                  </SelectContent>
                </Select>
              </label>
            </div>

            <input
              id={inputId}
              type="file"
              accept=".xlsx,.xlsm,.xls,.csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.ms-excel,text/csv"
              className="sr-only"
              onChange={(event) => {
                const file = event.target.files?.[0];
                event.target.value = '';
                if (file) void inspectFile(file);
              }}
            />

            {!selectedFile ? (
              <label
                htmlFor={inputId}
                className={cn(
                  'flex cursor-pointer flex-col items-center justify-center gap-2 rounded-[11px] border border-dashed border-input bg-secondary px-4 py-7 text-center transition-colors hover:border-primary hover:bg-accent/50',
                  dragging && 'border-primary bg-accent',
                )}
              >
                <span className="flex size-10 items-center justify-center rounded-full bg-link-blue text-accent-blue">
                  <Upload size={18} aria-hidden="true" />
                </span>
                <span className="text-[13.5px] font-semibold text-ink">
                  Drop a spreadsheet here or choose a file
                </span>
                <span className="text-[12px] text-muted-foreground">
                  Supports .xlsx, .xlsm, .xls, and .csv up to 10 MB · multi-sheet workbooks supported
                </span>
                <span className="mt-1 inline-flex h-8 items-center gap-1.5 rounded-full bg-primary px-4 text-[12.5px] font-semibold text-primary-foreground">
                  <Upload size={13} aria-hidden="true" />
                  Choose Excel file
                </span>
              </label>
            ) : (
              <div className="flex flex-col gap-2.5 rounded-[11px] border border-border bg-secondary p-3">
                <div className="flex items-center gap-2">
                  <FileSpreadsheet size={16} className="shrink-0 text-accent-blue" aria-hidden="true" />
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-[13px] font-semibold text-ink">
                      {selectedFile.name}
                    </div>
                    <div className="text-[11.5px] text-muted-foreground tabular-nums">
                      {formatSize(selectedFile.size)}
                      {preview ? ` · ${preview.sheets.length} sheet${preview.sheets.length === 1 ? '' : 's'}` : ''}
                    </div>
                  </div>
                  <label
                    htmlFor={inputId}
                    className="inline-flex h-7 cursor-pointer items-center rounded-full border border-border bg-card px-2.5 text-[12px] text-secondary-foreground hover:border-input hover:text-ink"
                  >
                    Change file
                  </label>
                  <button
                    type="button"
                    aria-label="Remove selected file"
                    onClick={resetFile}
                    className="inline-flex size-7 cursor-pointer items-center justify-center rounded-full border-0 bg-transparent text-muted-foreground hover:bg-card hover:text-ink"
                  >
                    <X size={14} aria-hidden="true" />
                  </button>
                </div>

                {inspecting ? (
                  <div className="flex items-center gap-2 py-4 text-[12.5px] text-muted-foreground">
                    <Loader2 size={15} className="animate-[spin_0.9s_linear_infinite]" aria-hidden="true" />
                    Inspecting workbook sheets…
                  </div>
                ) : preview && preview.sheets.length > 0 ? (
                  <div className="flex flex-col gap-1.5">
                    {preview.sheets.map((sheet) => {
                      const recognized = sheet.kind !== 'unknown';
                      const checked = chosenSheets.includes(sheet.name);
                      return (
                        <label
                          key={sheet.name}
                          className={cn(
                            'flex items-start gap-2.5 rounded-[8px] border border-border bg-card px-3 py-2 text-left transition-colors',
                            recognized && sheet.rowCount > 0 ? 'cursor-pointer hover:border-input' : 'opacity-65',
                            checked && 'border-primary/50 bg-accent/35',
                          )}
                        >
                          <Checkbox
                            className="mt-0.5"
                            checked={checked}
                            disabled={!recognized || sheet.rowCount === 0}
                            onCheckedChange={() => toggleSheet(sheet.name)}
                            aria-label={`Include sheet ${sheet.name}`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[12.5px]">
                              <span className="font-semibold text-ink">{sheet.name}</span>
                              <span className="text-muted-foreground">·</span>
                              <span className={cn(recognized ? 'text-accent-blue' : 'text-muted-foreground')}>
                                {recognized
                                  ? sheet.kind === 'records'
                                    ? 'Records'
                                    : 'Letters'
                                  : 'Unrecognized headers'}
                              </span>
                              <span className="text-muted-foreground">·</span>
                              <span className="tabular-nums text-muted-foreground">
                                {sheet.rowCount.toLocaleString()} row{sheet.rowCount === 1 ? '' : 's'}
                              </span>
                            </div>
                            {sheet.matchedColumns.length > 0 && (
                              <div className="mt-0.5 truncate text-[11px] text-faint">
                                Header row {sheet.headerRow}: {sheet.matchedColumns.slice(0, 6).join(', ')}
                                {sheet.matchedColumns.length > 6 ? ` +${sheet.matchedColumns.length - 6}` : ''}
                              </div>
                            )}
                          </div>
                        </label>
                      );
                    })}
                  </div>
                ) : null}

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                  <span className="text-[11.5px] text-muted-foreground">
                    {chosenSheets.length > 0
                      ? `${chosenSheets.length} sheet${chosenSheets.length === 1 ? '' : 's'} selected · ${mode === 'replace' ? 'replaces existing rows' : 'updates matching rows'}`
                      : 'Select at least one recognized sheet to import.'}
                  </span>
                  <Button
                    type="button"
                    size="sm"
                    disabled={importing || inspecting || chosenSheets.length === 0}
                    onClick={() => void runImport()}
                  >
                    {importing ? (
                      <Loader2 size={13} className="animate-[spin_0.9s_linear_infinite]" aria-hidden="true" />
                    ) : (
                      <Upload size={13} aria-hidden="true" />
                    )}
                    {importing
                      ? 'Importing…'
                      : `Import ${selectedRowTotal.toLocaleString()} row${selectedRowTotal === 1 ? '' : 's'}`}
                  </Button>
                </div>
              </div>
            )}

            {error && (
              <p className="m-0 flex items-start gap-2 rounded-[8px] border border-[var(--pill-red-border)] bg-danger-bg px-3 py-2 text-[12.5px] text-accent-red">
                <AlertCircle size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <span>{error}</span>
              </p>
            )}
            {result && (
              <div className="flex items-start gap-2 rounded-[8px] border border-[var(--pill-green-border)] bg-success-bg px-3 py-2 text-[12.5px] text-accent-green">
                <Check size={15} className="mt-0.5 shrink-0" aria-hidden="true" />
                <div>
                  <strong>{result.sheet}</strong> ({result.mode}): +{result.imported} added, {result.updated} updated
                  {result.skipped > 0 ? `, ${result.skipped} skipped` : ''}.
                  <div className="mt-0.5 text-[11.5px] opacity-85 tabular-nums">
                    Workspace totals: {result.totals.records} records · {result.totals.letters} letters · {result.totals.files} files
                  </div>
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2.5 text-[12px] text-muted-foreground">
              <span>Need a blank template?</span>
              <a className="text-primary hover:underline" href={excelTemplateUrl('records')} download>
                Records (.xlsx)
              </a>
              <a className="text-primary hover:underline" href={excelTemplateUrl('letters')} download>
                Letters (.xlsx)
              </a>
            </div>
          </section>
        ) : (
          <section className="flex flex-col gap-3">
            <p className="m-0 text-[13px] text-secondary-foreground">
              Download the current workspace as an Excel workbook (.xlsx). You can re-import exported workbooks anytime on the Import tab.
            </p>
            <div className="flex flex-wrap gap-2">
              {([
                ['all', 'All sheets'],
                ['records', 'Records'],
                ['letters', 'Letters'],
                ['files', 'Files'],
              ] as const).map(([scope, label]) => (
                <Button key={scope} asChild size="sm" variant={scope === 'all' ? 'default' : 'outline'}>
                  <a href={excelExportUrl(scope)} download>
                    <Download size={13} aria-hidden="true" />
                    {label}
                  </a>
                </Button>
              ))}
            </div>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 border-t border-border pt-2.5 text-[12px] text-muted-foreground">
              <span>Blank templates:</span>
              <a className="text-primary hover:underline" href={excelTemplateUrl('records')} download>
                Records template (.xlsx)
              </a>
              <a className="text-primary hover:underline" href={excelTemplateUrl('letters')} download>
                Letters template (.xlsx)
              </a>
            </div>
          </section>
        )}
      </DialogContent>
    </Dialog>
  );
}
