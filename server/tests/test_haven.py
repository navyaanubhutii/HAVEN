"""Comprehensive regression & real OCR integration tests for HAVEN Stage 1.

Run:
    cd server && python -m unittest discover -s tests -v
"""
from __future__ import annotations

import asyncio
import io
import os
import sys
import unittest
from datetime import date, timedelta
from unittest.mock import patch

from PIL import Image, ImageDraw, ImageFont

# Ensure server root is importable regardless of working directory
SERVER_DIR = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
if SERVER_DIR not in sys.path:
    sys.path.insert(0, SERVER_DIR)

from expiry_engine import (
    calculate_item_status,
    compute_pantry_health,
    estimate_expiry_info,
    parse_iso_date,
)
from product_catalog import CATEGORIES, classify_product, normalize_product_name
from receipt_ocr import (
    OCRTimeoutError,
    extract_receipt_ocr,
    get_ocr_status,
    resolve_tesseract_cmd,
)
from receipt_parser import parse_receipt_csv, parse_receipt_text
from scan_service import MAX_SCAN_BYTES, process_scan_file


class FakeUpload:
    def __init__(self, contents: bytes, name: str = "receipt.txt", mime: str = "text/plain"):
        self.contents = contents
        self.filename = name
        self.content_type = mime

    async def read(self, limit: int = -1) -> bytes:
        return self.contents if limit < 0 else self.contents[:limit]


def _load_test_font(size: int = 24):
    """Load a crisp TrueType font available on Windows or Linux CI."""
    candidates = [
        r"C:\Windows\Fonts\consola.ttf",
        r"C:\Windows\Fonts\arial.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
        "/usr/share/fonts/truetype/liberation/LiberationMono-Regular.ttf",
    ]
    for path in candidates:
        if os.path.isfile(path):
            return ImageFont.truetype(path, size=size)
    return ImageFont.load_default()


def _make_synthetic_receipt_image(
    lines: list[str],
    fmt: str = "PNG",
    bg: int = 255,
    fg: int = 15,
    size_px: tuple[int, int] | None = None,
    rotate_deg: float = 0.0,
) -> bytes:
    """Render a clean synthetic grocery receipt image (zero personal data)."""
    font = _load_test_font(26)
    line_height = 40
    width = size_px[0] if size_px else 900
    height = size_px[1] if size_px else max(220, 80 + len(lines) * line_height)
    img = Image.new("RGB", (width, height), (bg, bg, bg))
    draw = ImageDraw.Draw(img)
    y = 40
    for line in lines:
        draw.text((40, y), line, fill=(fg, fg, fg), font=font)
        y += line_height
    if rotate_deg:
        img = img.rotate(rotate_deg, expand=True, fillcolor=(bg, bg, bg))
    buf = io.BytesIO()
    img.save(buf, format=fmt)
    return buf.getvalue()


class ExpiryEngineTests(unittest.TestCase):
    def test_expired_today_use_soon_and_fresh(self):
        ref = date(2026, 12, 29)
        self.assertEqual(calculate_item_status("2026-12-28", reference_date=ref)["status"], "expired")
        self.assertEqual(calculate_item_status("2026-12-29", reference_date=ref)["status"], "expiring_today")
        self.assertEqual(calculate_item_status("2026-12-31", reference_date=ref)["status"], "use_soon")
        self.assertEqual(calculate_item_status("2027-01-05", reference_date=ref)["status"], "fresh")

    def test_invalid_and_unknown_dates_do_not_fabricate(self):
        empty = calculate_item_status("")
        self.assertEqual(empty["status"], "unknown")
        self.assertIsNone(empty["days_remaining"])
        self.assertEqual(empty["expiry_source"], "unknown")

        bad = calculate_item_status("2026-02-30")
        self.assertEqual(bad["status"], "unknown")
        self.assertFalse(bad["is_valid_date"])
        self.assertIsNone(bad["days_remaining"])

        with self.assertRaises(ValueError):
            parse_iso_date("not-a-date")

    def test_estimate_expiry_marks_source_as_estimated(self):
        info = estimate_expiry_info("Amul Taaza Milk 1L", "Dairy", purchase_date="2026-12-29")
        self.assertEqual(info["expiry_source"], "estimated")
        self.assertEqual(info["expiry_basis"], "product_rule")
        self.assertEqual(info["expiry_date"], "2027-01-01")

    def test_empty_pantry_and_unknown_items_health(self):
        empty = compute_pantry_health([])
        self.assertEqual(empty["health_score"], 100)
        self.assertEqual(empty["total_items"], 0)
        self.assertEqual(empty["unknown_count"], 0)

        with_unknown = compute_pantry_health([{"expiry_date": ""}, {"expiry_date": str(date.today() + timedelta(days=10))}])
        self.assertEqual(with_unknown["unknown_count"], 1)
        self.assertEqual(with_unknown["fresh_count"], 1)
        self.assertEqual(with_unknown["health_score"], 100)


