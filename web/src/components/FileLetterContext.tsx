import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  ExternalLink,
  GitBranch,
  ScanText,
  Search,
  X,
} from 'lucide-react';
import { getFileLetterText, getLetterTrace, type FileLetterText } from '../api';
import type { LetterItem, LetterTrace } from '../types';
import { connectionLabel, letterParty } from '../lib/letterThreads';
import { formatDisplayDate } from '../lib/format';
import { Button } from './ui/button';

// Match the API's resolved-AD-date ordering while keeping dateless rows last.
const letterDate = (letter: LetterItem): number | null => {
  const parsed = Date.parse(letter.date_ad);
  return Number.isNaN(parsed) ? null : parsed;
};

const newestFirst = (a: LetterItem, b: LetterItem): number => {
  const aDate = letterDate(a);
  const bDate = letterDate(b);
  if (aDate === null || bDate === null) {
    if (aDate !== bDate) return aDate === null ? 1 : -1;
    return a.id - b.id;
  }
  return bDate - aDate || a.id - b.id;
};

function highlightMatch(text: string, query: string): React.ReactNode {
  const q = query.trim();
  if (!q) return text;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const parts = text.split(new RegExp(`(${escaped})`, 'ig'));
  return parts.map((part, idx) =>
    idx % 2 === 1 ? (
      <mark key={idx} className="rounded-[3px] bg-[var(--warning-bg)] px-0.5 text-ink">
        {part}
      </mark>
    ) : (
      part
    ),
  );
}

