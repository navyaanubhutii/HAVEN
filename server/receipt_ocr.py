"""Local receipt OCR pipeline powered by Pillow, optional OpenCV, and Tesseract.

Key guarantees:
  - No external AI / cloud OCR APIs; everything executes locally in memory.
  - Configurable via env vars: TESSERACT_CMD, OCR_LANGUAGE, OCR_TIMEOUT_SECONDS.
  - Automatic Tesseract discovery across PATH and standard OS install locations.
  - Validates actual image bytes (magic headers + Pillow verification), not MIME headers.
  - Bounds decoded pixel count, dimensions, and OCR execution timeout.
  - Evaluates image characteristics before applying enhancement/thresholding so
    already-clear receipts are not degraded.
  - Returns measured Tesseract word confidence per line (never fabricated scores).
"""
from __future__ import annotations

import io
import logging
import os
import platform
import shutil
import time
from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Tuple

from PIL import Image, ImageFilter, ImageOps, ImageStat, UnidentifiedImageError

logger = logging.getLogger("haven.vision.ocr")

MAX_IMAGE_PIXELS = int(os.getenv("MAX_IMAGE_PIXELS", str(16_000_000)))
MAX_IMAGE_DIMENSION = int(os.getenv("MAX_IMAGE_DIMENSION", "8000"))
DEFAULT_OCR_LANGUAGE = os.getenv("OCR_LANGUAGE", "eng").strip() or "eng"
DEFAULT_OCR_TIMEOUT_SECONDS = max(3, min(60, int(os.getenv("OCR_TIMEOUT_SECONDS", "15"))))

SUPPORTED_IMAGE_FORMATS = {"JPEG", "PNG", "WEBP"}
SUPPORTED_IMAGE_MIMES = {"image/jpeg", "image/png", "image/webp"}

Image.MAX_IMAGE_PIXELS = MAX_IMAGE_PIXELS

# Optional OpenCV acceleration for uneven lighting, denoising & skew correction.
try:
    import cv2  # type: ignore
    import numpy as np  # type: ignore

    _HAS_CV2 = True
except Exception:
    cv2 = None  # type: ignore
    np = None  # type: ignore
    _HAS_CV2 = False


class OCRError(Exception):
    """Base exception for HAVEN Vision OCR errors."""


class OCRConfigurationError(OCRError):
    """Tesseract binary or requested traineddata language is missing."""


class UnsupportedFormatError(OCRError):
    """Uploaded bytes are not a supported JPEG/PNG/WebP image."""


class ImageValidationError(OCRError):
    """Image is corrupted, truncated, or exceeds pixel/dimension limits."""


class OCRTimeoutError(OCRError):
    """Tesseract exceeded the configured execution timeout."""


class OCREmptyResultError(OCRError):
    """OCR succeeded technically but recognized no usable text."""


@dataclass
class OCRLineResult:
    text: str
    confidence: Optional[float]  # Measured mean word confidence in [0.0, 1.0]


@dataclass
class OCRResult:
    raw_text: str
    lines: List[OCRLineResult] = field(default_factory=list)
    mean_confidence: Optional[float] = None
    language: str = DEFAULT_OCR_LANGUAGE
    tesseract_version: Optional[str] = None
    preprocessing_applied: List[str] = field(default_factory=list)
    image_width: int = 0
    image_height: int = 0
    elapsed_ms: int = 0
    engine: str = "tesseract"
    warnings: List[str] = field(default_factory=list)


def detect_image_format_from_bytes(content: bytes) -> Optional[str]:
    """Identify JPEG, PNG, or WebP from magic bytes (independent of Content-Type)."""
    if len(content) < 12:
        return None
    if content.startswith(b"\xff\xd8\xff"):
        return "JPEG"
    if content.startswith(b"\x89PNG\r\n\x1a\n"):
        return "PNG"
    if content[:4] == b"RIFF" and content[8:12] == b"WEBP":
        return "WEBP"
    return None


