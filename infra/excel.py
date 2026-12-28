"""Excel read/write engine (python-calamine fast reader with openpyxl/CSV fallback)."""

from __future__ import annotations

import csv
import io
import os
import shutil
import tempfile
from datetime import datetime
from pathlib import Path
from typing import Any

from config import (
    CONFIG,
    LETTER_HEADER_ALIASES,
    MAX_IMPORT_ROWS,
    RECORD_HEADER_ALIASES,
    normalise_header,
)
from domain.models import LetterItem, RecordItem, neutralize_formula, normalize_lot, safe_drive_url

ALLOWED_EXCEL_EXTENSIONS = {".xlsx", ".xlsm", ".xls", ".csv"}

RECORD_COLUMNS: tuple[tuple[str, str], ...] = (
    ("sn", "S.N."),
    ("file_no", "File No"),
    ("request_no", "Request No"),
    ("description", "Description"),
    ("rev", "Rev"),
    ("receive_date", "Receive Date"),
    ("action_status", "Action Status"),
    ("lot", "Lot"),
    ("categories", "Categories"),
    ("sub_categories", "Sub Categories"),
    ("action_assign_to", "Action Assign To"),
    ("file_currently_at", "File Currently At"),
    ("engineer_comments", "Engineer Comments"),
    ("action_taken_date", "Action Taken Date"),
    ("gdrive_dis", "GDrive Dis"),
    ("gdrive_approved", "GDrive Approved"),
    ("filters", "Filters"),
    ("sheet", "Sheet"),
)

LETTER_COLUMNS: tuple[tuple[str, str], ...] = (
    ("sn", "S.N."),
    ("direction", "Direction"),
    ("letter_no", "Letter No"),
    ("subject", "Subject"),
    ("date_ad", "Date AD"),
    ("date_bs", "Date BS"),
    ("sender", "Sender"),
    ("recipient", "Recipient"),
    ("cc", "CC"),
    ("in_response_to", "In Response To"),
    ("lot", "Lot"),
    ("status", "Status"),
    ("tags", "Tags"),
    ("remarks", "Remarks"),
    ("link", "Link"),
    ("sheet", "Sheet"),
)


def _match_header_map(headers: list[Any], aliases: dict[str, tuple[str, ...]]) -> dict[int, str]:
    lookup: dict[str, str] = {}
    for canonical, variants in aliases.items():
        lookup[normalise_header(canonical)] = canonical
        for variant in variants:
            lookup[normalise_header(variant)] = canonical
    mapping: dict[int, str] = {}
    for idx, cell in enumerate(headers):
        key = normalise_header(cell)
        if key in lookup:
            mapping[idx] = lookup[key]
    return mapping


def _find_header_row(rows: list[list[Any]], aliases: dict[str, tuple[str, ...]]) -> tuple[int, dict[int, str]]:
    best_idx = 0
    best_map: dict[int, str] = {}
    for idx, row in enumerate(rows[:15]):
        candidate = _match_header_map(row, aliases)
        if len(candidate) > len(best_map):
            best_idx = idx
            best_map = candidate
    return best_idx, best_map


def read_workbook_sheets(data: bytes, filename: str) -> dict[str, list[list[Any]]]:
    """Read all non-empty sheets from an Excel/CSV upload in memory."""
    ext = Path(filename or "").suffix.casefold()
    if ext not in ALLOWED_EXCEL_EXTENSIONS:
        raise ValueError(f"Unsupported file type '{ext or 'unknown'}'. Expected one of: .xlsx, .xlsm, .xls, .csv")

    if ext == ".csv":
        text = data.decode("utf-8-sig", errors="replace")
        rows = [list(r) for r in csv.reader(io.StringIO(text))]
        return {"Sheet1": rows[: MAX_IMPORT_ROWS + 15]}

    # Prefer python-calamine for ~5-10x faster workbook loading.
    try:
        from python_calamine import CalamineWorkbook  # type: ignore[import-not-found]

        wb = CalamineWorkbook.from_filelike(io.BytesIO(data))
        sheets: dict[str, list[list[Any]]] = {}
        for name in wb.sheet_names:
            sheet = wb.get_sheet_by_name(name)
            rows = sheet.to_python()
            if rows:
                sheets[name] = [list(r) for r in rows[: MAX_IMPORT_ROWS + 15]]
        return sheets
    except ImportError:
        pass

    # Fallback: openpyxl (read_only, data_only).
    import openpyxl  # type: ignore[import-not-found]

    wb = openpyxl.load_workbook(io.BytesIO(data), read_only=True, data_only=True)
    try:
        sheets = {}
        for name in wb.sheetnames:
            ws = wb[name]
            rows = []
            for i, row in enumerate(ws.iter_rows(values_only=True)):
                if i >= MAX_IMPORT_ROWS + 15:
                    break
                rows.append(list(row))
            if rows:
                sheets[name] = rows
        return sheets
    finally:
        wb.close()


