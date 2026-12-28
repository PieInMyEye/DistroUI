"""Pure-stdlib inverted-index search engine for fast unified document lookup."""

from __future__ import annotations

import re
import time
from collections import defaultdict
from dataclasses import dataclass
from typing import Iterable

from domain.models import (
    IndexedFile,
    LetterItem,
    OcrPage,
    RecordItem,
    SearchHit,
    build_search_blob,
    safe_drive_url,
)

_TOKEN_RE = re.compile(r"[a-z0-9]+")
_EXACT_REF_BONUS = 28.0
_PREFIX_REF_BONUS = 14.0
_KIND_WEIGHT = {"record": 1.15, "letter": 1.12, "file": 1.05, "ocr": 1.0}


def tokenize(text: str) -> list[str]:
    return _TOKEN_RE.findall((text or "").casefold())


def _make_snippet(text: str, terms: list[str], radius: int = 80) -> str:
    clean = " ".join((text or "").split())
    if not clean:
        return ""
    if not terms:
        return clean[: radius * 2]
    lower = clean.casefold()
    pos = -1
    for term in terms:
        idx = lower.find(term)
        if idx >= 0 and (pos < 0 or idx < pos):
            pos = idx
    if pos < 0:
        return clean[: radius * 2]
    start = max(0, pos - radius)
    end = min(len(clean), pos + radius)
    prefix = "…" if start > 0 else ""
    suffix = "…" if end < len(clean) else ""
    return f"{prefix}{clean[start:end].strip()}{suffix}"


@dataclass(frozen=True)
class _Entry:
    doc_id: int
    kind: str
    item_id: int
    title: str
    ref: str
    ref_norm: str
    subtitle: str
    category: str
    category_norm: str
    lot: str
    lot_norm: str
    status: str
    date: str
    blob: str
    view_url: str
    drive_url: str
    cfg_index: int | None
    letter_id: int | None
    document_id: int | None


