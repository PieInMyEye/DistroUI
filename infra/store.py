"""Thread-safe in-memory application store wired to the inverted-index SearchEngine."""

from __future__ import annotations

import json
import os
import tempfile
import threading
from pathlib import Path
from typing import Any

from config import CATEGORIES, STALE_DAYS, normalize_status
from domain.bs_calendar import bs_from_ad, format_bs
from domain.letter_trace import group_letters_by_party, trace_letter as compute_trace
from domain.models import (
    IndexedFile,
    LetterItem,
    OcrPage,
    RecordItem,
    normalize_lot,
    parse_iso_date,
    safe_drive_url,
)
from domain.search import SearchEngine

_CATEGORY_BY_INDEX = {int(c["index"]): str(c["display_name"]) for c in CATEGORIES}


class AppStore:
    """Central data store for records, letters, files, and unified search."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.records: list[RecordItem] = []
        self.letters: list[LetterItem] = []
        self.files: list[IndexedFile] = []
        self.ocr_pages: list[OcrPage] = []
        self._next_record_id = 1
        self._next_letter_id = 1
        self.engine = SearchEngine()

    def rebuild_index(self) -> None:
        with self._lock:
            self.engine.rebuild(self.records, self.letters, self.files, self.ocr_pages)

    def search(
        self,
        q: str = "",
        *,
        kind: str = "",
        category: str = "",
        lot: str = "",
        limit: int = 24,
    ) -> dict[str, object]:
        with self._lock:
            return self.engine.search(q, kind=kind, category=category, lot=lot, limit=limit)

    def meta(self) -> dict[str, object]:
        with self._lock:
            return {
                "categories": [
                    {
                        "index": c["index"],
                        "display_name": c["display_name"],
                        "email_label": c["email_label"],
                        "sheet1": c["sheet1"],
                        "sheet2": c["sheet2"],
                    }
                    for c in CATEGORIES
                ],
                "stale_days": STALE_DAYS,
                "counts": {
                    "records": len(self.records),
                    "letters": len(self.letters),
                    "files": len(self.files),
                    "ocr_pages": len(self.ocr_pages),
                },
            }

    def pending_summary(self) -> dict[str, object]:
        with self._lock:
            by_category: dict[str, int] = {}
            stale_by_category: dict[str, int] = {}
            pending = 0
            stale = 0
            for r in self.records:
                days = r.days_pending
                if days > 0 or normalize_status(r.action_status) in {"", "pending", "open"}:
                    pending += 1
                    key = str(r.cfg_index)
                    by_category[key] = by_category.get(key, 0) + 1
                    if days >= STALE_DAYS:
                        stale += 1
                        stale_by_category[key] = stale_by_category.get(key, 0) + 1
            letters_pending = sum(1 for l in self.letters if normalize_status(l.status) not in {"closed", "complete"})
            letters_stale = sum(1 for l in self.letters if l.days_pending >= STALE_DAYS)
            return {
                "pending": pending,
                "stale": stale,
                "by_category": by_category,
                "stale_by_category": stale_by_category,
                "letters_pending": letters_pending,
                "letters_stale": letters_stale,
            }

    def dashboard(self) -> dict[str, object]:
        with self._lock:
            summary = self.pending_summary()
            by_status: dict[str, int] = {}
            for r in self.records:
                st = normalize_status(r.action_status) or "unspecified"
                by_status[st] = by_status.get(st, 0) + 1
            return {
                **summary,
                "total_records": len(self.records),
                "total_letters": len(self.letters),
                "total_files": len(self.files),
                "by_status": by_status,
            }

    def parties(self) -> list[dict[str, object]]:
        with self._lock:
            return group_letters_by_party(self.letters)

    def trace_letter(self, letter_id: int) -> dict[str, object] | None:
        with self._lock:
            res = compute_trace(self.letters, letter_id)
            return res.to_dict() if res is not None else None

    def revisions_summary(self) -> dict[str, object]:
        """Group known revisions across Drawings, Documents, and Materials."""
        with self._lock:
            by_category: dict[str, dict[str, int]] = {}
            latest_records: list[dict[str, object]] = []
            for r in self.records:
                cat = r.category_display or _CATEGORY_BY_INDEX.get(r.cfg_index, "Other")
                rev = r.rev.strip() or "Unrevised"
                bucket = by_category.setdefault(cat, {})
                bucket[rev] = bucket.get(rev, 0) + 1
                if r.rev.strip():
                    latest_records.append(
                        {
                            "id": r.id,
                            "file_no": r.file_no,
                            "description": r.description,
                            "rev": r.rev.strip(),
                            "category": cat,
                            "lot": r.lot,
                            "action_status": r.action_status,
                        }
                    )
            return {
                "by_category": by_category,
                "total_revised": len(latest_records),
                "items": latest_records[:200],
            }

    def save_snapshot(self, path: Path) -> None:
        """Atomically persist records and letters to a JSON snapshot."""
        resolved = path.resolve()
        resolved.parent.mkdir(parents=True, exist_ok=True)
        with self._lock:
            payload = {
                "version": 1,
                "records": [r.to_dict() for r in self.records],
                "letters": [l.to_dict() for l in self.letters],
            }
        data = json.dumps(payload, indent=2, ensure_ascii=False).encode("utf-8")
        fd, tmp_name = tempfile.mkstemp(dir=resolved.parent, suffix=".tmp")
        try:
            with os.fdopen(fd, "wb") as handle:
                handle.write(data)
                handle.flush()
                os.fsync(handle.fileno())
            os.replace(tmp_name, resolved)
        except Exception:
            Path(tmp_name).unlink(missing_ok=True)
            raise

    def load_snapshot(self, path: Path) -> int:
        """Restore records and letters from a JSON snapshot; returns total loaded rows."""
        resolved = path.resolve()
        if not resolved.is_file():
            return 0
        raw = json.loads(resolved.read_text(encoding="utf-8"))
        rec_rows = raw.get("records", []) if isinstance(raw, dict) else []
        let_rows = raw.get("letters", []) if isinstance(raw, dict) else []
        with self._lock:
            self.records = []
            self.letters = []
            self._next_record_id = 1
            self._next_letter_id = 1
            for row in rec_rows:
                if isinstance(row, dict):
                    self._append_record(row)
            for row in let_rows:
                if isinstance(row, dict):
                    self._append_letter(row)
            self.rebuild_index()
            return len(self.records) + len(self.letters)

    # -- Records CRUD --------------------------------------------------------
    def _append_record(self, payload: dict[str, Any]) -> RecordItem:
        cfg_idx = int(payload.get("cfg_index", 0) or 0)
        item = RecordItem(
            id=self._next_record_id,
            sn=str(payload.get("sn", "")).strip(),
            description=str(payload.get("description", "")).strip(),
            rev=str(payload.get("rev", "")).strip(),
            file_no=str(payload.get("file_no", "")).strip(),
            request_no=str(payload.get("request_no", "")).strip(),
            receive_date=str(payload.get("receive_date", "")).strip(),
            engineer_comments=str(payload.get("engineer_comments", "")).strip(),
            action_status=str(payload.get("action_status", "")).strip(),
            gdrive_dis=safe_drive_url(str(payload.get("gdrive_dis", ""))),
            gdrive_approved=safe_drive_url(str(payload.get("gdrive_approved", ""))),
            categories=str(payload.get("categories", "")).strip(),
            sub_categories=str(payload.get("sub_categories", "")).strip(),
            action_assign_to=str(payload.get("action_assign_to", "")).strip(),
            info_given_to=str(payload.get("info_given_to", "")).strip(),
            file_currently_at=str(payload.get("file_currently_at", "")).strip(),
            action_taken_date=str(payload.get("action_taken_date", "")).strip(),
            pending_since=str(payload.get("pending_since", "")).strip(),
            filters=str(payload.get("filters", "")).strip(),
            lot=normalize_lot(payload.get("lot", "Lot 1")) or "Lot 1",
            sheet=str(payload.get("sheet", "")).strip(),
            cfg_index=cfg_idx,
            category_display=str(payload.get("category_display") or _CATEGORY_BY_INDEX.get(cfg_idx, "")),
        )
        self._next_record_id += 1
        self.records.append(item)
        return item

    def create_record(self, payload: dict[str, Any]) -> RecordItem:
        with self._lock:
            item = self._append_record(payload)
            self.rebuild_index()
            return item

    def update_record(self, record_id: int, patch: dict[str, Any]) -> RecordItem | None:
        with self._lock:
            target = next((r for r in self.records if r.id == record_id), None)
            if target is None:
                return None
            allowed = {
                "sn", "description", "rev", "file_no", "request_no", "receive_date",
                "engineer_comments", "action_status", "gdrive_dis", "gdrive_approved",
                "categories", "sub_categories", "action_assign_to", "info_given_to",
                "file_currently_at", "action_taken_date", "pending_since", "filters",
                "lot", "sheet", "cfg_index", "category_display",
            }
            for key, value in patch.items():
                if key not in allowed:
                    continue
                if key in {"gdrive_dis", "gdrive_approved"}:
                    setattr(target, key, safe_drive_url(str(value or "")))
                elif key == "lot":
                    setattr(target, key, normalize_lot(value))
                elif key == "cfg_index":
                    setattr(target, key, int(value))
                else:
                    setattr(target, key, str(value if value is not None else "").strip())
            self.rebuild_index()
            return target

    def delete_record(self, record_id: int) -> bool:
        with self._lock:
            before = len(self.records)
            self.records = [r for r in self.records if r.id != record_id]
            if len(self.records) == before:
                return False
            self.rebuild_index()
            return True

    # -- Letters CRUD --------------------------------------------------------
    def _append_letter(self, payload: dict[str, Any]) -> LetterItem:
        date_ad = str(payload.get("date_ad", "")).strip()
        date_bs = str(payload.get("date_bs", "")).strip()
        if date_ad and not date_bs:
            parsed = parse_iso_date(date_ad)
            if parsed:
                date_bs = format_bs(bs_from_ad(parsed))
        item = LetterItem(
            id=self._next_letter_id,
            sn=str(payload.get("sn", "")).strip(),
            direction=str(payload.get("direction", "IN")).strip().upper() or "IN",
            letter_no=str(payload.get("letter_no", "")).strip(),
            subject=str(payload.get("subject", "")).strip(),
            tags=str(payload.get("tags", "")).strip(),
            lot=normalize_lot(payload.get("lot", "")),
            date_ad=date_ad,
            date_bs=date_bs,
            sender=str(payload.get("sender", "")).strip(),
            recipient=str(payload.get("recipient", "")).strip(),
            cc=str(payload.get("cc", "")).strip(),
            in_response_to=str(payload.get("in_response_to", "")).strip(),
            status=str(payload.get("status", "")).strip(),
            link=safe_drive_url(str(payload.get("link", ""))),
            remarks=str(payload.get("remarks", "")).strip(),
            sheet=str(payload.get("sheet", "")).strip(),
        )
        self._next_letter_id += 1
        self.letters.append(item)
        return item

    def create_letter(self, payload: dict[str, Any]) -> LetterItem:
        with self._lock:
            item = self._append_letter(payload)
            self.rebuild_index()
            return item

    def update_letter(self, letter_id: int, patch: dict[str, Any]) -> LetterItem | None:
        with self._lock:
            target = next((l for l in self.letters if l.id == letter_id), None)
            if target is None:
                return None
            allowed = {
                "sn", "direction", "letter_no", "subject", "tags", "lot",
                "date_ad", "date_bs", "sender", "recipient", "cc", "in_response_to",
                "status", "link", "remarks", "sheet",
            }
            for key, value in patch.items():
                if key not in allowed:
                    continue
                if key == "link":
                    setattr(target, key, safe_drive_url(str(value or "")))
                elif key == "lot":
                    setattr(target, key, normalize_lot(value))
                else:
                    setattr(target, key, str(value if value is not None else "").strip())
            if target.date_ad and not target.date_bs:
                parsed = parse_iso_date(target.date_ad)
                if parsed:
                    target.date_bs = format_bs(bs_from_ad(parsed))
            self.rebuild_index()
            return target

    def delete_letter(self, letter_id: int) -> bool:
        with self._lock:
            before = len(self.letters)
            self.letters = [l for l in self.letters if l.id != letter_id]
            if len(self.letters) == before:
                return False
            self.rebuild_index()
            return True

    def import_rows(self, kind: str, rows: list[dict[str, str]], mode: str = "merge") -> int:
        with self._lock:
            if kind == "letters":
                if mode == "replace":
                    self.letters = []
                    self._next_letter_id = 1
                by_no = {l.letter_no.casefold(): l for l in self.letters if l.letter_no}
                for row in rows:
                    key = row.get("letter_no", "").casefold()
                    if mode == "merge" and key and key in by_no:
                        self.update_letter(by_no[key].id, row)
                    else:
                        created = self.create_letter(row)
                        if key:
                            by_no[key] = created
            else:
                if mode == "replace":
                    self.records = []
                    self._next_record_id = 1
                by_no = {r.file_no.casefold(): r for r in self.records if r.file_no}
                for row in rows:
                    key = row.get("file_no", "").casefold()
                    if mode == "merge" and key and key in by_no:
                        self.update_record(by_no[key].id, row)
                    else:
                        created = self.create_record(row)
                        if key:
                            by_no[key] = created
            self.rebuild_index()
            return len(rows)
