"""Lean FastAPI server for DistroBGC (search, CRUD, Excel read/write)."""

from __future__ import annotations

import time
from pathlib import Path
from typing import Any

from fastapi import FastAPI, File, Form, HTTPException, Query, Request, UploadFile
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from config import CONFIG, MAX_UPLOAD_BYTES
from infra.excel import (
    ALLOWED_EXCEL_EXTENSIONS,
    export_workbook_bytes,
    parse_excel_upload,
    template_workbook_bytes,
)
from infra.store import AppStore

app = FastAPI(title="DistroBGC API", version="2.1.0")
store = AppStore()

if CONFIG.snapshot_path and CONFIG.snapshot_path.is_file():
    store.load_snapshot(CONFIG.snapshot_path)


@app.middleware("http")
async def add_timing_header(request: Request, call_next: Any) -> Response:
    start = time.perf_counter()
    response = await call_next(request)
    elapsed_ms = (time.perf_counter() - start) * 1000.0
    response.headers["X-Process-Time-Ms"] = f"{elapsed_ms:.2f}"
    return response


@app.get("/api/health")
def health() -> dict[str, Any]:
    return {"ok": True, "engine": "python", "counts": store.meta()["counts"]}


@app.get("/api/meta")
def meta() -> dict[str, object]:
    return store.meta()


@app.get("/api/pending/summary")
def pending_summary() -> dict[str, object]:
    return store.pending_summary()


@app.get("/api/dashboard")
def dashboard() -> dict[str, object]:
    return store.dashboard()


@app.get("/api/search")
def search(
    q: str = Query(default=""),
    kind: str = Query(default=""),
    category: str = Query(default=""),
    lot: str = Query(default=""),
    limit: int = Query(default=24, ge=1, le=200),
) -> dict[str, object]:
    return store.search(q, kind=kind, category=category, lot=lot, limit=limit)