class SearchEngine:
    """In-memory inverted index over records, letters, files, and OCR pages."""

    def __init__(self) -> None:
        self._entries: list[_Entry] = []
        self._postings: dict[str, set[int]] = defaultdict(set)
        self._counts_by_kind: dict[str, int] = {"record": 0, "letter": 0, "file": 0, "ocr": 0}

    def rebuild(
        self,
        records: Iterable[RecordItem] = (),
        letters: Iterable[LetterItem] = (),
        files: Iterable[IndexedFile] = (),
        ocr_pages: Iterable[OcrPage] = (),
    ) -> None:
        entries: list[_Entry] = []
        postings: dict[str, set[int]] = defaultdict(set)
        counts: dict[str, int] = {"record": 0, "letter": 0, "file": 0, "ocr": 0}

        def add(entry: _Entry, *fields: str) -> None:
            idx = entry.doc_id
            entries.append(entry)
            counts[entry.kind] = counts.get(entry.kind, 0) + 1
            seen: set[str] = set()
            for field_text in fields:
                for tok in tokenize(field_text):
                    if tok not in seen:
                        seen.add(tok)
                        postings[tok].add(idx)

        for r in records:
            ref = r.file_no or r.request_no or r.sn
            blob = build_search_blob(
                r.description,
                r.file_no,
                r.request_no,
                r.engineer_comments,
                r.categories,
                r.sub_categories,
                r.action_assign_to,
                r.lot,
                r.sheet,
                r.action_status,
                r.filters,
            )
            subtitle = " · ".join(p for p in (r.category_display or r.categories, r.lot, r.action_status or "pending") if p)
            add(
                _Entry(
                    doc_id=len(entries),
                    kind="record",
                    item_id=r.id,
                    title=r.description or ref or f"Record #{r.id}",
                    ref=ref,
                    ref_norm=ref.casefold(),
                    subtitle=subtitle,
                    category=r.category_display or r.categories or "Records",
                    category_norm=(r.category_display or r.categories or "Records").casefold(),
                    lot=r.lot,
                    lot_norm=r.lot.casefold(),
                    status=r.action_status,
                    date=r.receive_date,
                    blob=blob,
                    view_url="",
                    drive_url=r.primary_drive_url,
                    cfg_index=r.cfg_index,
                    letter_id=None,
                    document_id=None,
                ),
                r.file_no,
                r.request_no,
                r.description,
                blob,
            )

        for l in letters:
            blob = build_search_blob(
                l.letter_no,
                l.subject,
                l.sender,
                l.recipient,
                l.tags,
                l.remarks,
                l.in_response_to,
                l.lot,
                l.sheet,
                l.status,
            )
            subtitle = " · ".join(p for p in (l.direction, l.sheet, l.sender or l.recipient, l.status) if p)
            add(
                _Entry(
                    doc_id=len(entries),
                    kind="letter",
                    item_id=l.id,
                    title=l.subject or l.letter_no or f"Letter #{l.id}",
                    ref=l.letter_no,
                    ref_norm=l.letter_no.casefold(),
                    subtitle=subtitle,
                    category="Letters",
                    category_norm="letters",
                    lot=l.lot,
                    lot_norm=l.lot.casefold(),
                    status=l.status,
                    date=l.date_ad,
                    blob=blob,
                    view_url="",
                    drive_url=l.primary_drive_url,
                    cfg_index=None,
                    letter_id=l.id,
                    document_id=None,
                ),
                l.letter_no,
                l.subject,
                blob,
            )

        for f in files:
            blob = build_search_blob(
                f.name,
                f.folder,
                f.root,
                f.rel_path,
                f.category,
                f.lot,
                " ".join(f.log_descriptions),
            )
            subtitle = " · ".join(p for p in (f.root, f.folder or "top level", f".{f.ext}" if f.ext else "") if p)
            add(
                _Entry(
                    doc_id=len(entries),
                    kind="file",
                    item_id=f.id,
                    title=f.name,
                    ref=f.ext.upper() if f.ext else "",
                    ref_norm=f.name.casefold(),
                    subtitle=subtitle,
                    category=f.category or "Files",
                    category_norm=(f.category or "Files").casefold(),
                    lot=f.lot,
                    lot_norm=f.lot.casefold(),
                    status="",
                    date=f.modified[:10] if f.modified else "",
                    blob=blob,
                    view_url=f"/api/files/{f.id}/view",
                    drive_url=safe_drive_url(f.drive_url),
                    cfg_index=None,
                    letter_id=None,
                    document_id=None,
                ),
                f.name,
                f.folder,
                blob,
            )

        for p in ocr_pages:
            blob = build_search_blob(p.letter_no, p.title, p.text)
            add(
                _Entry(
                    doc_id=len(entries),
                    kind="ocr",
                    item_id=p.document_id,
                    title=p.title or p.letter_no or f"Document #{p.document_id}",
                    ref=f"{p.letter_no} · p.{p.page}" if p.letter_no else f"p.{p.page}",
                    ref_norm=p.letter_no.casefold(),
                    subtitle=f"OCR page {p.page}",
                    category=p.category,
                    category_norm=p.category.casefold(),
                    lot=p.lot,
                    lot_norm=p.lot.casefold(),
                    status="",
                    date=p.date,
                    blob=blob,
                    view_url=f"/api/letter-search/documents/{p.document_id}/pages/{p.page}/image",
                    drive_url=safe_drive_url(p.drive_url),
                    cfg_index=None,
                    letter_id=p.letter_id,
                    document_id=p.document_id,
                ),
                p.letter_no,
                p.title,
                p.text,
            )

        self._entries = entries
        self._postings = postings
        self._counts_by_kind = counts

    def search(
        self,
        query: str = "",
        *,
        kind: str = "",
        category: str = "",
        lot: str = "",
        limit: int = 24,
    ) -> dict[str, object]:
        t0 = time.perf_counter()
        norm_kind = (kind or "").strip().casefold()
        norm_cat = (category or "").strip().casefold()
        norm_lot = (lot or "").strip().casefold()
        raw_q = (query or "").strip()
        q_lower = raw_q.casefold()
        terms = tokenize(raw_q)

        # Gather candidate doc ids via inverted index (AND across all terms, prefix aware).
        candidates: set[int] | None = None
        if terms:
            all_vocab = self._postings
            for term in terms:
                matched: set[int] = set(all_vocab.get(term, ()))
                if len(term) >= 2:
                    for token, ids in all_vocab.items():
                        if token.startswith(term):
                            matched.update(ids)
                candidates = matched if candidates is None else (candidates & matched)
                if not candidates:
                    break
        else:
            candidates = set(range(len(self._entries)))

        scored: list[SearchHit] = []
        counts: dict[str, int] = {"record": 0, "letter": 0, "file": 0, "ocr": 0}

        for doc_id in (candidates or ()):
            e = self._entries[doc_id]
            if norm_cat and norm_cat not in e.category_norm:
                continue
            if norm_lot and norm_lot not in e.lot_norm:
                continue
            counts[e.kind] = counts.get(e.kind, 0) + 1
            if norm_kind and norm_kind != "all" and e.kind != norm_kind:
                continue

            score = 1.0
            if q_lower:
                title_lower = e.title.casefold()
                if e.ref_norm and e.ref_norm == q_lower:
                    score += _EXACT_REF_BONUS
                elif e.ref_norm and q_lower in e.ref_norm:
                    score += _PREFIX_REF_BONUS
                if q_lower in title_lower:
                    score += 10.0
                for term in terms:
                    if term in e.ref_norm:
                        score += 6.0
                    if term in title_lower:
                        score += 4.0
            score *= _KIND_WEIGHT.get(e.kind, 1.0)

            scored.append(
                SearchHit(
                    kind=e.kind,
                    id=e.item_id,
                    title=e.title,
                    ref=e.ref,
                    subtitle=e.subtitle,
                    category=e.category,
                    lot=e.lot,
                    status=e.status,
                    date=e.date,
                    score=score,
                    snippet=_make_snippet(e.blob, terms) if terms else e.subtitle,
                    view_url=e.view_url,
                    drive_url=e.drive_url,
                    cfg_index=e.cfg_index,
                    letter_id=e.letter_id,
                    document_id=e.document_id,
                )
            )

        scored.sort(key=lambda h: (-h.score, h.date or "", h.title.casefold()))
        capped = max(1, min(limit, 200))
        took_ms = round((time.perf_counter() - t0) * 1000.0, 2)
        return {
            "items": [h.to_dict() for h in scored[:capped]],
            "total": len(scored),
            "counts": counts,
            "tookMs": took_ms,
        }
