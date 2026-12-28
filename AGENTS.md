# AGENTS.md

Guidance for coding agents working in this repository.

## What this is

DistroBGC (formerly Email Distributor): a PyQt6 desktop app, a FastAPI API and a Vite/React/TS web
client over one shared core. It reads transmittal/letters workbooks
(python-calamine, openpyxl), resolves Google Drive links and local copies,
composes Outlook-safe email HTML, and writes resolved values back into the
letters workbook.

## Layout and layer rule

`ui/api -> services -> domain <- infra`, `email_templates -> domain`, and
everything may read `config` (a leaf module).

- `domain/` - pure rules and models: no Qt, no IO, no spreadsheet/network libs.
- `services/` - use-cases; may use `domain`, `infra`, `email_templates`.
- `infra/` - IO adapters (Excel, Drive, Outlook, SQLite, server sidecars).
- `email_templates/` - the only owner of outgoing HTML.
- `ui/` - PyQt presentation, composes only.
- `api/` - FastAPI, a second presentation tier beside `ui`; core layers and
  `ui` must never import it (the desktop must run with no server).
- `config.py` - the single source of truth for paths, columns, thresholds and
  env settings; it imports nothing from the project.

`tests/test_architecture.py` enforces this at the AST level, including the
forbidden third-party imports in core layers. If your change trips it, fix the
import - do not weaken the test.

## Entry points

- `main.py` - desktop GUI (needs PyQt6).
- `python -m api` / `uvicorn api.app:app` - API server.
- `python -m infra.gdrive` - headless Drive sync.
- `python -m infra.letters_writer` - headless letters write-back.
- `python tools/dev_server.py` - seeded API for web development (synthetic
  records/letters/files, no workbooks); pair with `npm run dev` in `web/`.
- `start.bat` - Windows launcher; `start.bat --check` is an import smoke test.

## Verify before handing back

```bat
uv run python -m pytest tests -q
uv run python -m ruff check .
uv run python -m ruff format --check .
uv run python -m mypy --strict domain/ config.py
```

Web client (Vite/React/TS):

```bat
cd web
npm run build                 :: tsc --noEmit + vite build
node --test tests/*.test.ts   :: node's runner over web/tests
```

The suite is headless: no display and no real workbooks are needed (fixtures
build small ones). PyQt-dependent tests skip without PyQt6. Do not hardcode a
test count anywhere; the suite grows.

## Things that are intentional - do not "fix"

- **Golden email files** in `tests/golden/` are byte-exact snapshots of the
  generated Outlook HTML. When output changes intentionally, review the diff
  and regenerate the goldens; never hand-edit them to make a test pass.
- **Outlook MSO hacks** in `email_templates/engine.py` (`mso-*` properties,
  table resets, conditional comments) exist because Outlook renders email with
  Word. `tests/test_architecture.py` pins them. They look redundant; they are
  not.
- **BS calendar values** in `domain/bs_calendar.py` are pinned to Hamro Patro
  by `tests/test_bs_calendar.py` (2082/2084 lengths, year anchors and the
  2084-Shrawan trap). Do not replace the table with a "simpler" formula or a
  table copied from another site.
- The letters write-back is a surgical OOXML edit for a reason; see the
  README section "How the write is made safe" before touching it.
- **The Apple design system** in `web/src/globals.css` is deliberate: one
  Action Blue accent, hairline-separated parchment/white surfaces with no
  card shadows, an 8/11/18/pill radius set, 400/600/700 weights only (no
  500), and one soft `shadow-pop` for floating overlays. Do not "fix" a
  dense-looking table back to 14px or reintroduce per-card shadows; the
  README section "Design system (Apple)" lists the rules.

## Hygiene

- Never commit `.env`, `aa/`, `*.db*`, `*.xlsm`/`*.xlsx`, `web/node_modules/`,
  `.venv/`, build output or logs. `.env.example` is the committed template.
- Strict typing is required in `domain/` and `config.py` (`mypy --strict`);
  other modules follow the overrides in `pyproject.toml`.
- Keep text in UI, API and email output professional.
