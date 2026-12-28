# DistroBGC

Transmittal email distributor for document controllers.

Reads three transmittal log workbooks (Drawings / Documents / Materials, each
with a LOT-1 and LOT-2 sheet), resolves Google-Drive links through a master
`GDLinks` database, resolves local file and folder copies, and lets you:

- **Main tab** — filter by category, LOT-1/LOT-2, status and free text; inspect
  records in an 8-column table; preview the exact email fragment (WYSIWYG) or
  toggle the same pane to the selected local PDF;
  **Copy HTML**, **Compose Email** (single) and **Compose All** (bulk) via
  Outlook; click a Drive pill to open the link (`Ctrl+click` opens the local
  copy); click Rev / File-No to open the local folder; pick Approved vs
  Distributed from the Local Files menu.
- **Pending tab** — a selectable list of pending items (drawings, documents,
  materials and correspondence letters in one table, grouped by LOT and
  category, with transmittal records oldest-first and correspondence letters
  newest-first, plus staleness badges; a red dot appears on the tab once any
  item is ≥ 15 days old) beside the dark dashboard preview. Filter by
  category / LOT / status / search — including a **Correspondence Letters
  Only** category (letters otherwise join only "All Categories", and can be
  excluded with the **Letters** toggle). Pick **one row** (click), **several
  rows** (Ctrl+click / Shift-range on desktop, checkboxes on web), a whole
  **Quick-select** kind (all displayed, drawings, documents, materials,
  letters, stale) or a whole **section / LOT band** (web), and the preview
  switches to exactly those items: **Compose Selected** emails the picked
  rows, **Compose All** emails everything the filters display (so picking a
  category — or Letters Only — emails documents only, letters only, …), and
  **Copy HTML** copies whichever preview is showing. Picked rows can also be
  added to the basket (**Add Selected**). The web board calls
  `POST /api/emails/pending` with explicit record/letter ids for every
  scope; its filter mode gained `include_letters` / `letters_only`.
- **Letters tab** — correspondence from `Incoming-Outgoing_Letters_Logs.xlsm`
  (all six sheets: ALL-OUT + five incoming desks): search/filter by
  direction, sheet, status, LOT and a **Pending only** mode (newest first,
  stale badge), AD **and** BS dates (BS derived with an embedded official
  calendar table; the few BS dates typed into the DATE_AD column are
  detected and converted back), the full correspondence **history** through
  `IN_RESPONSE_TO` (newest first, the selected letter highlighted and each
  row colour-coded as reply / earlier / same number), **Copy HTML /
  Compose Email** for the selected letter (the mail links the letter number
  to its Drive copy, highlights the subject, lists reply references and
  repeats the chain at the bottom, current letter marked), and
  Drive/local pills exactly like transmittal records (the detail pane's
  Drive file and local copy are clickable too, and its Web/PDF toggle shows
  the letter page or the local PDF in place) — local copies resolve
  through the `LETTER_NO` hyperlink embedded in the workbook, Drive links
  through the master database filename convention (`LASA/…/223` →
  `LASA-…-223.pdf/.zip`).
- **Basket tab (desktop) / Selection basket (web)** — search anywhere, then
  gather records, letters and standalone files into one basket: tick rows in
  the web Search/Letters/Files tables (or **Add Selected** / **Add Visible**
  on the desktop Main/Letters tabs, with Ctrl+click multi-select), plus
  **Add Files…** from disk on the desktop. The basket persists across tabs
  and searches (web clears it when the workbooks reload, since snapshot ids
  can shift). From the basket you can **Compose Email** — one Outlook draft
  mixing drawings, documents/materials, letters and files in kind sections,
  Drive links in the body, never local paths — and **Export…**, choosing at
  export time what to include: the selected Excel log rows
  (`selected_log.xlsx`: Summary, per-category sheets, `Letters`, `Files`,
  `Drive_Links`), the actual local copy files, the Google Drive links list,
  and/or the email HTML. Letter rows in the basket and the exported
  `Letters` sheet are newest-first by AD date (dateless last), while the
  basket itself retains selection order. Several parts (or local files)
  export as one `.zip` with a `README.txt` manifest; a single part exports
  as itself. Missing local copies are named, never silently dropped. The same
  core backs `POST /api/emails/selection` and `POST /api/export/selection`.
- **Sync Links** — scans the Drive folders, shows live progress, and atomically
  rewrites the master database. A partial, cancelled or implausibly-empty scan
  never overwrites it; the scan can be cancelled mid-run (desktop dialog, web
  panel and `POST /api/sync-links/{id}/cancel`). The same sync also runs
  headless as `python -m infra.gdrive`, which additionally writes a
  `Drive_Files_Master.csv` backup beside the master file.
- **Auto-refresh** — a watcher reloads data when a workbook changes (debounced,
  queued while a load is running). A source that fails to load keeps its
  previous rows. Window geometry persists across runs.

## Quick start

Prerequisites: **Windows** and **[uv](https://astral.sh/uv)** (it manages the
Python ≥ 3.12 interpreter). **Bun** is only needed for web development.

```bat
copy .env.example .env
```

Adjust the paths in `.env` if needed (every setting is optional; the built-in
defaults point at `E:\BG-50KM\…`), then either double-click **`start.bat`** or
run from a terminal:

```bat
uv run python main.py
```

`start.bat` prefers `uv run python`, falls back to `.venv\Scripts\python.exe`,
and pauses on errors so a double-click launch shows them. `start.bat --check`
verifies the Python environment and that `main.py` imports, exiting `0` (ok)
or `1` (failed) without opening the GUI.

Optional servers:

```bat
uv run uvicorn api.app:app --port 8000     # API (also serves the built web client)
cd web && bun install && bun run dev       # web dev server on http://localhost:5173
```

## 1. Tech stack

| Choice | Why |
|---|---|
| PyQt6 + PyQt6-WebEngine | Native desktop; WebEngine previews render like Outlook |
| FastAPI + uvicorn | HTTP layer beside the desktop; same core, second front door |
| Vite + React + TypeScript (Bun) | Web exploration client (Dashboard/Search/Pending/Letters/Files), served by FastAPI in production |
| python-calamine | Fastest reader for the large `.xlsm` logs |
| openpyxl | Reads and rewrites the master database while preserving VBA |
| google-api-python-client | Drive scan for Sync Links |
| stdlib only otherwise | Settings, typed errors, atomic writes — no extra deps |
| pytest | Headless tests for the domain, email output, integrity rules and the API |

## 2. Folder structure

```
.
├── main.py                 # bootstrap only (<50 lines)
├── start.bat               # Windows launcher (uv → .venv fallback); --check = smoke test
├── config.py               # THE single source of truth: workbooks, columns,
│                           #   sheet schemas (fields/headers/rules), pending
│                           #   thresholds, email brand, env settings
├── conftest.py             # pytest sys.path bootstrap
├── domain/                 # pure Python, ZERO Qt and ZERO IO
│   ├── models.py           # DataRecord (18 fields), Row, LocalFileTarget(s)
│   ├── rules.py            # identity, links, LOTs, text coercion, ageing, folders
│   ├── query.py            # RecordQuery + apply() + status options (ONE filter)
│   ├── letters.py          # facade re-exporting the four modules below
│   ├── letter_models.py    # LetterRecord, dates, pending, Drive stem variants
│   ├── letter_query.py     # LetterQuery + apply_letters + sort/filter
│   ├── letter_trace.py     # LetterIndex: the IN_RESPONSE_TO trace graph
│   ├── letter_write.py     # LetterPatch, validation, backfill rules (pure)
│   ├── selection.py        # basket identity keys + export part choices (pure)
│   ├── letter_search.py    # doc-search routing/normalise/chunking/boxes (pure)
│   └── bs_calendar.py      # BS↔AD conversion (embedded 2070–2100 table)
├── email_templates/        # single owner for ALL outgoing HTML
│   ├── engine.py           # Outlook-safe primitives: MSO resets, cells, cards,
│   │                       #   tables, pills, shells. Every hack documented.
│   ├── dashboard_table.py  # shared dark pending/letters table+card renderer
│   ├── pending.py          # pending dashboard builders
│   ├── letter.py           # single-letter email + history section
│   ├── single.py           # single-record email builders
│   ├── bulk.py             # bulk + mixed-selection email builders
│   └── templates.py        # facade re-exporting every builder above
├── services/               # use-cases, no Qt
│   ├── data_service.py     # DataLoaderThread: parallel load, mtime parse cache,
│   │                       #   link + local-target resolution off the GUI thread
│   ├── letters_service.py  # LettersLoaderThread + load_letters_sync (same rules)
│   ├── email_service.py    # compose_single / bulk / pending / selection + no-leak guard
│   ├── selection_service.py# the basket: records + letters + files, deduped by key
│   ├── export_service.py   # export orchestration both front doors call
│   └── letter_search_service.py # web-only letter-PDF OCR index + search jobs
├── infra/                  # IO adapters
│   ├── sheet_reader.py     # whole-sheet-as-object reader: calamine Table +
│   │                       #   OOXML hyperlink side channel, schema-driven
│   ├── excel.py            # transmittal load via sheet_reader, GDLinks read/
│   │                       #   write via GDLINKS_SCHEMA, atomic writer
│   ├── letters_excel.py    # letters via sheet_reader (calamine + hyperlink
│   │                       #   side channel, openpyxl fallback), Drive index
│   ├── ooxml.py            # low-level OOXML machinery: XML helpers, sheet
│   │                       #   rels, shared strings, verify read-back
│   ├── letters_writer.py   # surgical OOXML write-back (LINK/FILEPATH/DATE_BS, edits) + CLI
│   ├── master_index.py     # GDLinks index: exact ID > serial > unique identity;
│   │                       #   ambiguous → blank; roles never cross
│   ├── gdrive.py           # Drive scan: retry/batching, dedupe, cancel, CLI (no Qt)
│   ├── local_open.py       # local-copy resolution + Explorer/system openers
│   ├── outlook.py          # cscript/VBScript dispatch (Display before HTMLBody)
│   ├── clipboard.py        # CF_HTML payload
│   ├── watcher.py          # shared DebouncedPoller + Qt FileWatcherThread adapter
│   ├── qtcompat.py         # one Qt shim so the core stays importable headless
│   ├── file_index.py       # SQLite index (FTS5) over the document trees + watcher
│   ├── docsearch_ocr.py    # lazy OCR adapters: LiteParse/OCRia-nano, Paddle
│   │                       #   probe (PP-LCNet), UVDoc unwarp, PP-OCRv6 fallback
│   ├── docsearch_store.py  # letter-search SQLite store (FTS5 + compressed boxes)
│   ├── exporter.py         # basket export writer: Excel log, local files, Drive links, email HTML
│   ├── app_restart.py      # pure relaunch command builder (spawn/quit stays in the window)
│   └── server_process.py   # FastAPI + Bun/Vite sidecar lifecycle and log capture
├── ui/                     # presentation only — composes, never computes
│   ├── tokens.py           # the Qt palette / fonts / spacing
│   ├── theme.py            # QSS built from tokens
│   ├── widgets.py          # widget kit: cards, bars, footers, buttons, placeholders
│   ├── filter_bar.py       # shared Category/LOT/Status/search bar
│   ├── tab_builders.py     # Main tab construction + PendingTab assembly for the window
│   ├── models.py           # BaseTableModel + record/letter/pending models + one filter proxy
│   ├── delegate.py         # pill painting AND the one "open the thing" click flow
│   ├── pending_tab.py      # Pending tab: selectable records+letters list, scoped email preview
│   ├── letters_tab.py      # Letters tab: table model, filters, detail/trace pane
│   ├── basket_tab.py       # Basket tab: grouped list, mixed-email preview, actions
│   ├── export_dialog.py    # Export dialog: tick the parts to include
│   ├── letter_edit_dialog.py  # Edit Letter form (dropdowns + letter autocomplete)
│   ├── dialogs.py          # SyncProgressDialog
│   ├── errors.py           # the only place that raises a QMessageBox
│   ├── tasks.py            # TaskRunner (QThreadPool) + declarative BusyState
│   ├── web_page.py         # external links open in the system browser
│   ├── server_tab.py       # Server tab: sidecar status, Reload App, browser shortcuts, live logs
│   └── main_window.py      # layout assembly and signal routing
├── api/                    # FastAPI layer — second presentation tier, no Qt
│   ├── app.py              # create_app, lifespan, middleware, SSE, static hosting
│   ├── deps.py             # shared holders + snapshot-id/dedupe/job helpers
│   ├── http_files.py       # file streaming responses (inline/embed/attachment)
│   ├── routes/             # records, letters, files, emails, sync routers
│   │                       #   (registration order is behaviour — see app.py)
│   ├── store.py            # loaded snapshot + debounced watcher + event bus
│   ├── schemas.py          # facade re-exporting the modules below
│   └── schemas_*.py        # common/records/letters/dashboard/files wire models
│                           #   (local paths never leave the server)
├── web/                    # Vite + React + TS client (Bun); see §8
│   ├── src/api.ts          # typed client for records/letters/files/export
│   ├── src/lib/format.ts   # shared size/date/capitalize/category formatting
│   ├── src/App.tsx         # shell: sidebar tabs, command palette, theme/density, basket
│   ├── src/components/     # DashboardView, SearchView, PendingView, LettersView,
│   │                       #   FilesView, FileViewer, SelectionPanel, RecordTable,
│   │                       #   RecordDetail, CommandPalette, Splitter,
│   │                       #   ExperienceMagicView
│   └── src/components/letters/  # LetterDetail, LetterEditModal, LetterParts
├── tools/scorer.py         # per-module LOC report
└── tests/                  # headless tests + golden HTML snapshots (tests/golden/)
```