class ProductCatalogTests(unittest.TestCase):
    def test_indian_grocery_categorization(self):
        cases = {
            "Aashirvaad Shudh Chakki Atta 5kg": "Grains",
            "Fortune Maida 1kg": "Grains",
            "Sooji Rava 500g": "Grains",
            "Toor Dal 1kg": "Pulses",
            "Amul Masti Dahi 400g": "Dairy",
            "Fresh Paneer 200g": "Dairy",
            "Thick Poha 500g": "Grains",
            "Kabuli Chana 1kg": "Pulses",
            "Kashmiri Rajma 500g": "Pulses",
            "Fresh Methi Bunch": "Vegetables",
            "Palak Leaves 250g": "Vegetables",
            "Everest Jeera Whole 100g": "Spices",
            "Haldi Powder 200g": "Spices",
            "Whole Wheat Bread": "Bakery",
            "Haldiram Bhujia 400g": "Snacks",
            "Green Tea Bags": "Beverages",
            "Fresh Chicken Breast 500g": "Meat & Seafood",
            "McCain Frozen French Fries": "Frozen Foods",
            "Vim Dishwash Liquid 500ml": "Household Essentials",
        }
        for name, expected_cat in cases.items():
            res = classify_product(name)
            self.assertIn(res["category"], CATEGORIES)
            self.assertEqual(res["category"], expected_cat, f"Failed for {name}: got {res}")

    def test_peanut_butter_and_milk_chocolate_guards(self):
        self.assertEqual(classify_product("Pintola Peanut Butter 500g")["category"], "Snacks")
        self.assertEqual(classify_product("Cadbury Dairy Milk Chocolate")["category"], "Snacks")

    def test_normalization_matches_sizes(self):
        self.assertEqual(
            normalize_product_name("Amul Taaza Milk 1L"),
            normalize_product_name("Fresh Amul Taaza Milk 500 ml"),
        )