def _candidate_tesseract_paths() -> List[str]:
    """Return ordered candidate executable paths without hardcoding user-specific directories."""
    candidates: List[str] = []
    env_cmd = os.getenv("TESSERACT_CMD", "").strip().strip('"')
    if env_cmd:
        candidates.append(env_cmd)

    path_cmd = shutil.which("tesseract")
    if path_cmd:
        candidates.append(path_cmd)

    system = platform.system().lower()
    if system == "windows":
        program_files = os.environ.get("ProgramFiles", r"C:\Program Files")
        program_files_x86 = os.environ.get("ProgramFiles(x86)", r"C:\Program Files (x86)")
        candidates.extend([
            os.path.join(program_files, "Tesseract-OCR", "tesseract.exe"),
            os.path.join(program_files_x86, "Tesseract-OCR", "tesseract.exe"),
        ])
    elif system == "darwin":
        candidates.extend([
            "/opt/homebrew/bin/tesseract",
            "/usr/local/bin/tesseract",
        ])
    else:
        candidates.extend([
            "/usr/bin/tesseract",
            "/usr/local/bin/tesseract",
        ])

    # Deduplicate while preserving order
    seen = set()
    unique: List[str] = []
    for c in candidates:
        norm = os.path.normcase(os.path.abspath(c)) if os.path.isabs(c) else c
        if norm not in seen:
            seen.add(norm)
            unique.append(c)
    return unique


def resolve_tesseract_cmd() -> Optional[str]:
    """Locate a working Tesseract executable."""
    env_cmd = os.getenv("TESSERACT_CMD", "").strip().strip('"')
    if env_cmd:
        if os.path.isfile(env_cmd):
            return env_cmd
        found = shutil.which(env_cmd)
        if found:
            return found
        # Explicit TESSERACT_CMD was set to an invalid path; report missing rather than hiding mistake.
        logger.warning("Configured TESSERACT_CMD does not exist: %s", env_cmd)
        return None

    for candidate in _candidate_tesseract_paths():
        if os.path.isfile(candidate):
            return candidate
    return None


def configure_pytesseract() -> Tuple[Any, str]:
    """Import pytesseract and bind the discovered Tesseract binary."""
    try:
        import pytesseract
    except ImportError as exc:
        raise OCRConfigurationError("Python package 'pytesseract' is not installed on the server.") from exc

    cmd = resolve_tesseract_cmd()
    if not cmd:
        raise OCRConfigurationError(
            "Tesseract OCR executable was not found. Install Tesseract or set the TESSERACT_CMD environment variable."
        )
    pytesseract.pytesseract.tesseract_cmd = cmd
    return pytesseract, cmd


def get_ocr_status(language: Optional[str] = None) -> Dict[str, Any]:
    """Inspect server-side OCR readiness without exposing sensitive host details."""
    lang = (language or os.getenv("OCR_LANGUAGE", DEFAULT_OCR_LANGUAGE)).strip() or "eng"
    env_configured = bool(os.getenv("TESSERACT_CMD", "").strip())
    status: Dict[str, Any] = {
        "available": False,
        "engine": "tesseract",
        "tesseract_version": None,
        "configured_language": lang,
        "available_languages": [],
        "language_installed": False,
        "opencv_available": _HAS_CV2,
        "tesseract_cmd_configured": env_configured,
        "timeout_seconds": int(os.getenv("OCR_TIMEOUT_SECONDS", str(DEFAULT_OCR_TIMEOUT_SECONDS))),
        "max_image_pixels": MAX_IMAGE_PIXELS,
        "max_image_dimension": MAX_IMAGE_DIMENSION,
    }
    try:
        pytesseract, _ = configure_pytesseract()
        version = str(pytesseract.get_tesseract_version())
        langs = pytesseract.get_languages(config="")
        status["tesseract_version"] = version
        status["available_languages"] = sorted(langs)
        requested_parts = [p.strip() for p in lang.split("+") if p.strip()]
        status["language_installed"] = all(p in langs for p in requested_parts)
        status["available"] = bool(status["language_installed"])
        if not status["language_installed"]:
            status["message"] = f"Tesseract is installed, but language data '{lang}' is missing."
    except OCRConfigurationError as exc:
        status["message"] = str(exc)
    except Exception:
        status["message"] = "Unable to query Tesseract OCR status."
    return status