**Layer rule:** `ui → services → domain ← infra`, `email_templates → domain`,
everything may read `config`. `api` is a second presentation tier with the
same downward-only rights as `ui` (and neither core layers nor `ui` may
import it, so the desktop runs with no server present). `domain/` and
`services/` import no Qt widgets and no spreadsheet or network libraries,
and run without a display. The rule is enforced by
`tests/test_architecture.py`, not just documented.

## 3. How data flows

```
 .xlsm logs (calamine) ─┐
 GDLinks.xlsx ──────────┼─▶ DataLoaderThread ─▶ DataRecord[] ─▶ Row{record, link, approved, targets}
                        │        │  (thread pool, config order; local targets resolved here)
                        │        ▼
                        │   MainWindow._records ─┬─ RecordQuery.apply ─▶ RecordTableModel ─▶ table
                        │                        ├─ selection ─▶ compose_single ─▶ preview == Outlook draft
                        │                        └─ pending ────▶ compose_pending_draft ─▶ dark view
                        └─ FileWatcherThread ─▶ auto reload (failed sources preserved)
```

The guarantees that matter, and where each one is tested:

| Rule | Test |
|---|---|
| Link precedence: exact Drive ID → unique identity → cached cell | `test_link_precedence.py` |
| Ambiguous match resolves to blank, never a coin flip | `test_link_precedence.py` |
| Approved and distributed roles never cross | `test_link_precedence.py` |
| A failed workbook keeps its previous rows | `test_link_precedence.py` |
| Partial Drive scans never overwrite the master database | `test_data_integrity.py` |
| Every disk commit is `mkstemp` + `os.replace` | `test_data_integrity.py` |
| Unchanged workbooks are not re-parsed | `test_data_integrity.py` |
| The watcher emits once, after a quiet period | `test_data_integrity.py` |
| Local paths can never reach outgoing HTML | `test_email_service.py` |
| The email templates are byte-identical to the goldens | `test_golden_email.py` |
| Outlook's `mso-*` workarounds stay in place | `test_architecture.py` |

