"""Product classification facade retained for backwards compatibility.

All simulated / fabricated scan extraction logic has been permanently removed.
Use `scan_service.process_scan_file` and `receipt_parser.parse_receipt_text` for
real receipt ingestion.
"""
from typing import Any, Dict, List

from product_catalog import infer_category, infer_location, infer_unit, classify_product, normalize_product_name
from receipt_parser import extract_items_from_receipt_text

__all__ = [
    "infer_category",
    "infer_location",
    "infer_unit",
    "classify_product",
    "normalize_product_name",
    "extract_items_from_receipt_text",
]