# -- Records CRUD ------------------------------------------------------------
@app.get("/api/records")
def list_records(
    q: str = Query(default=""),
    lot: str = Query(default=""),
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> dict[str, object]:
    q_low = q.strip().casefold()
    lot_low = lot.strip().casefold()
    items = []
    for r in store.records:
        if lot_low and lot_low not in r.lot.casefold():
            continue
        if q_low:
            hay = f"{r.file_no} {r.request_no} {r.description} {r.engineer_comments}".casefold()
            if q_low not in hay:
                continue
        items.append(r.to_dict())
    return {"items": items[offset : offset + limit], "total": len(items)}


@app.post("/api/records", status_code=201)
def create_record(payload: dict[str, Any]) -> dict[str, Any]:
    return store.create_record(payload).to_dict()


@app.patch("/api/records/{record_id}")
def update_record(record_id: int, patch: dict[str, Any]) -> dict[str, Any]:
    updated = store.update_record(record_id, patch)
    if updated is None:
        raise HTTPException(status_code=404, detail="Record not found.")
    return updated.to_dict()


@app.delete("/api/records/{record_id}")
def delete_record(record_id: int) -> dict[str, bool]:
    if not store.delete_record(record_id):
        raise HTTPException(status_code=404, detail="Record not found.")
    return {"ok": True}


# -- Letters CRUD ------------------------------------------------------------
@app.get("/api/letters")
def list_letters(
    q: str = Query(default=""),
    sheet: str = Query(default=""),
    limit: int = Query(default=100, ge=1, le=1000),
    offset: int = Query(default=0, ge=0),
) -> dict[str, object]:
    q_low = q.strip().casefold()
    sheet_low = sheet.strip().casefold()
    items = []
    for l in store.letters:
        if sheet_low and l.sheet.casefold() != sheet_low:
            continue
        if q_low:
            hay = f"{l.letter_no} {l.subject} {l.sender} {l.recipient} {l.remarks}".casefold()
            if q_low not in hay:
                continue
        items.append(l.to_dict())
    return {"items": items[offset : offset + limit], "total": len(items)}


@app.post("/api/letters", status_code=201)
def create_letter(payload: dict[str, Any]) -> dict[str, Any]:
    return store.create_letter(payload).to_dict()


@app.patch("/api/letters/{letter_id}")
def update_letter(letter_id: int, patch: dict[str, Any]) -> dict[str, Any]:
    updated = store.update_letter(letter_id, patch)
    if updated is None:
        raise HTTPException(status_code=404, detail="Letter not found.")
    return updated.to_dict()


@app.get("/api/letters/parties")
def letter_parties() -> dict[str, object]:
    groups = store.parties()
    return {"items": groups, "total_parties": len(groups)}


@app.get("/api/letters/{letter_id}/trace")
def letter_trace(letter_id: int) -> dict[str, object]:
    trace = store.trace_letter(letter_id)
    if trace is None:
        raise HTTPException(status_code=404, detail="Letter not found.")
    return trace


@app.get("/api/revisions")
def revisions_summary() -> dict[str, object]:
    return store.revisions_summary()


@app.post("/api/snapshot/save")
def snapshot_save() -> dict[str, object]:
    if CONFIG.snapshot_path is None:
        raise HTTPException(status_code=400, detail="DISTRO_SNAPSHOT_PATH is not configured.")
    store.save_snapshot(CONFIG.snapshot_path)
    return {"ok": True, "counts": store.meta()["counts"]}


@app.delete("/api/letters/{letter_id}")
def delete_letter(letter_id: int) -> dict[str, bool]:
    if not store.delete_letter(letter_id):
        raise HTTPException(status_code=404, detail="Letter not found.")
    return {"ok": True}


# -- Excel read / write ------------------------------------------------------
@app.get("/api/excel/export")
def excel_export(scope: str = Query(default="all", pattern="^(all|records|letters)$")) -> Response:
    payload = export_workbook_bytes(store.records, store.letters, scope=scope)
    filename = f"distrobgc-{scope}.xlsx"
    return Response(
        content=payload,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="{filename}"'},
    )


@app.get("/api/excel/template")
def excel_template(kind: str = Query(default="records", pattern="^(records|letters)$")) -> Response:
    payload = template_workbook_bytes(kind)
    return Response(
        content=payload,
        media_type="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
        headers={"Content-Disposition": f'attachment; filename="distrobgc-{kind}-template.xlsx"'},
    )


@app.post("/api/excel/import")
async def excel_import(
    file: UploadFile = File(...),
    kind: str = Form(default="auto"),
    mode: str = Form(default="merge"),
    sheet: str = Form(default=""),
) -> dict[str, object]:
    if kind not in {"auto", "records", "letters"}:
        raise HTTPException(status_code=400, detail="Invalid kind parameter.")
    if mode not in {"merge", "replace"}:
        raise HTTPException(status_code=400, detail="Invalid mode parameter.")
    ext = Path(file.filename or "").suffix.casefold()
    if ext not in ALLOWED_EXCEL_EXTENSIONS:
        raise HTTPException(status_code=400, detail="Only .xlsx, .xlsm, .xls, and .csv files are allowed.")

    data = await file.read(MAX_UPLOAD_BYTES + 1)
    if len(data) > MAX_UPLOAD_BYTES:
        raise HTTPException(status_code=413, detail="Uploaded file exceeds 10 MB limit.")

    try:
        detected, target_sheet, rows = parse_excel_upload(
            data,
            file.filename or "upload.xlsx",
            kind=kind,
            sheet=sheet or None,
        )
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc)) from exc

    imported = store.import_rows(detected, rows, mode=mode)
    return {
        "kind": detected,
        "sheet": target_sheet,
        "mode": mode,
        "imported": imported,
    }


# -- Optional SPA serving when built in web/dist -----------------------------
_dist = CONFIG.web_dist.resolve()
if _dist.is_dir():
    _assets = _dist / "assets"
    if _assets.is_dir():
        app.mount("/assets", StaticFiles(directory=str(_assets)), name="assets")

    @app.get("/{full_path:path}")
    def serve_spa(full_path: str) -> Response:
        candidate = (_dist / full_path).resolve()
        if candidate.is_file() and candidate.is_relative_to(_dist):
            return FileResponse(str(candidate))
        index = _dist / "index.html"
        if index.is_file():
            return FileResponse(str(index))
        raise HTTPException(status_code=404, detail="Frontend build not found.")