class ReceiptParserTests(unittest.TestCase):
    def test_dmart_style_receipt_with_indian_items_and_metadata(self):
        receipt = """
        DMart - Avenue Supermarts Ltd
        Sector 14 Road, PIN 400001
        Tel: 022-12345678
        GSTIN: 27AABCA1234F1Z5
        Invoice No: DM-998877
        Date: 28/12/2026
        Particulars          Qty   Rate    Amount
        ------------------------------------------
        Aashirvaad Atta 5kg   1    245.00  245.00
        Amul Taaza Milk 1L
        2 x 56.00 = 112.00
        Toor Dal 1kg          1    165.00  165.00
        Amul Masti Dahi 400g  1    35.00   35.00
        Fresh Palak 250g      1    20.00   20.00
        Organic Cashew 250g   1    240.00  240.00
        Green Cardamom 50g    1    115.00  115.00
        Total Corn Flakes 500g 1   185.00  185.00
        CGST @ 2.5%                        12.00
        SGST @ 2.5%                        12.00
        Discount                           -20.00
        Grand Total                     Rs 1121.00
        Payment Mode: UPI
        Thank you for shopping! Visit again.
        """
        parsed = parse_receipt_text(receipt)
        meta = parsed["receipt_meta"]
        items = parsed["detected_items"]
        names = [it["name"] for it in items]

        self.assertEqual(meta["merchant_name"], "DMart")
        self.assertEqual(meta["currency"], "INR")
        self.assertEqual(meta["purchase_date"], "2026-12-28")
        self.assertEqual(meta["receipt_total"], 1121.0)
        self.assertEqual(meta["total_discount_detected"], 20.0)

        # Ensure metadata excluded and valid groceries containing 'cashew', 'cardamom', 'total corn flakes' preserved
        self.assertEqual(len(items), 8, f"Unexpected items: {names}")
        self.assertTrue(any("Cashew" in n for n in names))
        self.assertTrue(any("Cardamom" in n for n in names))
        self.assertTrue(any("Total Corn Flakes" in n for n in names))

        milk = next(it for it in items if "Milk" in it["name"])
        self.assertEqual(milk["quantity"], 2.0)
        self.assertEqual(milk["unit_price"], 56.0)
        self.assertEqual(milk["total_price"], 112.0)
        self.assertEqual(milk["expiry_source"], "estimated")
        self.assertIsNone(milk["ocr_confidence"])

    def test_quick_commerce_retailer_detection(self):
        for header, expected in [
            ("Reliance Smart Bazaar", "Reliance Smart"),
            ("More Supermarket", "More Supermarket"),
            ("BigBasket Order Summary", "BigBasket"),
            ("Blinkit Instant Delivery", "Blinkit"),
            ("Zepto Invoice", "Zepto"),
            ("Swiggy Instamart", "Swiggy Instamart"),
        ]:
            parsed = parse_receipt_text(f"{header}\nPaneer 200g  ₹95.00\nGrand Total ₹95.00")
            self.assertEqual(parsed["receipt_meta"]["merchant_name"], expected)
            self.assertEqual(parsed["receipt_meta"]["currency"], "INR")

    def test_csv_receipt_parsing(self):
        csv_text = (
            "name,qty,unit,price,category,date,expiry_date\n"
            "Amul Paneer,200,g,95.00,Dairy,2026-12-28,2027-01-02\n"
            "Rajma Chitra,1,kg,160.00,,2026-12-28,\n"
        )
        parsed = parse_receipt_csv(csv_text)
        items = parsed["detected_items"]
        self.assertEqual(len(items), 2)
        self.assertEqual(items[0]["expiry_source"], "user_entered")
        self.assertEqual(items[0]["expiry_date"], "2027-01-02")
        self.assertEqual(items[1]["category"], "Pulses")
        self.assertEqual(items[1]["expiry_source"], "estimated")

    def test_empty_receipt_returns_no_items(self):
        parsed = parse_receipt_text("   \n----\nThank you\n")
        self.assertEqual(parsed["detected_items"], [])


