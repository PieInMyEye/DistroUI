"""Pure domain models and normalization helpers (stdlib only, no IO)."""

from __future__ import annotations

import re
from dataclasses import dataclass, field
from datetime import date, datetime
from typing import Any
from urllib.parse import urlparse

from config import STALE_DAYS, normalize_status

_ISO_DATE_RE = re.compile(r"^(\d{4})-(\d{1,2})-(\d{1,2})")
_FORMULA_PREFIXES = ("=", "+", "-", "@", "\t", "\r")
_DRIVE_HOSTS = {"drive.google.com", "docs.google.com"}


def parse_iso_date(value: Any) -> date | None:
    if isinstance(value, datetime):
        return value.date()
    if isinstance(value, date):
        return value
    raw = str(value or "").strip()
    if not raw:
        return None
    match = _ISO_DATE_RE.match(raw)
    if not match:
        return None
    try:
        return date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
    except ValueError:
        return None


def pending_days(receive_date: str, action_status: str, today: date | None = None) -> int:
    """Return days elapsed since receive_date for open/pending items, else 0."""
    status = normalize_status(action_status)
    if status in {"complete", "distribute", "closed", "cancelled"}:
        return 0
    parsed = parse_iso_date(receive_date)
    if parsed is None:
        return 0
    ref = today or date.today()
    return max(0, (ref - parsed).days)


def is_stale(days: int, threshold: int = STALE_DAYS) -> bool:
    return days >= threshold


def normalize_lot(value: Any) -> str:
    raw = re.sub(r"\s+", " ", str(value or "").strip()).upper()
    if raw in {"1", "LOT1", "LOT 1", "LOT-1"}:
        return "Lot 1"
    if raw in {"2", "LOT2", "LOT 2", "LOT-2"}:
        return "Lot 2"
    return str(value or "").strip()


def canonical_letter_key(letter_no: str) -> str:
    return re.sub(r"[^a-z0-9]+", "", str(letter_no or "").casefold())


def safe_drive_url(url: str) -> str:
    raw = str(url or "").strip()
    if not raw:
        return ""
    try:
        parsed = urlparse(raw)
    except ValueError:
        return ""
    if parsed.scheme not in {"http", "https"}:
        return ""
    host = (parsed.hostname or "").casefold()
    if host not in _DRIVE_HOSTS:
        return ""
    return raw


def neutralize_formula(value: Any) -> Any:
    """Prevent CSV/Excel formula injection on untrusted string cells."""
    if not isinstance(value, str) or not value:
        return value
    if value[0] in _FORMULA_PREFIXES:
        return f"'{value}"
    return value


def build_search_blob(*parts: Any) -> str:
    return " ".join(str(p).strip() for p in parts if p is not None and str(p).strip())


@dataclass
class RecordItem:
    id: int
    sn: str = ""
    description: str = ""
    rev: str = ""
    file_no: str = ""
    request_no: str = ""
    receive_date: str = ""
    engineer_comments: str = ""
    action_status: str = ""
    gdrive_dis: str = ""
    gdrive_approved: str = ""
    categories: str = ""
    sub_categories: str = ""
    action_assign_to: str = ""
    info_given_to: str = ""
    file_currently_at: str = ""
    action_taken_date: str = ""
    pending_since: str = ""
    filters: str = ""
    lot: str = "Lot 1"
    sheet: str = ""
    cfg_index: int = 0
    category_display: str = ""
    extra: dict[str, Any] = field(default_factory=dict)

    @property
    def days_pending(self) -> int:
        return pending_days(self.receive_date, self.action_status)

    @property
    def primary_drive_url(self) -> str:
        return safe_drive_url(self.gdrive_approved) or safe_drive_url(self.gdrive_dis)

    def to_dict(self) -> dict[str, Any]:
        days = self.days_pending
        return {
            "id": self.id,
            "sn": self.sn,
            "description": self.description,
            "rev": self.rev,
            "file_no": self.file_no,
            "request_no": self.request_no,
            "receive_date": self.receive_date,
            "engineer_comments": self.engineer_comments,
            "action_status": self.action_status,
            "gdrive_dis": safe_drive_url(self.gdrive_dis),
            "gdrive_approved": safe_drive_url(self.gdrive_approved),
            "categories": self.categories,
            "sub_categories": self.sub_categories,
            "action_assign_to": self.action_assign_to,
            "info_given_to": self.info_given_to,
            "file_currently_at": self.file_currently_at,
            "action_taken_date": self.action_taken_date,
            "pending_since": self.pending_since or (f"{days}d" if days else ""),
            "days_pending": days,
            "filters": self.filters,
            "lot": self.lot,
            "sheet": self.sheet,
            "cfg_index": self.cfg_index,
            "category_display": self.category_display,
        }


