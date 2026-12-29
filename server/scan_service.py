"""Secure, bounded, honest receipt ingestion service for HAVEN Vision.

Never fabricates grocery items when validation, OCR, or parsing fails.
Enforces upload size limits, content-based format validation, bounded concurrency,
safe logging (never logs receipt images or sensitive payment lines), and zero retention.
"""
from __future__ import annotations

import asyncio
import logging
import os
from typing import Any, Dict, List, Optional

from receipt_ocr import (
    DEFAULT_OCR_LANGUAGE,
    ImageValidationError,
    OCRConfigurationError,
    OCREmptyResultError,
    OCRError,
    OCRTimeoutError,
    UnsupportedFormatError,
    detect_image_format_from_bytes,
    extract_receipt_ocr,
)
from receipt_parser import extract_items_from_receipt_text, parse_receipt_csv, parse_receipt_text

logger = logging.getLogger("haven.vision.service")

MAX_SCAN_BYTES = int(os.getenv("MAX_SCAN_BYTES", str(5 * 1024 * 1024)))
MAX_CONCURRENT_OCR = max(1, min(8, int(os.getenv("MAX_CONCURRENT_OCR", "2"))))
ALLOWED_TEXT_TYPES = {"text/plain", "text/csv", "application/csv", "application/vnd.ms-excel"}
ALLOWED_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp"}
ALLOWED_IMAGE_EXTS = (".jpg", ".jpeg", ".png", ".webp")
ALLOWED_TEXT_EXTS = (".txt", ".csv")

_ocr_semaphore: Optional[asyncio.Semaphore] = None


def _get_ocr_semaphore() -> asyncio.Semaphore:
    global _ocr_semaphore
    if _ocr_semaphore is None:
        _ocr_semaphore = asyncio.Semaphore(MAX_CONCURRENT_OCR)
    return _ocr_semaphore


def _error_response(
    scan_type: str,
    method: str,
    error_code: str,
    message: str,
    http_status: int,
    warnings: Optional[List[str]] = None,
) -> Dict[str, Any]:
    return {
        "success": False,
        "scan_type": scan_type,
        "detected_items": [],
        "method": method,
        "error_code": error_code,
        "message": message,
        "warnings": warnings or [],
        "receipt_meta": None,
        "ocr_diagnostics": None,
        "http_status": http_status,
    }


def _decode_text_bytes(content: bytes) -> str:
    """Decode UTF-8 (with BOM handling) strictly, rejecting binary payloads disguised as text."""
    if b"\x00" in content[:4096]:
        raise UnicodeDecodeError("utf-8", content[:16], 0, 1, "Binary null byte detected")
    return content.decode("utf-8-sig")