class ScanServiceSecurityTests(unittest.TestCase):
    def test_missing_and_empty_file_rejected(self):
        res_none = asyncio.run(process_scan_file(None, "receipt"))
        self.assertFalse(res_none["success"])
        self.assertEqual(res_none["http_status"], 400)

        res_empty = asyncio.run(process_scan_file(FakeUpload(b"", "empty.txt", "text/plain"), "receipt"))
        self.assertFalse(res_empty["success"])
        self.assertEqual(res_empty["error_code"], "empty_file")

    def test_corrupted_and_spoofed_images_rejected(self):
        res_fake = asyncio.run(process_scan_file(FakeUpload(b"fakepng", "photo.png", "image/png"), "receipt"))
        self.assertFalse(res_fake["success"])
        self.assertEqual(res_fake["http_status"], 415)
        self.assertEqual(res_fake["detected_items"], [])

        # Valid PNG magic header but corrupted payload
        res_corrupt = asyncio.run(
            process_scan_file(
                FakeUpload(b"\x89PNG\r\n\x1a\n" + b"corruptdata" * 5, "corrupt.png", "image/png"),
                "receipt",
            )
        )
        self.assertFalse(res_corrupt["success"])
        self.assertEqual(res_corrupt["error_code"], "invalid_image")

    def test_unsupported_format_rejected(self):
        res = asyncio.run(process_scan_file(FakeUpload(b"%PDF-1.4 fake", "doc.pdf", "application/pdf"), "receipt"))
        self.assertFalse(res["success"])
        self.assertEqual(res["http_status"], 415)

    def test_oversized_file_rejected(self):
        res = asyncio.run(process_scan_file(FakeUpload(b"a" * (MAX_SCAN_BYTES + 1), "big.txt", "text/plain"), "receipt"))
        self.assertFalse(res["success"])
        self.assertEqual(res["http_status"], 413)
        self.assertEqual(res["error_code"], "file_too_large")

    def test_ocr_timeout_returns_504_and_no_fabricated_items(self):
        png = _make_synthetic_receipt_image(["Amul Milk 1L 56.00"], fmt="PNG")
        with patch("scan_service.extract_receipt_ocr", side_effect=OCRTimeoutError("OCR timed out")):
            res = asyncio.run(process_scan_file(FakeUpload(png, "r.png", "image/png"), "receipt"))
        self.assertFalse(res["success"])
        self.assertEqual(res["http_status"], 504)
        self.assertEqual(res["error_code"], "ocr_timeout")
        self.assertEqual(res["detected_items"], [])

    def test_text_file_extraction_works(self):
        res = asyncio.run(
            process_scan_file(FakeUpload(b"Whole Wheat Bread 1 pack 45.00\nGST 5.00\nTOTAL 50.00", "list.txt", "text/plain"))
        )
        self.assertTrue(res["success"])
        self.assertEqual(res["method"], "receipt_text_parser")
        self.assertEqual(len(res["detected_items"]), 1)
        self.assertEqual(res["detected_items"][0]["total_price"], 45.0)
        self.assertIsNone(res["detected_items"][0]["ocr_confidence"])