def parse_excel_upload(
    data: bytes,
    filename: str,
    *,
    kind: str = "auto",
    sheet: str | None = None,
) -> tuple[str, str, list[dict[str, str]]]:
    """Parse uploaded workbook into normalized row dicts and detected kind ('records'|'letters')."""
    sheets = read_workbook_sheets(data, filename)
    if not sheets:
        raise ValueError("Workbook contains no sheets with data.")

    target_sheet = sheet if (sheet and sheet in sheets) else next(iter(sheets))
    rows = sheets[target_sheet]
    if not rows:
        raise ValueError(f"Sheet '{target_sheet}' is empty.")

    rec_idx, rec_map = _find_header_row(rows, RECORD_HEADER_ALIASES)
    let_idx, let_map = _find_header_row(rows, LETTER_HEADER_ALIASES)

    if kind == "records":
        detected, header_idx, mapping = "records", rec_idx, rec_map
    elif kind == "letters":
        detected, header_idx, mapping = "letters", let_idx, let_map
    elif len(let_map) > len(rec_map):
        detected, header_idx, mapping = "letters", let_idx, let_map
    else:
        detected, header_idx, mapping = "records", rec_idx, rec_map

    if not mapping:
        raise ValueError(f"No recognized {detected} headers found in sheet '{target_sheet}'.")

    parsed: list[dict[str, str]] = []
    for raw_row in rows[header_idx + 1 : header_idx + 1 + MAX_IMPORT_ROWS]:
        if not any(cell is not None and str(cell).strip() for cell in raw_row):
            continue
        item: dict[str, str] = {}
        for col_idx, field_name in mapping.items():
            val = raw_row[col_idx] if col_idx < len(raw_row) else ""
            if hasattr(val, "isoformat"):
                item[field_name] = val.isoformat()[:10]
            else:
                item[field_name] = str(val if val is not None else "").strip()
        if "lot" in item and item["lot"]:
            item["lot"] = normalize_lot(item["lot"])
        if "sheet" not in item or not item["sheet"]:
            item["sheet"] = target_sheet
        if "gdrive_dis" in item:
            item["gdrive_dis"] = safe_drive_url(item["gdrive_dis"])
        if "gdrive_approved" in item:
            item["gdrive_approved"] = safe_drive_url(item["gdrive_approved"])
        if "link" in item:
            item["link"] = safe_drive_url(item["link"])
        parsed.append(item)

    return detected, target_sheet, parsed


def _write_sheet(ws: Any, columns: tuple[tuple[str, str], ...], rows: list[dict[str, Any]]) -> None:
    from openpyxl.styles import Font, PatternFill  # type: ignore[import-not-found]

    header_fill = PatternFill(start_color="F5F5F7", end_color="F5F5F7", fill_type="solid")
    header_font = Font(bold=True, color="1D1D1F")

    ws.append([label for _, label in columns])
    for col_idx in range(1, len(columns) + 1):
        cell = ws.cell(row=1, column=col_idx)
        cell.font = header_font
        cell.fill = header_fill

    for row in rows:
        ws.append([neutralize_formula(row.get(key, "")) for key, _ in columns])

    ws.freeze_panes = "A2"
    ws.auto_filter.ref = ws.dimensions


def export_workbook_bytes(
    records: list[RecordItem],
    letters: list[LetterItem],
    *,
    scope: str = "all",
) -> bytes:
    """Export records and/or letters to an .xlsx workbook with formula neutralization."""
    import openpyxl  # type: ignore[import-not-found]

    wb = openpyxl.Workbook()
    first = True
    if scope in {"all", "records"}:
        ws = wb.active
        ws.title = "Records"
        _write_sheet(ws, RECORD_COLUMNS, [r.to_dict() for r in records])
        first = False
    if scope in {"all", "letters"}:
        ws = wb.active if first else wb.create_sheet("Letters")
        ws.title = "Letters"
        _write_sheet(ws, LETTER_COLUMNS, [l.to_dict() for l in letters])

    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def template_workbook_bytes(kind: str = "records") -> bytes:
    """Generate a blank .xlsx import template for records or letters."""
    import openpyxl  # type: ignore[import-not-found]

    wb = openpyxl.Workbook()
    ws = wb.active
    if kind == "letters":
        ws.title = "Letters"
        _write_sheet(ws, LETTER_COLUMNS, [])
    else:
        ws.title = "Records"
        _write_sheet(ws, RECORD_COLUMNS, [])
    buf = io.BytesIO()
    wb.save(buf)
    return buf.getvalue()


def atomic_write_with_backup(target: Path, content: bytes, keep_backups: int = CONFIG.backup_keep) -> Path | None:
    """Atomically write bytes to a workbook path after creating a timestamped backup."""
    resolved = target.resolve()
    backup_path: Path | None = None
    if resolved.exists():
        backup_dir = resolved.parent / ".backups"
        backup_dir.mkdir(parents=True, exist_ok=True)
        stamp = datetime.now().strftime("%Y%m%d_%H%M%S")
        backup_path = backup_dir / f"{resolved.stem}_{stamp}{resolved.suffix}"
        shutil.copy2(resolved, backup_path)
        existing = sorted(backup_dir.glob(f"{resolved.stem}_*{resolved.suffix}"))
        for old in existing[: max(0, len(existing) - keep_backups)]:
            old.unlink(missing_ok=True)

    fd, tmp_name = tempfile.mkstemp(dir=resolved.parent, suffix=resolved.suffix)
    try:
        with os.fdopen(fd, "wb") as handle:
            handle.write(content)
            handle.flush()
            os.fsync(handle.fileno())
        os.replace(tmp_name, resolved)
    except Exception:
        Path(tmp_name).unlink(missing_ok=True)
        raise
    return backup_path
