"""Single source of truth for DistroBGC paths, schemas, columns and thresholds."""

from __future__ import annotations

import os
import re
from dataclasses import dataclass, field
from pathlib import Path

APP_DIR = Path(__file__).resolve().parent
STALE_DAYS = 15
MAX_UPLOAD_BYTES = 10 * 1024 * 1024
MAX_IMPORT_ROWS = 10_000

LETTER_SHEETS: tuple[str, ...] = (
    "ALL-OUT",
    "IN-LOT1",
    "IN-LOT2",
    "IN-PIC",
    "IN-DOR",
    "IN-Others",
)

CATEGORIES: tuple[dict[str, object], ...] = (
    {
        "index": 0,
        "display_name": "Transmittal of Drawings",
        "email_label": "Transmittal of Drawings",
        "subject_prefix": "Internal - DRW",
        "sheet1": "DRW-LOT1",
        "sheet2": "DRW-LOT2",
    },
    {
        "index": 1,
        "display_name": "Transmittal of Documents",
        "email_label": "Transmittal of Documents",
        "subject_prefix": "Internal - TOD",
        "sheet1": "TOD-LOT1",
        "sheet2": "TOD-LOT2",
    },
    {
        "index": 2,
        "display_name": "Approval of Materials",
        "email_label": "Approval of Materials",
        "subject_prefix": "Internal - MAR",
        "sheet1": "MAR-LOT1",
        "sheet2": "MAR-LOT2",
    },
)

PENDING_TIERS: tuple[tuple[int | None, str, str, str], ...] = (
    (7, "#8FE6B0", "#173321", "#10B981"),
    (14, "#F7C873", "#3A2A0C", "#D97706"),
    (None, "#FCA5A5", "#3B1616", "#DC2626"),
)

RECORD_HEADER_ALIASES: dict[str, tuple[str, ...]] = {
    "sn": ("s n", "sn", "no"),
    "description": ("description", "title", "desc"),
    "rev": ("rev", "revision"),
    "file_no": ("file no", "file number", "ref", "reference"),
    "request_no": ("request no", "request number", "submittal ref", "submittal no", "submittal"),
    "receive_date": ("receive date", "received date", "date"),
    "engineer_comments": ("engineer comments", "engineers comments", "engineer s representative comments", "comments"),
    "action_status": ("action status", "status"),
    "gdrive_dis": ("gdrive dis", "gdrivedis", "distribution link", "drive link"),
    "gdrive_approved": ("gdrive approved", "gdriveapproved", "approved link"),
    "categories": ("categories", "catagories", "category", "discipline"),
    "sub_categories": ("sub categories", "sub catagories", "subcategory"),
    "action_assign_to": ("action assign to", "assigned to", "owner"),
    "info_given_to": ("info given to",),
    "file_currently_at": ("file currently at", "location"),
    "action_taken_date": ("action taken date",),
    "pending_since": ("pending since", "age"),
    "filters": ("filters", "tag", "tags"),
    "lot": ("lot",),
    "sheet": ("sheet",),
}

LETTER_HEADER_ALIASES: dict[str, tuple[str, ...]] = {
    "sn": ("s n", "sn"),
    "direction": ("direction", "dir"),
    "letter_no": ("letter no", "letter number", "letter", "ref no"),
    "subject": ("subject", "title"),
    "tags": ("tags", "tag"),
    "lot": ("lot",),
    "date_ad": ("date ad", "date"),
    "date_bs": ("date bs",),
    "sender": ("sender", "from"),
    "recipient": ("recipient", "to"),
    "cc": ("cc",),
    "in_response_to": ("in response to", "ref", "reference", "reply to"),
    "status": ("status",),
    "link": ("link", "drive link", "gdrive link"),
    "remarks": ("remarks", "remark", "notes"),
    "sheet": ("sheet", "desk"),
}


def normalise_header(value: object) -> str:
    return re.sub(r"[^a-z0-9]+", " ", str(value or "").casefold()).strip()


def normalize_status(value: object) -> str:
    text = re.sub(r"\s+", " ", str(value or "").strip()).casefold().strip(" .:-")
    aliases = {
        "distrubte": "distribute",
        "distributed": "distribute",
        "distribution": "distribute",
        "completed": "complete",
        "completion": "complete",
    }
    return aliases.get(text, text)


@dataclass(frozen=True)
class AppConfig:
    api_host: str = field(default_factory=lambda: os.getenv("API_HOST", "127.0.0.1"))
    api_port: int = field(default_factory=lambda: int(os.getenv("API_PORT", "8000")))
    letters_workbook_path: Path | None = field(
        default_factory=lambda: Path(p) if (p := os.getenv("LETTERS_WORKBOOK_PATH", "").strip()) else None
    )
    snapshot_path: Path | None = field(
        default_factory=lambda: Path(p) if (p := os.getenv("DISTRO_SNAPSHOT_PATH", "").strip()) else None
    )
    backup_keep: int = 10
    web_dist: Path = APP_DIR / "web" / "dist"


CONFIG = AppConfig()