def _validate_and_load_image(content: bytes, user_rotation: int = 0) -> Tuple[Image.Image, List[str]]:
    """Verify magic bytes, decompression limits, EXIF orientation, and optional user rotation."""
    detected_magic = detect_image_format_from_bytes(content)
    if detected_magic not in SUPPORTED_IMAGE_FORMATS:
        raise UnsupportedFormatError("Unsupported image format. Only JPEG, PNG, and WebP images are accepted.")

    steps: List[str] = []
    try:
        with Image.open(io.BytesIO(content)) as probe:
            img_format = (probe.format or "").upper()
            if img_format not in SUPPORTED_IMAGE_FORMATS:
                raise UnsupportedFormatError(
                    f"Unsupported image format ({img_format or 'unknown'}). Only JPEG, PNG, and WebP are accepted."
                )
            w, h = probe.size
            if w <= 0 or h <= 0:
                raise ImageValidationError("Image has invalid dimensions.")
            if w * h > MAX_IMAGE_PIXELS:
                raise ImageValidationError(
                    f"Image exceeds the maximum resolution limit ({MAX_IMAGE_PIXELS // 1_000_000} MP)."
                )
            if max(w, h) > MAX_IMAGE_DIMENSION:
                raise ImageValidationError(
                    f"Image dimensions ({w}x{h}) exceed the maximum allowed edge of {MAX_IMAGE_DIMENSION} px."
                )
            probe.load()
            img = probe.copy()
    except (UnsupportedFormatError, ImageValidationError):
        raise
    except Image.DecompressionBombError as exc:
        raise ImageValidationError("Image is too large to decode safely.") from exc
    except (UnidentifiedImageError, OSError, SyntaxError) as exc:
        raise ImageValidationError("Image file appears corrupted or unreadable.") from exc

    # EXIF orientation correction
    transposed = ImageOps.exif_transpose(img)
    if transposed is not img:
        img = transposed
        steps.append("exif_orient")

    # Apply explicit user rotation if requested (clockwise degrees)
    norm_rot = int(user_rotation or 0) % 360
    if norm_rot in (90, 180, 270):
        # Pillow rotates counter-clockwise for positive angles
        img = img.rotate(-norm_rot, expand=True)
        steps.append(f"user_rotate_{norm_rot}")

    # Composite transparent PNG/WebP onto a white background before grayscale conversion
    if img.mode in ("RGBA", "LA") or (img.mode == "P" and "transparency" in img.info):
        rgba = img.convert("RGBA")
        background = Image.new("RGBA", rgba.size, (255, 255, 255, 255))
        img = Image.alpha_composite(background, rgba).convert("RGB")
        steps.append("alpha_flatten_white")

    # Convert to grayscale
    gray = img.convert("L")
    steps.append("grayscale")

    # Intelligent resizing: downscale overly huge photos, gently upscale tiny receipts
    w, h = gray.size
    longest = max(w, h)
    shortest = min(w, h)
    if longest > 2400:
        scale = 2400.0 / float(longest)
        gray = gray.resize((max(1, int(w * scale)), max(1, int(h * scale))), Image.Resampling.LANCZOS)
        steps.append("resize_downscale")
    elif shortest < 600 and longest < 1400:
        scale = min(2.0, 1200.0 / float(max(1, longest)))
        if scale > 1.15:
            gray = gray.resize((int(w * scale), int(h * scale)), Image.Resampling.BICUBIC)
            steps.append("resize_upscale")

    return gray, steps


