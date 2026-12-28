"""Pure-stdlib unit tests for the DistroBGC Python engine (run with python3 -m unittest)."""

from __future__ import annotations

import unittest
from datetime import date

from config import normalise_header, normalize_status
from domain.bs_calendar import ad_from_bs, bs_from_ad, format_bs
from domain.models import (
    IndexedFile,
    LetterItem,
    OcrPage,
    RecordItem,
    neutralize_formula,
    pending_days,
    safe_drive_url,
)
from domain.search import SearchEngine
from infra.excel import parse_excel_upload
from infra.store import AppStore


class DistroEngineTests(unittest.TestCase):
    def test_bs_calendar_roundtrip_and_anchor(self) -> None:
        anchor_ad = date(2024, 4, 13)
        self.assertEqual(bs_from_ad(anchor_ad), (2081, 1, 1))
        self.assertEqual(format_bs((2081, 1, 1)), "2081-01-01")
        self.assertEqual(ad_from_bs(2081, 1, 1), anchor_ad)
        # 2084 Shrawan has 31 days (Hamro Patro pinned)
        d = ad_from_bs(2084, 4, 31)
        self.assertIsNotNone(d)
        assert d is not None
        self.assertEqual(bs_from_ad(d), (2084, 4, 31))
        self.assertIsNone(ad_from_bs(2084, 4, 32))

    def test_security_and_normalization_helpers(self) -> None:
        self.assertEqual(neutralize_formula("=SUM(A1:A2)"), "'=SUM(A1:A2)")
        self.assertEqual(neutralize_formula("+cmd|'/c calc'"), "'+cmd|'/c calc'")
        self.assertEqual(neutralize_formula("Bridge deck"), "Bridge deck")
        self.assertEqual(safe_drive_url("https://drive.google.com/file/d/abc/view"), "https://drive.google.com/file/d/abc/view")
        self.assertEqual(safe_drive_url("javascript:alert(1)"), "")
        self.assertEqual(safe_drive_url("https://evil.example/file"), "")
        self.assertEqual(normalise_header("Engineer's Comments"), "engineer s comments")
        self.assertEqual(normalize_status("Distrubte"), "distribute")
        self.assertEqual(pending_days("2026-01-01", "Complete", today=date(2026, 2, 1)), 0)
        self.assertEqual(pending_days("2026-01-01", "Pending", today=date(2026, 1, 20)), 19)

    def test_inverted_search_ranks_exact_ref_first(self) -> None:
        engine = SearchEngine()
        engine.rebuild(
            records=[
                RecordItem(id=1, file_no="DRW-101", description="Bridge Pier Reinforcement", lot="Lot 1", action_status="Pending"),
                RecordItem(id=2, file_no="DRW-205", description="Drainage Culvert Plan", lot="Lot 2", action_status="Complete"),
            ],
            letters=[
                LetterItem(id=10, letter_no="BGC-OUT-042", subject="Notice regarding bridge pier concrete"),
            ],
            files=[
                IndexedFile(id=50, name="Bridge_Pier_RevB.pdf", ext="pdf", root="Drawings", category="Drawings"),
            ],
            ocr_pages=[
                OcrPage(document_id=9, letter_id=10, letter_no="BGC-OUT-042", title="Bridge scan", page=2, text="approved bridge pier bearing pad"),
            ],
        )
        exact = engine.search("DRW-101")
        self.assertEqual(exact["total"], 1)
        self.assertEqual(exact["items"][0]["ref"], "DRW-101")

        multi = engine.search("bridge pier")
        self.assertEqual(multi["total"], 4)
        self.assertEqual(multi["counts"]["ocr"], 1)
        self.assertEqual(engine.search("bridge", kind="letter")["total"], 1)

    def test_csv_import_and_store_crud(self) -> None:
        csv_bytes = (
            "File No,Description,Action Status,Lot,GDrive Dis\n"
            "MAR-09,Cement Approval,Pending,2,https://drive.google.com/file/d/xyz/view\n"
            "MAR-10,Evil Link,Pending,1,https://bad.example/x\n"
        ).encode("utf-8")
        detected, sheet, rows = parse_excel_upload(csv_bytes, "test.csv")
        self.assertEqual(detected, "records")
        self.assertEqual(sheet, "Sheet1")
        self.assertEqual(len(rows), 2)
        self.assertEqual(rows[0]["lot"], "Lot 2")
        self.assertEqual(rows[1]["gdrive_dis"], "")

        store = AppStore()
        self.assertEqual(store.import_rows(detected, rows, mode="merge"), 2)
        self.assertEqual(store.search("cement")["total"], 1)
        self.assertEqual(store.meta()["counts"]["records"], 2)

        updated = store.update_record(1, {"action_status": "Complete"})
        self.assertIsNotNone(updated)
        self.assertEqual(store.records[0].action_status, "Complete")
        self.assertTrue(store.delete_record(2))
        self.assertEqual(len(store.records), 1)

    def test_letter_trace_parties_revisions_and_snapshot(self) -> None:
        import tempfile
        from pathlib import Path
        from domain.letter_trace import letter_key

        self.assertEqual(letter_key("BG LOT-1/211"), letter_key("BGLOT1-211"))

        store = AppStore()
        store.create_record({"file_no": "DRW-01", "rev": "Rev.2", "cfg_index": 0, "description": "Abutment"})
        store.create_record({"file_no": "MAR-02", "rev": "Rev.1", "cfg_index": 2, "description": "Steel"})
        l1 = store.create_letter({"letter_no": "BG LOT-1-10", "direction": "IN", "sender": "Contractor Lot 1", "date_ad": "2026-01-10", "subject": "Pier RFI"})
        l2 = store.create_letter({"letter_no": "LASA/2026/011", "direction": "OUT", "recipient": "Contractor Lot 1", "in_response_to": "BGLOT1/10; MISSING-99", "date_ad": "2026-01-14", "subject": "Reply to Pier RFI"})
        store.create_letter({"letter_no": "BG-DOR-01", "direction": "IN", "sender": "DOR", "date_ad": "2026-01-15", "subject": "Notice"})

        trace = store.trace_letter(l2.id)
        assert trace is not None
        self.assertEqual([a["id"] for a in trace["ancestors"]], [l1.id])
        self.assertEqual(trace["unresolved_refs"], ["MISSING-99"])
        self.assertEqual(len(trace["history"]), 2)

        parties = store.parties()
        self.assertEqual(parties[0]["label"], "Contractor Lot 1")
        self.assertEqual(parties[0]["connected_count"], 2)

        revs = store.revisions_summary()
        self.assertEqual(revs["total_revised"], 2)
        self.assertIn("Transmittal of Drawings", revs["by_category"])

        with tempfile.TemporaryDirectory() as tmp:
            snap = Path(tmp) / "state.json"
            store.save_snapshot(snap)
            restored = AppStore()
            loaded = restored.load_snapshot(snap)
            self.assertEqual(loaded, 5)
            self.assertEqual(restored.search("Abutment")["total"], 1)
            self.assertEqual(len(restored.parties()), 2)


if __name__ == "__main__":
    unittest.main()