## 4. Running it

See [Quick start](#quick-start) for the desktop app and the optional servers.

Every setting is optional and comes from the environment or `.env` (real
environment variables win). The built-in defaults point at `E:\BG-50KM\…`;
`.env.example` documents them all. The main ones:
`DRIVE_MASTER_DATABASE_PATH`, `SERVICE_ACCOUNT_JSON`, `IDS_JSON`,
`LETTERS_WORKBOOK_PATH`.
Relative values are resolved against the app directory, not the process
working directory. `GDRIVE_SYNC_WORKERS` caps the parallel Drive scans
(default 8, max 16; `--workers` on the CLI overrides it).

Headless sync (no Qt):

```bash
uv run python -m infra.gdrive                 # defaults from config/env
uv run python -m infra.gdrive --no-csv        # skip the CSV backup
uv run python -m infra.gdrive --csv D:\backup.csv --workers 4
```

Exit codes: `0` synced, `1` failed (master untouched), `130` cancelled.

## 5. Development

```bash
uv run python -m pytest tests -q                  # the suite; no display needed
uv run python -m ruff check .                     # lint
uv run python -m ruff format --check .            # format
uv run python -m mypy --strict domain/ config.py  # types on the pure core
uv run python tools/scorer.py                     # per-module LOC report
```

Coverage: `uv run python -m pytest --cov=domain --cov=config --cov=services`.

Two tests need real PyQt6 and are skipped without it:
`test_watcher_emits_only_after_the_debounce_window` and
`test_watcher_stop_is_responsive` (the headless `QThread` stub's `start()` is
a no-op, so a thread test would silently pass).

## 6. Adding a feature

**New workbook category** — add a `WorkbookSpec(...)` to
`config._workbook_defaults()`. Tabs, filters, pending groups and email
subjects pick it up automatically.

**New table column** — add a `ColumnSpec(...)` to `config.COLUMNS`. The Qt
table, the bulk email and the click behaviour all follow. Set
`show_in_email=False` if the column holds anything local.

**New email type** — build it in `email_templates/templates.py` from the
primitives in `engine.py`, expose `compose_<name>() -> (subject, fragment)`
from `services/email_service.py`, and wire a button in `ui/main_window.py`.
The window never builds HTML itself.

**New filter dimension** — extend `RecordQuery` and `apply_query` in
`domain/query.py`, then read the new field in the window.

## 7. Notes and known limitations

- **The watcher polls rather than using `QFileSystemWatcher`.** The logs live
  on a mapped network drive where native change notification is unreliable,
  and the watcher must notice a workbook being *deleted* and later
  re-created, which `QFileSystemWatcher` cannot do for a path that does not
  exist. A 2 s `stat` poll is cheap; correctness wins.
- **`master_identity` needs a word boundary before `Rev`.** An
  underscore-joined token such as `010_Rev-7` is not read as a revision and
  falls back to the first number in the name. This is inherited behaviour,
  pinned by a test, and harmless in practice — a stray "revision 2" never
  matches a real `Rev.0/1/2` for the same file, so the row fails to resolve
  rather than binding to the wrong document.
- **`services/data_service.py` needs real workbooks for full coverage.** It
  is almost entirely threading and calamine calls; the parts worth testing in
  isolation (the parse cache, the merge rule) are covered directly.

## 8. FastAPI + web client

The desktop app is unchanged; beside it now sits an HTTP layer and a web
client built on exactly the same core, so both front doors agree on every
filter result and every email byte:

```
PyQt6 desktop  ──direct calls──┐
                               ├─▶ domain / services / infra (one core)
Vite+React web ──HTTP/JSON──▶ api/ (FastAPI) ─┘        ▲
                     └── SSE live-reload ──────────────┘
```

- `services/data_service.load_records_sync()` is the single loader both
  tiers run (the Qt thread is now a thin signal adapter over it); the API
  store adds the same failed-source merge, a debounced watcher, and an SSE
  bus, so browsers refresh themselves when a workbook changes on disk.
- Filtering is `domain.query.apply` and composing is
  `services.email_service` — the API adds transport only. The parity is
  asserted byte-for-byte in `tests/test_api.py`.
- Local paths never reach the wire: a record's `local` object carries only
  existence flags and filenames. Opening Explorer stays desktop-only;
  browsers get copy-HTML, `.eml` download, and (when the server is your own
  Windows machine) server-side Outlook compose, gated by
  `API_OUTLOOK_ENABLED` (default on, loopback deployment).
- There is no auth: this is a single-user tool. Bind loopback (default) or
  a trusted LAN only.

### Design system (Apple)

The web client wears one design language, taken from Apple's product-page
grammar and transposed to a dense document-control tool. Every value lives
in `web/src/globals.css`; components only reference tokens or Tailwind
classes that map to them, so light and dark stay in step.

- **One accent.** Action Blue `#0066cc` (Sky Link Blue `#2997ff` in dark)
  marks anything interactive: links, primary pills, the focus ring, the
  selection bar on a chosen row. Urgency keeps its own colour — red for
  stale, amber for pending, green for approved — and storage destinations
  stay neutral grey.
- **Surfaces, not shadows.** The ladder alternates parchment canvas
  (`#f5f5f7`) → white card → pearl utility fill (`#fafafc`), separated by
  1px hairlines (`#e0e0e0`). Cards carry no shadow at all; the single soft
  product shadow (`shadow-pop`) is reserved for things that genuinely
  float: menus, dialogs, popovers, the command palette, toasts.
- **Radius grammar.** 8px (controls, chips, table rows), 11px (menu /
  toolbar panels), 18px (content cards), full pill (primary actions,
  badges, segmented controls). Nothing in between, and full-bleed bands
  are never rounded.
- **Type.** `system-ui` / SF Pro first, with Inter and IBM Plex Sans as
  stand-ins. Weights are 400 / 600 / 700 only — never 500. Display sizes
  (17px and up) carry negative tracking (`-0.018em` at page titles,
  `-0.022em` for body copy); dense 11–13px chrome stays close to neutral.
  Body copy is 17px/1.47 through `.prose-apple`.
- **The black bar.** The global nav is the one true black surface
  (`--nav-bg`, `bg-nav`); the left rail is parchment with an active row
  that becomes a white card. Nothing else in the app is black.
- **Pill vs rect.** Primary and CTA actions are pills that note the press
  with `active:scale(0.95)`; utility buttons in toolbars are 11px
  capsules with a 3px pearl ring; icon-only buttons are 8px squares.

Practical rules when editing the web client:

- Do not introduce hex colours in components. Add or reuse a token in
  `globals.css` (`--accent-*`, `--ink`, `--faint`, `--divider-soft`, …)
  and reference it as `var(--token)` or through the `@theme inline` map.
- Do not add `shadow-sm`/`shadow-md` to cards or buttons; use a hairline
  border. `shadow-pop` is for overlays only.
- Density is a user setting (`comfortable` | `compact`); it changes row
  padding via `--row-py`, never font size or the design language itself.

**Serving real correspondence — use HTTPS.** The dev servers (Vite on
`:5173`, plain uvicorn on `:8000`) are plain HTTP, so browsers mark them
"Not secure". That is acceptable for development, but before the client is
used for actual letters:

- Terminate TLS in front of the API with a reverse proxy (Caddy, nginx,
  IIS) holding a trusted certificate, and redirect plain HTTP to HTTPS.
- Serve the built bundle and the document endpoints (`/api/files/…`,
  `/api/letters/…/local`) from that same HTTPS origin, and re-check that
  direct document URLs still enforce their access checks through the
  proxy (no open redirects, no cross-origin caching of file responses).
- Keep the API bound to loopback or the trusted LAN; never expose
  `:8000` itself to the internet — there is no auth layer.

Run it:

```bash
# terminal 1 — API (serves the built web client too, once built)
uv run uvicorn api.app:app --port 8000        # or: uv run python -m api

# terminal 2 — web dev server (proxies /api to :8000)
cd web && bun install && bun run dev          # http://localhost:5173

# production build (then just terminal 1, open http://127.0.0.1:8000)
cd web && bun run build
```

**Or just run the desktop app** (`uv run python main.py`): it launches both
servers beside itself (uvicorn on `API_PORT`, Vite via Bun on `WEB_PORT`,
running `bun install` first when `web/node_modules` is missing) and stops
them when the window closes. The **Server tab** shows each server's status
and PID, buttons to open the web UI / API docs in your browser, restart and
start/stop controls, and the merged live log of both processes (filterable
by source, tail-following). Missing bun/uvicorn or a busy port is reported
in that log — the desktop workflow itself never depends on the sidecars.

The web client is an **exploration tool** (composing stays on the desktop)
with sidebar navigation and direct **Letters / Drawings / Documents /
Materials** shortcuts, a **Ctrl/⌘+K command palette** over records and
files, and light/dark + density settings (persisted): a **Dashboard** tab
(KPI cards, status donut, received/files trend areas, pending-ageing
buckets, category×LOT stacked bars — Recharts, all clickable — plus
per-category cards and the longest-pending list), a **Search** tab
(whole-dataset search, category/status/LOT/pending/link filters,
click-through record inspector), a **Pending** tab (pending only, grouped
by category and LOT, with records oldest first and letters newest first —
each pending letter carries the same **Thread · n** chip as the timeline,
which expands the whole correspondence inline: every member with its date,
number, direction, age and status, the open rows marked, and a click opens
that letter in the register; the section header counts the threads too), a
**Letters** workspace (one view with two lenses — the dated **Timeline** of
correspondence threads and **PDF search** inside the letters' PDFs (results read as timeline rows — date gutter, rail dot, letter number, subject, the matched excerpt, its facts and a Thread chip — kept in relevance order rather than re-sorted by date),
switched with two icons rather than a tab bar — sharing one filter row,
one selection and one reader with the Web/PDF switch, thread history,
download and basket), and an **Experience Magic**
tab (web only): one centred search box over the whole file index —
until something is searched the hero shows the four library cards with
live pending/stale counts plus a **Recently modified** file strip (and
shortcuts to the pending board / full file browser); matching files
then appear below grouped under per-source sections (Drawings /
Documents / Materials / Letters, then any other source) — switchable
between a card grid, a table (with a Source column), and a compact
list, every view organised by those sections — with multi-select
source chips (search letters only, documents only, …),
extension-facet chips and the viewer/basket actions inline.
Dashboard cards and status rows deep-link into filtered views. The Drawings,
Documents, and Materials sidebar shortcuts open the same category-filtered
Explore/Search view as Dashboard Explore. The Letters shortcut opens that
workspace on the lens used last (Timeline by default). Its Timeline reads
the register as month bands with one dated row per letter: the row carries
direction, LOT, sheet, the pending age, the Drive/local copy, a download
link and — when the row answers or is answered by another letter — a
**Thread · n** chip that expands the whole chain inline. The page header is
a single row — title, counts, search, filters, lens icons — because every
pane below owns a 32px bar, and each control sits on what it affects: the
timeline's bar hides the list and raises or drops the reader beside it, and
the reader's bar is left to the letter itself. Every table list works that
way — the Documents/Drawings tables carry their **Columns** picker and their
preview toggle on the table's own bar instead of above the preview, and the
PDF-search results carry the same toggle beside the hits — so the document
always gets the whole pane. A hidden pane collapses to a rail that brings it
back, and the preview or the table can take the whole window. Filtering (text, sheet, direction,
status, LOT, Drive link, local copy, pending), the selection, pane widths
and the lens survive tab switches and reloads; ↑/↓ walk the register,
hovering a row warms its trace, and deep links (a pending letter, a file
report, a PDF-search hit) open the exact row.

Every file also has a single-page report (`#file/{id}`) — preview, linked
records and letters, and file facts on one page, printable via the
browser. The Dashboard's **Files indexed** chart
opens the SQLite file browser, whose resizable viewer includes prev/next
navigation, an expanded PDF reading view, and **Open in browser**.

**Files browser + LAN browsing.** The API maintains a SQLite index
(`file_index.db`, FTS5) over the configured document trees — paths, sizes,
mtimes and Drive links only — refreshed by a diffing watcher. On Windows the
watcher blocks on kernel directory notifications (`ReadDirectoryChangesW`,
`FILE_INDEX_NATIVE_WATCH=1` by default) instead of re-walking the trees, so
a quiet tree is not traversed at all; `FILE_INDEX_SAFETY_INTERVAL` (300 s)
is the ceiling on staleness for a mapped drive that drops notifications, and
`FILE_INDEX_INTERVAL` (20 s) is the plain poll used on every other platform
or with `FILE_INDEX_NATIVE_WATCH=0`. Sync/lock/log bookkeeping
(`_file_state_v4._gs`, `_insync_v4.gsl`, `~$…`, `*.LOG`, `*.crdownload`) is
never indexed, so it cannot surface in search or "recently modified". Browsers browse/search it (roots, folder drill-down,
extension facets) and files stream **from disk** by indexed id
(`/api/files/{id}/view|download`, inline for pdf/image/video/text, download
for dwg/xlsx/…), so a moved file reports "index is refreshing" (404) and a
file locked open on the server reports "in use" (409) instead of corrupting
a download. Record Local pills and detail buttons open the same viewer.
With `API_LAN=1` (default) the servers bind `0.0.0.0` and the desktop's
Server tab shows a copyable LAN link for colleagues.

Letters ride the same store/watcher/SSE lifecycle (a failed letters load
keeps the previous snapshot; `GET /api/status` reports `letters_total` /
`letters_failed`): `GET /api/letters` (the one letters filter: `direction`,
`sheet`, `lot`, `status`, `text`, `pending_only`, `has_link`, `has_local`,
`sort`, paging), `GET /api/letters/{id}`, `GET /api/letters/{id}/trace`
(ancestors/descendants/same-number/unresolved refs),
`GET /api/letters/summary`, `GET /api/letters/{id}/local` (descriptor +
bundle-folder file listing) and `…/local/view|download`,
`…/local/file?name=…` (files stream only from inside the letters folder;
no server path ever reaches the wire).

Endpoints: `GET /api/meta` (categories, column specs, pending tiers),
`GET /api/dashboard` (per-category totals/pending/stale/link/local counts,
status distribution, longest-pending list),
`GET /api/records` (the one filter: `cfg_index`, `status`, repeated
`lots`, `text`, `pending_only`, `has_link`, `limit`/`offset`), `GET /api/records/{id}`,
`GET /api/status-options`, `GET /api/pending/summary`,
`GET /api/files` (FTS index search: `q`, `category`/repeated
`categories`, `include_workbook` (also match files whose transmittal
record/letter text matches `q`, resolved through the row's local
link), `root`, `ext`, `folder`, `sort`, `limit`/`offset`, plus
ext/category/root facets), `GET /api/files/folders`,
`POST /api/emails/single|bulk|pending` (returns subject + exact fragment +
preview page), `POST /api/emails/selection` (mixed records+letters+files),
`POST /api/export/selection` (ticked parts → `.zip` or the single part file),
`POST /api/emails/outlook`, `POST /api/refresh`,
`GET /api/status`, `PATCH /api/letters/{id}` + `POST /api/letters/backfill`
+ `GET /api/letters/options` (workbook write-back, see §9),
`POST /api/sync-links` + `GET /api/sync-links/{id}` +
`POST /api/sync-links/{id}/cancel`
(background job with streamed log; cancelling leaves the master untouched),
and `GET /api/events` (SSE:
`data_loaded`, `sync_progress`, `sync_done`). Interactive docs at `/docs`.

## 9. Writing back to the letters workbook

The letters workbook is the source of truth, so values the app resolves —
Google Drive links (GDLinks master), local file paths (the `LETTER_NO`
hyperlink) and BS dates (derived from AD) — are persisted back into its
otherwise-empty `LINK` / `FILEPATH` / `DATE_BS` columns, and mistakes can
be corrected from the app and saved the same way:

- **Backfill** (`Backfill Workbook` on the desktop Letters tab, the
  `Backfill workbook` chip on the web Letters tab, or headlessly
  `python -m infra.letters_writer [--dry-run]`): one batch pass over the
  snapshot writes every resolved link/path/BS date that differs from the
  cell. Idempotent — a second run writes nothing. Rows whose BS date was
  typed into `DATE_AD` get both cells corrected in place.
- **Edit Letter** (desktop button / web detail-pane button, top-right):
  corrects direction, letter no, subject, tags, LOT (dropdown), AD/BS
  dates (each derives the other), sender/recipient/CC, status (dropdown
  of statuses in use), file path, Drive link and remarks. *In response to*
  is an autocomplete over **every letter number in every sheet**
  (`GET /api/letters/options`, deduped) — type to search, pick or add
  multiple refs. Only changed fields are sent (`PATCH /api/letters/{id}` /
  desktop service call), and the answer is re-read from disk after saving.
- `DATE_BS` is stored as ISO **text** (`2083-04-31`), not an Excel date:
  BS months run to 31/32 days, so e.g. 31 Shrawan has no Gregorian
  equivalent and a date serial would corrupt its components. `DATE_AD`
  stays a real Excel date. Setting `FILEPATH` re-points the `LETTER_NO`
  hyperlink at the same target (and clearing it removes that link), and
  setting `LINK` makes the cell itself a hyperlink.

### How the write is made safe (and why not openpyxl/COM)

`infra/letters_writer.py` (stdlib only, no new dependency) edits the
OOXML package surgically: it rewrites only the touched worksheets' sheet
XML, their `.rels` when a hyperlink changes, and `sharedStrings.xml` when
a new string appears — every other part is copied byte-for-byte in its
original order. That choice is forced by the real file:

| Option | Why not |
|---|---|
| openpyxl round-trip | Drops parts it does not model — this workbook carries `xl/vbaProject.bin`, printer settings, `connections.xml`, `metadata.xml`, `customXml` and a `xl/model/item.data` data model — and discards **cached formula results** (the S.N `=A2+1` chains read back blank until Excel recalculates). `keep_vba=True` saves only the macros. |
| Excel COM / xlwings | Preserves everything but needs a live interactive Excel: macro prompts, modal dialogs, orphan `EXCEL.EXE` on failure, STA threading; unusable headless, in tests, or from the API server. |
| python-calamine | Read-only. |
| **Direct OOXML edit (chosen)** | Preserves VBA, tables, calc chain, cached values and the data model byte-for-byte; ~1.5 s for a full 1,273-letter backfill (2,999 cells, one pass); fully testable headless. |

Safety contract, in enforcement order: the workbook itself is probed
with a read/write open (Excel holds workbooks deny-write, so this
refuses only while Excel truly has it open — orphaned `~$` owner files
left beside the workbook by long-closed sessions are ignored, as they
otherwise blocked every backfill on the mapped drive); the write is
serialised **across processes** by a side-car `<workbook>.xlsm.lock`
(`infra/filelock.py`; `msvcrt.locking` on Windows, `flock` elsewhere, both
released by the OS if the holder dies). The desktop and the API server it
spawns are separate processes, so an in-process lock alone let both pass the
signature check and race the swap — the second `os.replace` silently
discarding the first write. The lock is held across the check *and* the
swap, and a waiter that times out gets a "workbook busy" refusal with the
file untouched; the snapshot
`(mtime_ns, size)` signature is checked before starting and again
immediately before the swap (stale ⇒ HTTP 409-style
conflict, nothing overwritten); formula cells are refused; the candidate
package is verified (zip integrity, unchanged part list incl. VBA,
sheet list, and every edited cell read back via openpyxl) **before**
commit; a rotating backup is copied to `.backups/<stem>-<timestamp>.xlsm`
beside the workbook (last `LETTERS_BACKUP_KEEP`, default 10); then an
atomic `os.replace` swaps it in. One regression this caught: ElementTree
drops unused namespace declarations, leaving `mc:Ignorable="… xr2 xr3"`
naming undeclared prefixes — Excel refuses such files outright (verified
by opening a rewritten copy in real Excel) — so the writer filters those
tokens to namespaces still in use. Writes can be disabled with
`LETTERS_WRITE_ENABLED=0`.

### BS calendar verification vs Hamro Patro (Dec 2026)

**What was wrong:** BS month lengths cannot be derived by formula, and
copied tables circulate with wrong months. For **2083**, a commonly
shipped table had Ashoj/Mangsir/Poush/Magh wrong (the corrected lengths
are 31/29/30/29). For **2084**, one festival site (hamroapp.us) labels
17 Aug 2027 as “32 Shrawan” and consequently dates every festival from
Bhadra onward a day later than Hamro Patro — adopting that table shifts
all of Bhadra–Chaitra 2084 by one day.

**The fix / verification:** the embedded table in `domain/bs_calendar.py`
already carries the corrected 2083 values; in Dec 2026 it was verified
directly against **Hamro Patro (hamropatro.com)** — every month length of
BS **2080–2085** by probing Hamro's per-day pages (last valid day ⇒ 200,
next day ⇒ 404), plus year anchors (1 Baisakh 2082 = 14 Apr 2025,
2083 = 14 Apr 2026, 2084 = 14 Apr 2027, 2085 = 13 Apr 2028; Magh 1 2084 =
14 Jan 2028). **All 144 probes matched — no month-length change was
required**, and Hamro Patro has no 32nd day of Shrawan 2084 (Bhadra 1
2084 = 17 Aug 2027 confirms Shrawan = 31 days). `tests/test_bs_calendar.py`
now pins these Hamro values (2082/2084 lengths, anchors, and the
2084-Shrawan trap) so a future "fix" copied from a wrong table fails CI.
The workbook itself held three BS dates typed into `DATE_AD`
(IN-Others rows 3, 4, 9 — incl. 2083-03-18); the backfill above corrects
those rows in place (AD derived, BS written to `DATE_BS`).

