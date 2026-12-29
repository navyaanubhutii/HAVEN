"""Regression tests for Haven's expiry rules and honest receipt ingestion.

Run: cd server && python -m unittest discover -s tests -v
"""
import asyncio
import io
import unittest
from datetime import date, timedelta
from types import SimpleNamespace
from expiry_engine import calculate_item_status, compute_pantry_health
from scan_service import extract_items_from_receipt_text, process_scan_file


class FakeUpload:
    def __init__(self, contents: bytes, name="receipt.txt", mime="text/plain"):
        self.contents = contents
        self.filename = name
        self.content_type = mime

    async def read(self, limit):
        return self.contents[:limit]


class ExpiryTests(unittest.TestCase):
    def test_expired_today_and_upcoming(self):
        self.assertEqual(calculate_item_status(str(date.today() - timedelta(days=1)))["status"], "expired")
        self.assertEqual(calculate_item_status(str(date.today()))["status"], "expiring_today")
        self.assertEqual(calculate_item_status(str(date.today() + timedelta(days=2)))["status"], "use_soon")
        self.assertEqual(calculate_item_status(str(date.today() + timedelta(days=7)))["status"], "fresh")

    def test_empty_pantry(self):
        self.assertEqual(compute_pantry_health([])["health_score"], 100)


class ScanTests(unittest.TestCase):
    def test_receipt_text_uses_only_real_lines(self):
        items = extract_items_from_receipt_text("Organic Spinach 40.00\nGST 5.00\nTOTAL 45.00")
        self.assertEqual(len(items), 1)
        self.assertEqual(items[0]["name"], "Organic Spinach")
        self.assertLess(items[0]["confidence"], 0.5)

    def test_no_file_does_not_fake_items(self):
        response = asyncio.run(process_scan_file(None, "receipt"))
        self.assertFalse(response["success"])
        self.assertEqual(response["detected_items"], [])

    def test_image_does_not_fake_ocr(self):
        response = asyncio.run(process_scan_file(FakeUpload(b"fakepng", "photo.png", "image/png"), "receipt"))
        self.assertFalse(response["success"])
        self.assertEqual(response["method"], "ocr_failed")

    def test_ocr_output_is_parsed(self):
        from unittest.mock import patch
        with patch("receipt_ocr.read_receipt_image", return_value="Organic Spinach 40.00"):
            response = asyncio.run(process_scan_file(FakeUpload(b"image", "photo.png", "image/png"), "receipt"))
        self.assertTrue(response["success"])
        self.assertEqual(response["method"], "local_tesseract_ocr")
        self.assertEqual(response["detected_items"][0]["name"], "Organic Spinach")

    def test_text_file_is_parsed(self):
        response = asyncio.run(process_scan_file(FakeUpload(b"Whole Wheat Bread 45.00"), "receipt"))
        self.assertTrue(response["success"])
        self.assertEqual(response["detected_items"][0]["name"], "Whole Wheat Bread")

    def test_oversized_receipt_rejected(self):
        response = asyncio.run(process_scan_file(FakeUpload(b"x" * (5 * 1024 * 1024 + 1)), "receipt"))
        self.assertFalse(response["success"])
        self.assertEqual(response["method"], "rejected")


if __name__ == "__main__":
    unittest.main()