/** Searchable OCR text reader for the indexed letter pages. */
export function LetterTextPanel({ fileId }: { fileId: number }) {
  const [result, setResult] = useState<FileLetterText | null>(null);
  const [error, setError] = useState('');
  const [copied, setCopied] = useState(false);
  const [find, setFind] = useState('');

  useEffect(() => {
    let cancelled = false;
    setResult(null);
    setError('');
    setCopied(false);
    setFind('');
    getFileLetterText(fileId)
      .then((value) => {
        if (!cancelled) setResult(value);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load indexed text.');
      });
    return () => {
      cancelled = true;
    };
  }, [fileId]);

  const pages = useMemo(() => result?.pages ?? [], [result]);
  const filteredPages = useMemo(() => {
    const q = find.trim().toLowerCase();
    if (!q) return pages;
    return pages.filter((p) => p.text.toLowerCase().includes(q));
  }, [pages, find]);

  const allText = useMemo(
    () => pages.map((page) => `Page ${page.page_no}\n${page.text}`.trim()).join('\n\n'),
    [pages],
  );
  const hasText = pages.some((page) => page.text.trim());

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(allText);
      setCopied(true);
      setError('');
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Could not copy text. Select the text below to copy it manually.');
    }
  };

  return (
    <section id="letter-text" className="scroll-mt-4 space-y-3">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h3 className="m-0 flex items-center gap-2 text-[13.5px] font-semibold text-ink">
            <ScanText size={15} className="text-primary" aria-hidden="true" />
            Indexed letter text
          </h3>
          <p className="mt-0.5 mb-0 text-[12px] text-muted-foreground">
            {hasText
              ? `${pages.length} page${pages.length === 1 ? '' : 's'} indexed · search or copy below`
              : 'Optical text extracted from the letter search index'}
          </p>
        </div>
        {hasText && (
          <Button variant="outline" size="sm" onClick={() => void copy()}>
            {copied ? <Check size={13} aria-hidden="true" /> : <Copy size={13} aria-hidden="true" />}
            {copied ? 'Copied' : 'Copy'}
          </Button>
        )}
      </div>

      {hasText && (
        <div className="relative flex items-center">
          <Search
            size={13}
            className="pointer-events-none absolute left-2.5 text-faint"
            aria-hidden="true"
          />
          <input
            type="search"
            value={find}
            onChange={(e) => setFind(e.target.value)}
            placeholder="Find inside text…"
            aria-label="Find inside indexed letter text"
            className="h-8 w-full rounded-lg border border-border bg-background pr-7 pl-8 text-[12.5px] text-ink outline-none transition-colors focus:border-primary [&::-webkit-search-cancel-button]:hidden"
          />
          {find && (
            <button
              type="button"
              onClick={() => setFind('')}
              aria-label="Clear text search"
              className="absolute right-2 cursor-pointer border-0 bg-transparent p-0.5 text-muted-foreground hover:text-ink"
            >
              <X size={13} aria-hidden="true" />
            </button>
          )}
        </div>
      )}

      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-accent-red">
          {error}
        </p>
      )}
      {!result && !error && (
        <div className="space-y-2 py-2">
          <div className="skeleton h-4 w-3/4 rounded" />
          <div className="skeleton h-4 w-full rounded" />
          <div className="skeleton h-4 w-5/6 rounded" />
        </div>
      )}
      {result && !result.available && (
        <p className="m-0 border-t border-border pt-3 text-[12.5px] leading-relaxed text-muted-foreground">
          Text has not been indexed for this file yet. Index it in Letter Search to enable full-text lookup.
        </p>
      )}
      {result?.available && !hasText && (
        <p className="m-0 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
          No text is available for this file
          {result.status === 'processing' ? ' yet — indexing is still running.' : '.'}
        </p>
      )}
      {hasText && filteredPages.length === 0 && (
        <p className="m-0 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
          No pages match “{find}”.
        </p>
      )}
      {hasText && filteredPages.length > 0 && (
        <div className="divide-y divide-border rounded-lg border border-border bg-background/70">
          {filteredPages.map((page) => (
            <div key={page.page_no} className="p-3.5">
              <div className="mb-1.5 flex items-center justify-between text-[11px] font-semibold text-muted-foreground">
                <span className="tabular-nums">Page {page.page_no}</span>
              </div>
              <p className="m-0 select-text whitespace-pre-wrap break-words font-sans text-[13px] leading-[1.65] text-ink/90">
                {highlightMatch(page.text || 'No text available for this page.', find)}
              </p>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

/** Visual correspondence timeline with party names and explicit connection types. */
export function CorrespondenceHistoryPanel({
  letters,
  onOpenLetter,
}: {
  letters: LetterItem[];
  onOpenLetter: (id: number) => void;
}) {
  const [traces, setTraces] = useState<LetterTrace[] | null>(null);
  const [error, setError] = useState('');
  const ids = letters.map((letter) => letter.id).join(',');

  useEffect(() => {
    let cancelled = false;
    setTraces(null);
    setError('');
    const letterIds = ids.split(',').filter(Boolean).map(Number);
    Promise.all(letterIds.map(getLetterTrace))
      .then((value) => {
        if (!cancelled) setTraces(value);
      })
      .catch(() => {
        if (!cancelled) setError('Could not load correspondence history.');
      });
    return () => {
      cancelled = true;
    };
  }, [ids]);

  const history = useMemo(() => {
    const all = new Map<number, LetterItem>();
    for (const trace of traces ?? []) {
      for (const letter of [trace.letter, ...trace.history]) all.set(letter.id, letter);
    }
    return [...all.values()].sort(newestFirst);
  }, [traces]);

  const currentIds = useMemo(() => new Set(letters.map((letter) => letter.id)), [letters]);
  const anchorLetter = letters[0] ?? null;

  return (
    <section id="related-letters" className="scroll-mt-4 space-y-3">
      <div>
        <h3 className="m-0 flex items-center gap-2 text-[13.5px] font-semibold text-ink">
          <GitBranch size={15} className="text-primary" aria-hidden="true" />
          Correspondence timeline
        </h3>
        <p className="mt-0.5 mb-0 text-[12px] text-muted-foreground">
          {traces
            ? `${history.length} connected letter${history.length === 1 ? '' : 's'} · newest to oldest`
            : 'Tracing connected replies and references…'}
        </p>
      </div>

      {error ? (
        <p role="alert" className="m-0 text-[12.5px] text-accent-red">
          {error}
        </p>
      ) : !traces ? (
        <div className="space-y-3 py-1">
          {[0, 1, 2].map((i) => (
            <div key={i} className="flex gap-3">
              <div className="skeleton mt-1 size-2.5 shrink-0 rounded-full" />
              <div className="flex-1 space-y-1.5">
                <div className="skeleton h-3.5 w-2/3 rounded" />
                <div className="skeleton h-3 w-full rounded" />
              </div>
            </div>
          ))}
        </div>
      ) : history.length === 0 ? (
        <p className="m-0 border-t border-border pt-3 text-[12.5px] text-muted-foreground">
          No connected letters found for this file.
        </p>
      ) : (
        <ol className="m-0 list-none space-y-0 p-0">
          {history.map((letter, index) => {
            const isCurrent = currentIds.has(letter.id);
            const url = letter.local.view_url || letter.drive_link;
            const party = letterParty(letter);
            const relation =
              anchorLetter && !isCurrent ? connectionLabel(anchorLetter, letter) : null;
            return (
              <li key={letter.id} className="relative flex gap-3 pb-3.5 last:pb-0">
                <div className="flex w-3 shrink-0 justify-center">
                  <span
                    className={`z-[1] mt-1.5 size-2.5 rounded-full border-2 transition-colors ${
                      isCurrent
                        ? 'border-primary bg-primary'
                        : 'border-border bg-card'
                    }`}
                  />
                  {index < history.length - 1 && (
                    <span className="absolute top-4 bottom-0 w-px bg-border" />
                  )}
                </div>
                <div className="min-w-0 flex-1 border-b border-border/60 pb-3 last:border-b-0 last:pb-0">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => onOpenLetter(letter.id)}
                        className="cursor-pointer truncate border-0 bg-transparent p-0 text-left text-[13px] font-semibold text-primary hover:underline"
                      >
                        {letter.letter_no || letter.sn || `Letter ${letter.row_number}`}
                      </button>
                      {url && (
                        <a
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                          aria-label={`Open ${letter.letter_no || 'letter'} file`}
                          title="Open letter file"
                          className="shrink-0 text-faint transition-colors hover:text-primary"
                        >
                          <ExternalLink size={12} aria-hidden="true" />
                        </a>
                      )}
                    </div>
                    <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">
                      {letter.date_ad ? formatDisplayDate(letter.date_ad) : letter.date_bs || 'No date'}
                    </span>
                  </div>
                  <p className="mt-0.5 mb-1 text-[12.5px] leading-snug text-ink/85">
                    {letter.subject || '(No subject)'}
                  </p>
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[11.5px] text-muted-foreground">
                    <span>{party}</span>
                    {relation && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-ink/75">{relation}</span>
                      </>
                    )}
                    {isCurrent && (
                      <>
                        <span aria-hidden="true">·</span>
                        <span className="font-semibold text-primary">Current file</span>
                      </>
                    )}
                  </div>
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </section>
  );
}

export default function FileLetterContext({
  fileId,
  letters,
  onOpenLetter,
}: {
  fileId: number;
  letters: LetterItem[];
  onOpenLetter: (id: number) => void;
}) {
  if (!letters.length) return null;
  return (
    <div className="space-y-6">
      <CorrespondenceHistoryPanel letters={letters} onOpenLetter={onOpenLetter} />
      <div className="border-t border-border pt-5">
        <LetterTextPanel fileId={fileId} />
      </div>
    </div>
  );
}