## 10. Letter document search (web only)

The **Letter Search** tab (web only — the desktop app is untouched) searches
the *inside* of the PDFs the letters log links to: names, clause numbers
and phrases that never made it into the workbook's Subject column.
Drawings, documents and materials are never indexed here.

**Install the engines once** (they are an optional extra, never core
dependencies, so the desktop runs without them):

```bat
uv sync --extra docsearch
```

That adds LiteParse 2.25 (OCRia-nano **1.5.1** — the default and only
primary OCR model), PyMuPDF/pypdfium2 rendering, and the PaddleOCR stack
(paddlepaddle pinned to 3.2.0, paddleocr ≥ 3.8). The first index run
downloads the OCRia-nano package (~99 MB) and the Paddle models once;
PaddleX models reuse an existing LOCR Studio cache
(`G:\Systems\LOCR1\Utils\Models\paddlex`) when present, else they land in
`models\paddlex` (override with `LETTER_SEARCH_PADDLE_CACHE_HOME`).

**Automatic indexing.** Discovery reads the loaded letters snapshot:
every distinct PDF a `LETTER_NO` hyperlink or bundle folder points at
(contained under the letters folder) becomes a candidate — no folder
picking, no path configuration. The API starts a background index job
after its first letters load when unindexed PDFs exist
(`LETTER_SEARCH_AUTO_INDEX=0` disables), and the tab's **Index letter
PDFs** / **Re-index all** buttons run the same job on demand with live
progress and Stop. One bad PDF never stops the batch; it lands in the
review count instead.

