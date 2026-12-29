"""Safe, transparent scan extraction: no invented grocery matches."""
import asyncio
from datetime import date, timedelta
from typing import Any, Dict, List, Optional
from expiry_engine import estimate_expiry_days

MAX_SCAN_BYTES = 5 * 1024 * 1024
ALLOWED_TEXT_TYPES = {"text/plain", "text/csv"}

def extract_items_from_receipt_text(raw_text: str) -> List[Dict[str, Any]]:
    """Best-effort parsing of *actual provided text*, never hallucinated OCR."""
    from vision_service import infer_category, infer_unit, infer_location
    import re
    detected: List[Dict[str, Any]] = []
    ignored = ("subtotal", "total", "tax", "gst", "cash", "card", "thank you", "receipt", "invoice", "change due", "payment")
    for source_line in raw_text.splitlines()[:150]:
        line = source_line.strip()
        if not line or len(line) > 140 or any(x in line.lower() for x in ignored):
            continue
        # Remove leading quantities and trailing price, preserve genuine product names.
        line = re.sub(r"^\s*\d+(?:[.,]\d+)?\s*[xX*]?\s+", "", line)
        line = re.sub(r"\s+(?:₹|Rs\.?|INR|\$)?\s*\d+(?:[.,]\d{1,2})?\s*$", "", line).strip(" -:|")
        if len(line) < 3 or not re.search(r"[A-Za-z]{3}", line):
            continue
        category = infer_category(line)
        detected.append({
            "name": line[:100], "category": category, "quantity": 1.0,
            "unit": infer_unit(line, category),
            "purchase_date": str(date.today()),
            "expiry_date": str(date.today() + timedelta(days=estimate_expiry_days(line, category))),
            "confidence": 0.35, "storage_location": infer_location(category),
            "is_estimated_expiry": True
        })
    return detected[:40]

async def process_scan_file(file: Optional[Any], scan_type: str) -> Dict[str, Any]:
    if file is None:
        return {"success": False, "scan_type": scan_type, "detected_items": [],
                "method": "not_processed", "message": "Upload a receipt photo or text file."}
    content = await file.read(MAX_SCAN_BYTES + 1)
    if len(content) > MAX_SCAN_BYTES:
        return {"success": False, "scan_type": scan_type, "detected_items": [],
                "method": "rejected", "message": "File exceeds the 5 MB limit."}
    mime = file.content_type or ""
    method = "receipt_text_parser"
    if mime in {"image/jpeg", "image/png", "image/webp"}:
        try:
            from receipt_ocr import read_receipt_image
            text = await asyncio.to_thread(read_receipt_image, content)
            method = "local_tesseract_ocr"
        except Exception:
            return {"success": False, "scan_type": scan_type, "detected_items": [],
                    "method": "ocr_failed", "message": "Could not read this image. Check image quality and server OCR installation."}
    elif mime in ALLOWED_TEXT_TYPES or (file.filename or "").lower().endswith((".txt", ".csv")):
        try:
            text = content.decode("utf-8")
        except UnicodeDecodeError:
            return {"success": False, "scan_type": scan_type, "detected_items": [], "method": "rejected", "message": "Invalid UTF-8 receipt."}
    else:
        return {"success": False, "scan_type": scan_type, "detected_items": [], "method": "rejected", "message": "Unsupported file type."}
    detected = extract_items_from_receipt_text(text)
    return {"success": bool(detected), "scan_type": scan_type, "detected_items": detected,
            "method": method,
            "message": "Review all products and estimated dates before saving." if detected else "No product lines recognized."}