@dataclass
class LetterItem:
    id: int
    sn: str = ""
    direction: str = "IN"
    letter_no: str = ""
    subject: str = ""
    tags: str = ""
    lot: str = ""
    date_ad: str = ""
    date_bs: str = ""
    sender: str = ""
    recipient: str = ""
    cc: str = ""
    in_response_to: str = ""
    status: str = ""
    link: str = ""
    remarks: str = ""
    sheet: str = ""

    @property
    def primary_drive_url(self) -> str:
        return safe_drive_url(self.link)

    @property
    def days_pending(self) -> int:
        return pending_days(self.date_ad, self.status)

    def to_dict(self) -> dict[str, Any]:
        days = self.days_pending
        return {
            "id": self.id,
            "sn": self.sn,
            "direction": self.direction,
            "letter_no": self.letter_no,
            "subject": self.subject,
            "tags": self.tags,
            "lot": self.lot,
            "date_ad": self.date_ad,
            "date_bs": self.date_bs,
            "sender": self.sender,
            "recipient": self.recipient,
            "cc": self.cc,
            "in_response_to": self.in_response_to,
            "status": self.status,
            "link": safe_drive_url(self.link),
            "remarks": self.remarks,
            "sheet": self.sheet,
            "days_pending": days,
        }


@dataclass
class IndexedFile:
    id: int
    name: str
    root: str = ""
    folder: str = ""
    rel_path: str = ""
    ext: str = ""
    size: int = 0
    modified: str = ""
    category: str = ""
    drive_url: str = ""
    lot: str = ""
    log_descriptions: list[str] = field(default_factory=list)

    def to_dict(self) -> dict[str, Any]:
        return {
            "id": self.id,
            "name": self.name,
            "root": self.root,
            "folder": self.folder,
            "rel_path": self.rel_path,
            "ext": self.ext,
            "size": self.size,
            "modified": self.modified,
            "category": self.category,
            "drive_url": safe_drive_url(self.drive_url),
            "lot": self.lot,
            "log_descriptions": self.log_descriptions,
        }


@dataclass
class OcrPage:
    document_id: int
    letter_id: int | None
    letter_no: str
    title: str
    page: int
    text: str
    category: str = "Letters"
    lot: str = ""
    date: str = ""
    drive_url: str = ""


@dataclass(frozen=True)
class SearchHit:
    kind: str  # "record" | "letter" | "file" | "ocr"
    id: int
    title: str
    ref: str
    subtitle: str
    category: str
    lot: str
    status: str
    date: str
    score: float
    snippet: str
    view_url: str = ""
    drive_url: str = ""
    cfg_index: int | None = None
    letter_id: int | None = None
    document_id: int | None = None

    def to_dict(self) -> dict[str, Any]:
        payload: dict[str, Any] = {
            "kind": self.kind,
            "id": self.id,
            "title": self.title,
            "ref": self.ref,
            "subtitle": self.subtitle,
            "category": self.category,
            "lot": self.lot,
            "status": self.status,
            "date": self.date,
            "score": round(self.score, 2),
            "snippet": self.snippet,
            "view_url": self.view_url,
            "drive_url": safe_drive_url(self.drive_url),
        }
        if self.cfg_index is not None:
            payload["cfg_index"] = self.cfg_index
        if self.letter_id is not None:
            payload["letter_id"] = self.letter_id
        if self.document_id is not None:
            payload["document_id"] = self.document_id
        return payload