def _estimate_skew_angle(gray_arr: Any) -> float:
    """Estimate small skew angle (degrees) using OpenCV foreground bounding box."""
    if not _HAS_CV2:
        return 0.0
    try:
        # Invert so dark text becomes white foreground
        blur = cv2.GaussianBlur(gray_arr, (5, 5), 0)
        _, thresh = cv2.threshold(blur, 0, 255, cv2.THRESH_BINARY_INV + cv2.THRESH_OTSU)
        # Connect characters horizontally to emphasize text lines
        kernel = cv2.getStructuringElement(cv2.MORPH_RECT, (25, 3))
        dilated = cv2.dilate(thresh, kernel, iterations=1)
        coords = np.column_stack(np.where(dilated > 0))
        if len(coords) < 200:
            return 0.0
        # Limit points for speed on dense images
        if len(coords) > 40000:
            step = max(1, len(coords) // 40000)
            coords = coords[::step]
        rect = cv2.minAreaRect(coords[:, ::-1].astype(np.float32))
        angle = float(rect[-1])
        if angle < -45.0:
            angle = 90.0 + angle
        elif angle > 45.0:
            angle = angle - 90.0
        # Only trust modest deskew angles to avoid corrupting vertical receipts
        if 0.8 <= abs(angle) <= 12.0:
            return angle
    except Exception:
        return 0.0
    return 0.0


def _deskew_cv(gray_arr: Any, angle: float) -> Any:
    h, w = gray_arr.shape[:2]
    center = (w // 2, h // 2)
    matrix = cv2.getRotationMatrix2D(center, angle, 1.0)
    return cv2.warpAffine(
        gray_arr,
        matrix,
        (w, h),
        flags=cv2.INTER_CUBIC,
        borderMode=cv2.BORDER_CONSTANT,
        borderValue=255,
    )


def _assess_image_quality(gray: Image.Image) -> Dict[str, float]:
    """Measure basic contrast, brightness, and uneven-lighting indicators."""
    stat = ImageStat.Stat(gray)
    mean = float(stat.mean[0])
    stddev = float(stat.stddev[0])
    unevenness = 0.0
    if _HAS_CV2:
        arr = np.array(gray)
        bg = cv2.GaussianBlur(arr, (0, 0), sigmaX=max(15.0, min(arr.shape) * 0.06))
        unevenness = float(np.std(bg))
    else:
        small = gray.resize((64, 64), Image.Resampling.BILINEAR)
        small_blur = small.filter(ImageFilter.GaussianBlur(radius=4))
        unevenness = float(ImageStat.Stat(small_blur).stddev[0])
    return {"mean": mean, "stddev": stddev, "unevenness": unevenness}


def _build_preprocessing_candidates(
    gray: Image.Image,
    base_steps: List[str],
) -> List[Tuple[Image.Image, List[str]]]:
    """Build 1 or 2 evaluated preprocessing candidates.

    Clear, high-contrast images keep a light pipeline so we never degrade crisp text.
    Noisy, dim, or unevenly-lit photos also produce an adaptive-threshold candidate.
    """
    quality = _assess_image_quality(gray)
    primary = gray
    primary_steps = list(base_steps)

    # Apply light deskew only when OpenCV detects a meaningful small tilt
    if _HAS_CV2:
        arr = np.array(primary)
        skew = _estimate_skew_angle(arr)
        if abs(skew) >= 0.8:
            arr = _deskew_cv(arr, skew)
            primary = Image.fromarray(arr)
            primary_steps.append(f"deskew_{skew:+.1f}deg")

    is_low_contrast = quality["stddev"] < 42.0 or quality["mean"] < 150.0
    is_uneven = quality["unevenness"] > 28.0

    if is_low_contrast:
        primary = ImageOps.autocontrast(primary, cutoff=0.5)
        primary_steps.append("autocontrast")

    candidates: List[Tuple[Image.Image, List[str]]] = [(primary, primary_steps)]

    # Only construct a heavier denoised + adaptive-threshold candidate if lighting/contrast is tricky
    if (is_low_contrast or is_uneven) and _HAS_CV2:
        try:
            arr = np.array(primary)
            clahe = cv2.createCLAHE(clipLimit=2.0, tileGridSize=(8, 8))
            enhanced = clahe.apply(arr)
            denoised = cv2.bilateralFilter(enhanced, 5, 45, 45)
            adaptive = cv2.adaptiveThreshold(
                denoised,
                255,
                cv2.ADAPTIVE_THRESH_GAUSSIAN_C,
                cv2.THRESH_BINARY,
                31,
                11,
            )
            alt_steps = list(primary_steps) + ["clahe", "bilateral_denoise", "adaptive_threshold"]
            candidates.append((Image.fromarray(adaptive), alt_steps))
        except Exception:
            pass
    elif is_low_contrast and not _HAS_CV2:
        alt = primary.filter(ImageFilter.MedianFilter(size=3))
        alt = ImageOps.autocontrast(alt, cutoff=1.0)
        candidates.append((alt, list(primary_steps) + ["median_denoise", "autocontrast_strong"]))

    return candidates


def _run_tesseract_with_confidence(
    pytesseract: Any,
    image: Image.Image,
    lang: str,
    timeout: int,
    psm: int = 6,
) -> Tuple[List[OCRLineResult], Optional[float]]:
    """Run Tesseract image_to_data and group recognized words into lines with measured confidence."""
    from pytesseract import Output

    data = pytesseract.image_to_data(
        image,
        lang=lang,
        config=f"--oem 3 --psm {psm}",
        output_type=Output.DICT,
        timeout=timeout,
    )

    n = len(data.get("text", []))
    grouped: Dict[Tuple[int, int, int], List[Tuple[str, Optional[float]]]] = {}
    all_confs: List[float] = []

    for i in range(n):
        word = str(data["text"][i] or "").strip()
        if not word:
            continue
        raw_conf = data["conf"][i]
        conf_val: Optional[float] = None
        try:
            parsed = float(raw_conf)
            if 0.0 <= parsed <= 100.0:
                conf_val = parsed / 100.0
                all_confs.append(conf_val)
        except (TypeError, ValueError):
            conf_val = None

        key = (
            int(data.get("block_num", [0] * n)[i]),
            int(data.get("par_num", [0] * n)[i]),
            int(data.get("line_num", [0] * n)[i]),
        )
        grouped.setdefault(key, []).append((word, conf_val))

    lines: List[OCRLineResult] = []
    for key in sorted(grouped.keys()):
        tokens = grouped[key]
        line_text = " ".join(w for w, _ in tokens).strip()
        if not line_text:
            continue
        confs = [c for _, c in tokens if c is not None]
        line_conf = round(sum(confs) / len(confs), 3) if confs else None
        lines.append(OCRLineResult(text=line_text, confidence=line_conf))

    mean_conf = round(sum(all_confs) / len(all_confs), 3) if all_confs else None
    return lines, mean_conf


def _score_ocr_candidate(lines: List[OCRLineResult], mean_conf: Optional[float]) -> float:
    """Rank OCR candidates by real measured confidence and useful alphanumeric content."""
    if not lines:
        return 0.0
    text = " ".join(l.text for l in lines)
    alpha_count = sum(1 for ch in text if ch.isalnum())
    if alpha_count == 0:
        return 0.0
    conf = mean_conf if mean_conf is not None else 0.0
    # Reward genuine confidence multiplied by log-scaled content length
    return conf * (min(alpha_count, 500) ** 0.35)


def extract_receipt_ocr(
    content: bytes,
    language: Optional[str] = None,
    timeout_seconds: Optional[int] = None,
    user_rotation: int = 0,
) -> OCRResult:
    """Run full validated preprocessing + Tesseract OCR pipeline on receipt image bytes."""
    start = time.monotonic()
    lang = (language or os.getenv("OCR_LANGUAGE", DEFAULT_OCR_LANGUAGE)).strip() or "eng"
    timeout = int(timeout_seconds or os.getenv("OCR_TIMEOUT_SECONDS", str(DEFAULT_OCR_TIMEOUT_SECONDS)))
    timeout = max(1, min(60, timeout))

    gray, base_steps = _validate_and_load_image(content, user_rotation=user_rotation)
    img_w, img_h = gray.size

    pytesseract, _ = configure_pytesseract()

    # Check requested traineddata is installed
    try:
        installed_langs = set(pytesseract.get_languages(config=""))
        requested = [p.strip() for p in lang.split("+") if p.strip()]
        missing = [p for p in requested if p not in installed_langs]
        if missing:
            raise OCRConfigurationError(
                f"Requested OCR language data missing: {', '.join(missing)}. "
                f"Installed languages: {', '.join(sorted(installed_langs)) or 'none'}."
            )
    except OCRConfigurationError:
        raise
    except Exception:
        # Don't fail hard if get_languages behaves oddly; let Tesseract execution decide.
        pass

    candidates = _build_preprocessing_candidates(gray, base_steps)
    best_lines: List[OCRLineResult] = []
    best_conf: Optional[float] = None
    best_steps: List[str] = base_steps
    best_score = -1.0
    warnings: List[str] = []

    deadline = start + timeout

    for idx, (cand_img, cand_steps) in enumerate(candidates):
        remaining = int(max(1, deadline - time.monotonic()))
        if idx > 0 and (deadline - time.monotonic()) < 2.5:
            # Skip secondary pass if timeout budget is nearly exhausted
            break
        # Skip secondary adaptive-threshold pass if primary result is already very clean
        if idx > 0 and best_conf is not None and best_conf >= 0.85 and len(best_lines) >= 3:
            break

        try:
            lines, mean_conf = _run_tesseract_with_confidence(
                pytesseract, cand_img, lang=lang, timeout=remaining, psm=6
            )
        except RuntimeError as exc:
            # pytesseract raises RuntimeError("Tesseract process timeout") on timeout
            msg = str(exc).lower()
            if "timeout" in msg:
                raise OCRTimeoutError(f"OCR processing exceeded the {timeout}s timeout limit.") from exc
            raise OCRError("Tesseract OCR failed while reading this image.") from exc
        except FileNotFoundError as exc:
            raise OCRConfigurationError("Tesseract OCR executable could not be executed.") from exc

        score = _score_ocr_candidate(lines, mean_conf)
        if score > best_score:
            best_score = score
            best_lines = lines
            best_conf = mean_conf
            best_steps = cand_steps

    # Fallback sparse-text mode (--psm 11) if --psm 6 found almost nothing and budget allows
    if len(best_lines) < 2 and (deadline - time.monotonic()) >= 3.0:
        try:
            rem = int(max(1, deadline - time.monotonic()))
            sparse_lines, sparse_conf = _run_tesseract_with_confidence(
                pytesseract, gray, lang=lang, timeout=rem, psm=11
            )
            if _score_ocr_candidate(sparse_lines, sparse_conf) > best_score:
                best_lines = sparse_lines
                best_conf = sparse_conf
                best_steps = list(base_steps) + ["psm11_sparse_fallback"]
        except RuntimeError as exc:
            if "timeout" in str(exc).lower():
                raise OCRTimeoutError(f"OCR processing exceeded the {timeout}s timeout limit.") from exc
        except Exception:
            pass

    raw_text = "\n".join(line.text for line in best_lines).strip()
    if not raw_text:
        raise OCREmptyResultError(
            "No readable text was detected in this image. Ensure the receipt is flat, well-lit, and in focus."
        )

    if best_conf is not None and best_conf < 0.65:
        warnings.append("Overall OCR recognition confidence is low. Please review every extracted item carefully.")
    if not _HAS_CV2:
        warnings.append("OpenCV is not installed; using Pillow preprocessing fallback.")

    elapsed_ms = int((time.monotonic() - start) * 1000)
    try:
        version = str(pytesseract.get_tesseract_version())
    except Exception:
        version = None

    logger.info(
        "OCR completed: %d lines, mean_conf=%s, %dx%d, steps=%s, elapsed=%dms",
        len(best_lines),
        best_conf,
        img_w,
        img_h,
        ",".join(best_steps),
        elapsed_ms,
    )

    return OCRResult(
        raw_text=raw_text,
        lines=best_lines,
        mean_confidence=best_conf,
        language=lang,
        tesseract_version=version,
        preprocessing_applied=best_steps,
        image_width=img_w,
        image_height=img_h,
        elapsed_ms=elapsed_ms,
        engine="tesseract",
        warnings=warnings,
    )


def read_receipt_image(content: bytes) -> str:
    """Backwards-compatible helper returning raw recognized text."""
    return extract_receipt_ocr(content).raw_text