async def process_scan_file(
    file: Optional[Any],
    scan_type: str = "receipt",
    rotation: int = 0,
    language: Optional[str] = None,
) -> Dict[str, Any]:
    """Validate, preprocess, OCR (if image), and parse a receipt upload."""
    if file is None:
        return _error_response(
            scan_type,
            "not_processed",
            "missing_file",
            "Upload a JPEG, PNG, WebP receipt image, or a .txt / .csv receipt file.",
            http_status=400,
        )

    filename = (getattr(file, "filename", None) or "").strip()
    filename_lower = filename.lower()
    mime = (getattr(file, "content_type", None) or "").split(";")[0].strip().lower()

    content = await file.read(MAX_SCAN_BYTES + 1)
    if not content:
        return _error_response(
            scan_type,
            "rejected",
            "empty_file",
            "The uploaded file is empty. Choose a valid receipt photo or text file.",
            http_status=400,
        )
    if len(content) > MAX_SCAN_BYTES:
        mb = MAX_SCAN_BYTES / (1024 * 1024)
        return _error_response(
            scan_type,
            "rejected",
            "file_too_large",
            f"File exceeds the {mb:.0f} MB upload limit.",
            http_status=413,
        )

    # Determine actual content type from magic bytes first (never blindly trust MIME headers)
    magic_image_format = detect_image_format_from_bytes(content)
    is_image_candidate = (
        magic_image_format is not None
        or mime in ALLOWED_IMAGE_MIMES
        or filename_lower.endswith(ALLOWED_IMAGE_EXTS)
    )
    is_text_candidate = (
        magic_image_format is None
        and (mime in ALLOWED_TEXT_TYPES or filename_lower.endswith(ALLOWED_TEXT_EXTS))
    )

    if is_image_candidate and not is_text_candidate:
        if magic_image_format is None:
            # User uploaded a corrupted/spoofed file claiming to be an image
            return _error_response(
                scan_type,
                "ocr_failed",
                "invalid_image",
                "This file does not appear to be a valid JPEG, PNG, or WebP image.",
                http_status=415,
            )

        semaphore = _get_ocr_semaphore()
        try:
            await asyncio.wait_for(semaphore.acquire(), timeout=2.0)
        except asyncio.TimeoutError:
            return _error_response(
                scan_type,
                "busy",
                "ocr_busy",
                "The OCR scanner is currently busy processing other receipts. Please retry in a moment.",
                http_status=503,
            )

        try:
            ocr_result = await asyncio.to_thread(
                extract_receipt_ocr,
                content,
                language=language or DEFAULT_OCR_LANGUAGE,
                user_rotation=rotation,
            )
        except UnsupportedFormatError as exc:
            return _error_response(scan_type, "rejected", "unsupported_format", str(exc), http_status=415)
        except ImageValidationError as exc:
            return _error_response(scan_type, "ocr_failed", "invalid_image", str(exc), http_status=400)
        except OCRConfigurationError as exc:
            logger.error("OCR configuration error: %s", exc)
            return _error_response(scan_type, "ocr_unavailable", "ocr_not_configured", str(exc), http_status=503)
        except OCRTimeoutError as exc:
            return _error_response(scan_type, "ocr_timeout", "ocr_timeout", str(exc), http_status=504)
        except OCREmptyResultError as exc:
            return _error_response(scan_type, "ocr_empty", "empty_ocr_result", str(exc), http_status=422)
        except OCRError as exc:
            return _error_response(scan_type, "ocr_failed", "ocr_failed", str(exc), http_status=422)
        except Exception:
            logger.exception("Unexpected OCR failure")
            return _error_response(
                scan_type,
                "ocr_failed",
                "ocr_failed",
                "Could not read this image. Try a clearer photo or enter groceries manually.",
                http_status=422,
            )
        finally:
            semaphore.release()

        line_confs = [line.confidence for line in ocr_result.lines]
        parsed = parse_receipt_text(ocr_result.raw_text, line_confidences=line_confs)
        warnings = list(ocr_result.warnings) + list(parsed["warnings"])
        items = parsed["detected_items"]
        diagnostics = {
            "engine": ocr_result.engine,
            "tesseract_version": ocr_result.tesseract_version,
            "language": ocr_result.language,
            "mean_confidence": ocr_result.mean_confidence,
            "lines_recognized": len(ocr_result.lines),
            "preprocessing_applied": ocr_result.preprocessing_applied,
            "image_dimensions": {"width": ocr_result.image_width, "height": ocr_result.image_height},
            "elapsed_ms": ocr_result.elapsed_ms,
        }
        return {
            "success": bool(items),
            "scan_type": scan_type,
            "detected_items": items,
            "method": "local_tesseract_ocr",
            "error_code": None if items else "no_items_parsed",
            "message": (
                f"Recognized {len(items)} item{'s' if len(items) != 1 else ''}. Review all fields and estimated dates before saving."
                if items
                else "Text was recognized, but no grocery product lines could be identified. Try entering items manually."
            ),
            "warnings": warnings,
            "receipt_meta": parsed["receipt_meta"],
            "ocr_diagnostics": diagnostics,
            "raw_line_count": len(ocr_result.lines),
            "http_status": 200 if items else 422,
        }

    if is_text_candidate:
        try:
            text = _decode_text_bytes(content)
        except UnicodeDecodeError:
            return _error_response(
                scan_type,
                "rejected",
                "invalid_text_encoding",
                "This file is not valid UTF-8 text. Upload a plain UTF-8 .txt or .csv receipt.",
                http_status=400,
            )

        if not text.strip():
            return _error_response(
                scan_type,
                "rejected",
                "empty_receipt",
                "The uploaded receipt file contains no text.",
                http_status=422,
            )

        is_csv = filename_lower.endswith(".csv") or mime in {"text/csv", "application/csv"}
        parsed = parse_receipt_csv(text) if is_csv else parse_receipt_text(text)
        items = parsed["detected_items"]
        method = "receipt_csv_parser" if is_csv else "receipt_text_parser"
        return {
            "success": bool(items),
            "scan_type": scan_type,
            "detected_items": items,
            "method": method,
            "error_code": None if items else "no_items_parsed",
            "message": (
                f"Parsed {len(items)} item{'s' if len(items) != 1 else ''}. Review all fields and estimated dates before saving."
                if items
                else "No grocery product lines were recognized in this file. Try adding items manually."
            ),
            "warnings": parsed["warnings"],
            "receipt_meta": parsed["receipt_meta"],
            "ocr_diagnostics": None,
            "http_status": 200 if items else 422,
        }

    return _error_response(
        scan_type,
        "rejected",
        "unsupported_format",
        "Unsupported file type. Supported formats: JPEG, PNG, WebP, .txt, and .csv.",
        http_status=415,
    )


__all__ = [
    "MAX_SCAN_BYTES",
    "process_scan_file",
    "extract_items_from_receipt_text",
]
