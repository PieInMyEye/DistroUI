"""Pure-stdlib correspondence tracing, party grouping, and thread analysis."""

from __future__ import annotations

import re
from collections import defaultdict
from dataclasses import dataclass
from typing import Iterable

from domain.models import LetterItem, parse_iso_date


def letter_key(letter_no: str) -> str:
    """Canonical join key mirroring web/src/lib/letterThreads.ts::letterKey."""
    key = str(letter_no or "").strip().upper().replace("\\", "/")
    key = re.sub(r"[\s/_:]+", "-", key)
    key = re.sub(r"-+", "-", key).strip("-")
    key = key.replace("BGLOT", "BG-LOT")
    key = key.replace("LOT1", "LOT-1").replace("LOT2", "LOT-2")
    return re.sub(r"-+", "-", key).strip("-")


def letter_keys(letter_no: str) -> tuple[str, ...]:
    key = letter_key(letter_no)
    if not key:
        return ()
    aliases = {
        key,
        key.replace("BG-LOT", "BGLOT"),
        re.sub(r"[^A-Z0-9&]+", "", key),
    }
    return (key, *sorted(a for a in aliases if a and a != key))


def split_refs(value: str | Iterable[str]) -> list[str]:
    if isinstance(value, str):
        parts = re.split(r"[;,\n]+", value)
    else:
        parts = [str(p) for p in value]
    seen: set[str] = set()
    out: list[str] = []
    for part in parts:
        cleaned = part.strip()
        if cleaned and cleaned.casefold() not in seen:
            seen.add(cleaned.casefold())
            out.append(cleaned)
    return out


def letter_party(letter: LetterItem) -> str:
    """Determine external counterparty: incoming -> sender, outgoing -> recipient."""
    is_incoming = letter.direction.strip().casefold().startswith("in")
    primary = letter.sender if is_incoming else letter.recipient
    fallback = letter.recipient if is_incoming else letter.sender
    return (primary or fallback or letter.sheet or "").strip() or "Unspecified party"


def _newest_first_key(letter: LetterItem) -> tuple[int, int, int]:
    parsed = parse_iso_date(letter.date_ad)
    if parsed is None:
        return (1, 0, letter.id)
    return (0, -parsed.toordinal(), letter.id)


def _find(parent: list[int], i: int) -> int:
    root = i
    while parent[root] != root:
        parent[root] = parent[parent[root]]
        root = parent[root]
    return root


def _union(parent: list[int], a: int, b: int) -> None:
    ra, rb = _find(parent, a), _find(parent, b)
    if ra != rb:
        parent[rb] = ra


@dataclass(frozen=True)
class LetterTraceResult:
    letter: LetterItem
    ancestors: list[LetterItem]
    descendants: list[LetterItem]
    same_number: list[LetterItem]
    unresolved_refs: list[str]
    history: list[LetterItem]

    def to_dict(self) -> dict[str, object]:
        return {
            "letter": self.letter.to_dict(),
            "ancestors": [l.to_dict() for l in self.ancestors],
            "descendants": [l.to_dict() for l in self.descendants],
            "same_number": [l.to_dict() for l in self.same_number],
            "unresolved_refs": list(self.unresolved_refs),
            "history": [l.to_dict() for l in self.history],
        }


def build_threads(letters: list[LetterItem]) -> dict[int, list[LetterItem]]:
    """Group letters transitively by canonical letter_no and in_response_to links."""
    parent = list(range(len(letters)))
    by_key: dict[str, list[int]] = defaultdict(list)
    for idx, letter in enumerate(letters):
        for k in letter_keys(letter.letter_no):
            by_key[k].append(idx)

    for bucket in by_key.values():
        for idx in bucket[1:]:
            _union(parent, bucket[0], idx)

    for idx, letter in enumerate(letters):
        for ref in split_refs(letter.in_response_to):
            for k in letter_keys(ref):
                for other_idx in by_key.get(k, ()):
                    _union(parent, idx, other_idx)

    grouped: dict[int, list[LetterItem]] = defaultdict(list)
    for idx, letter in enumerate(letters):
        grouped[_find(parent, idx)].append(letter)

    result: dict[int, list[LetterItem]] = {}
    for bucket in grouped.values():
        ordered = sorted(bucket, key=_newest_first_key)
        for item in ordered:
            result[item.id] = ordered
    return result


def group_letters_by_party(letters: list[LetterItem]) -> list[dict[str, object]]:
    """Group letters by counterparty with per-party connected letter counts."""
    threads = build_threads(letters)
    buckets: dict[str, list[LetterItem]] = defaultdict(list)
    labels: dict[str, str] = {}
    for letter in letters:
        label = letter_party(letter)
        key = re.sub(r"[^a-z0-9]+", "-", label.casefold()).strip("-") or "unspecified"
        labels.setdefault(key, label)
        buckets[key].append(letter)

    groups: list[dict[str, object]] = []
    for key, items in buckets.items():
        ordered = sorted(items, key=_newest_first_key)
        connected = sum(
            1
            for item in ordered
            if len(threads.get(item.id, ())) > 1 or bool(split_refs(item.in_response_to))
        )
        groups.append(
            {
                "key": key,
                "label": labels[key],
                "count": len(ordered),
                "connected_count": connected,
                "letters": [item.to_dict() for item in ordered],
            }
        )
    groups.sort(key=lambda g: (-int(g["count"]), str(g["label"]).casefold()))
    return groups


def trace_letter(letters: list[LetterItem], target_id: int) -> LetterTraceResult | None:
    """Compute direct ancestors, descendants, duplicates, unresolved refs, and full chain."""
    target = next((l for l in letters if l.id == target_id), None)
    if target is None:
        return None

    by_key: dict[str, list[LetterItem]] = defaultdict(list)
    for item in letters:
        for k in letter_keys(item.letter_no):
            by_key[k].append(item)

    target_keys = set(letter_keys(target.letter_no))
    same_number = sorted(
        {
            item.id: item
            for item in letters
            if item.id != target.id and target_keys.intersection(letter_keys(item.letter_no))
        }.values(),
        key=_newest_first_key,
    )

    ancestors_map: dict[int, LetterItem] = {}
    unresolved: list[str] = []
    for ref in split_refs(target.in_response_to):
        matched = False
        for k in letter_keys(ref):
            hits = by_key.get(k)
            if hits:
                matched = True
                for item in hits:
                    if item.id != target.id:
                        ancestors_map[item.id] = item
        if not matched:
            unresolved.append(ref)

    descendants_map: dict[int, LetterItem] = {}
    for item in letters:
        if item.id == target.id:
            continue
        for ref in split_refs(item.in_response_to):
            if target_keys.intersection(letter_keys(ref)):
                descendants_map[item.id] = item
                break

    threads = build_threads(letters)
    history = threads.get(target.id, [target])
    return LetterTraceResult(
        letter=target,
        ancestors=sorted(ancestors_map.values(), key=_newest_first_key),
        descendants=sorted(descendants_map.values(), key=_newest_first_key),
        same_number=same_number,
        unresolved_refs=unresolved,
        history=history,
    )