class RealTesseractOCRIntegrationTests(unittest.TestCase):
    """Runs REAL Tesseract OCR on synthetically generated receipt images."""

    @classmethod
    def setUpClass(cls):
        cls.tesseract_available = resolve_tesseract_cmd() is not None

    def test_tesseract_status_reports_english_data(self):
        if not self.tesseract_available:
            self.skipTest("Tesseract binary not installed in this environment")
        status = get_ocr_status()
        self.assertTrue(status["available"], f"Tesseract unavailable: {status}")
        self.assertTrue(status["language_installed"])
        self.assertIn("eng", status["available_languages"])

    def test_real_ocr_pipeline_on_synthetic_indian_receipt_png(self):
        if not self.tesseract_available:
            self.skipTest("Tesseract binary not installed in this environment")
        lines = [
            "RELIANCE SMART",
            "Date: 28/12/2026",
            "Amul Taaza Milk 1L        56.00",
            "Aashirvaad Atta 5kg      245.00",
            "Toor Dal 1kg             165.00",
            "Fresh Palak 250g          25.00",
            "CGST 2.5%                  5.00",
            "Grand Total              496.00",
        ]
        img_bytes = _make_synthetic_receipt_image(lines, fmt="PNG")
        res = asyncio.run(process_scan_file(FakeUpload(img_bytes, "synthetic.png", "image/png"), "receipt"))

        self.assertTrue(res["success"], f"OCR pipeline failed: {res}")
        self.assertEqual(res["method"], "local_tesseract_ocr")
        self.assertIsNotNone(res["ocr_diagnostics"])
        self.assertIsNotNone(res["ocr_diagnostics"]["mean_confidence"])
        self.assertGreater(res["ocr_diagnostics"]["mean_confidence"], 0.5)

        joined_names = " ".join(it["name"].lower() for it in res["detected_items"])
        self.assertIn("milk", joined_names)
        self.assertIn("atta", joined_names)
        self.assertIn("dal", joined_names)
        self.assertIn("palak", joined_names)
        # Ensure real OCR confidence is attached to extracted items
        for it in res["detected_items"]:
            self.assertIsNotNone(it["ocr_confidence"])
            self.assertEqual(it["expiry_source"], "estimated")

    def test_real_ocr_supports_jpeg_and_webp(self):
        if not self.tesseract_available:
            self.skipTest("Tesseract binary not installed in this environment")
        lines = [
            "DMART",
            "Amul Masti Dahi 400g      35.00",
            "Whole Wheat Bread         45.00",
            "Grand Total               80.00",
        ]
        for fmt, mime, ext in [("JPEG", "image/jpeg", "jpg"), ("WEBP", "image/webp", "webp")]:
            img_bytes = _make_synthetic_receipt_image(lines, fmt=fmt)
            res = asyncio.run(process_scan_file(FakeUpload(img_bytes, f"r.{ext}", mime), "receipt"))
            self.assertTrue(res["success"], f"{fmt} OCR failed: {res}")
            self.assertGreaterEqual(len(res["detected_items"]), 2)

    def test_real_ocr_low_contrast_image_preprocessing(self):
        if not self.tesseract_available:
            self.skipTest("Tesseract binary not installed in this environment")
        lines = [
            "BLINKIT",
            "Fresh Paneer 200g         95.00",
            "Green Chilli 100g         15.00",
            "Grand Total              110.00",
        ]
        # Dim, low-contrast receipt triggers enhanced preprocessing
        img_bytes = _make_synthetic_receipt_image(lines, fmt="PNG", bg=185, fg=110)
        ocr_res = extract_receipt_ocr(img_bytes)
        self.assertIn("paneer", ocr_res.raw_text.lower())
        self.assertIn("autocontrast", ocr_res.preprocessing_applied)

    def test_real_ocr_with_user_rotation(self):
        if not self.tesseract_available:
            self.skipTest("Tesseract binary not installed in this environment")
        lines = [
            "ZEPTO",
            "Organic Spinach 250g      40.00",
            "Grand Total               40.00",
        ]
        # Image stored rotated 90 degrees counter-clockwise; user rotates 90 clockwise
        img_bytes = _make_synthetic_receipt_image(lines, fmt="PNG", rotate_deg=90)
        ocr_res = extract_receipt_ocr(img_bytes, user_rotation=90)
        self.assertIn("spinach", ocr_res.raw_text.lower())
        self.assertIn("user_rotate_90", ocr_res.preprocessing_applied)


class FastAPIEndpointTests(unittest.TestCase):
    def setUp(self):
        from fastapi.testclient import TestClient
        import main

        self.client = TestClient(main.app)

    def test_health_and_scan_status(self):
        r1 = self.client.get("/api/health")
        self.assertEqual(r1.status_code, 200)
        body = r1.json()
        self.assertEqual(body["status"], "online")
        self.assertIn("ocr", body)
        self.assertEqual(len(body["categories"]), 13)

        r2 = self.client.get("/api/scan/status")
        self.assertEqual(r2.status_code, 200)
        self.assertIn("max_scan_bytes", r2.json())

    def test_catalog_classify_endpoint(self):
        r = self.client.get("/api/catalog/classify", params={"name": "Jeera Powder"})
        self.assertEqual(r.status_code, 200)
        self.assertEqual(r.json()["category"], "Spices")

    def test_scan_extract_http_error_codes(self):
        # Unsupported file -> 415
        r_bad = self.client.post(
            "/api/scan/extract",
            files={"file": ("doc.pdf", b"%PDF-1.4", "application/pdf")},
        )
        self.assertEqual(r_bad.status_code, 415)
        self.assertFalse(r_bad.json()["success"])

        # Valid text receipt -> 200
        r_ok = self.client.post(
            "/api/scan/extract",
            files={"file": ("bill.txt", b"DMart\nAmul Milk 1L  56.00\nGrand Total 56.00", "text/plain")},
        )
        self.assertEqual(r_ok.status_code, 200)
        self.assertTrue(r_ok.json()["success"])
        self.assertEqual(r_ok.json()["receipt_meta"]["merchant_name"], "DMart")


if __name__ == "__main__":
    unittest.main()