**Routing per page** (mirrors LOCR Studio's `docsearch`, trimmed for
letters): a usable native text layer is indexed as-is (no OCR); flat
scans go to a Paddle `PP-LCNet_x1_0_doc_ori` probe (100-dpi thumbnail)
whose angle is passed to LiteParse as `page_orientation_corrections`,
then OCRia-nano at 250 DPI with word boxes; warped/photo pages (or a
forced run via the tab's **Force straightening**) go through Paddle
`UVDoc` unwarping first; pages that OCR below
`LETTER_SEARCH_MIN_CONFIDENCE` (0.75) or come back empty fall back to
PaddleOCR PP-OCRv6-medium with text-line orientation and per-word boxes —
the better text wins and the page is queued for review if it stays low.
Rendered page images are cached in memory (bounded) for the thumbnail rail
and the preview, never persisted.
Results show the confidence, any orientation correction and
unwarp flag per page; the detail pane renders the page on demand with
the matching words boxed. The browse and PDF preview panes are resizable;
the preview defaults to 90% of the workspace, and **Text** splits that area
50/50 with the extracted-text pane. Close the text pane to restore the full
PDF width; narrow screens stack the panes instead of squeezing them.

**Size/speed budget.** Originals are referenced in place (never copied)
and no page images are stored — pages render on demand for the viewer.
The index (`letter_search.db`, WAL SQLite) holds each page's normalised
text once, per-page FTS5 chunks (BM25; no embedding vectors — letter
search is lexical), and word/line boxes as a zlib-compressed blob of
page-fraction rectangles (~5–10× smaller than JSON). Unchanged files are
recognised by `(path, size, mtime)` and skipped without hashing or OCR;
re-indexing a changed file replaces only its pages. Endpoints:
`GET /api/letter-search/status`, `POST /api/letter-search/index` (+
`/cancel`), `GET /api/letter-search/search` (`q`, `lot`, `sheet`,
`direction`, `min_confidence`, `review`, paging),
`GET /api/letter-search/documents/{id}[/pages/{page_no}[/image]]`.
Local paths never leave the server — hits resolve to the current letters
snapshot id and stream through the existing letter routes (append
`#page=N` for the browser PDF viewer).
