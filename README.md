# HAVEN — Your home, remembered.

A local-first household operating system prototype for tracking kitchen inventory, expiration timelines, meal ideas, and grocery receipts.

## Stage 1 — Foundation, Stabilization & HAVEN Vision

This branch implements **Stage 1 of 10**: stabilizing the React/TypeScript + FastAPI foundation and replacing the placeholder scan screen with **HAVEN Vision**, a genuine local receipt ingestion pipeline.

### Key Capabilities

- **5-Step HAVEN Vision Flow:** Capture → Preview → Processing → Review → Confirmation.
- **Local Receipt OCR:** JPEG, PNG, and WebP photos are processed locally using Pillow, optional OpenCV preprocessing (EXIF orientation, intelligent resizing, contrast/lighting assessment, deskew, denoising & adaptive thresholding when needed), and your installed **Tesseract OCR** binary via `pytesseract`.
- **Plain Text & CSV Support:** `.txt` and `.csv` receipts are parsed directly without OCR.
- **Indian Grocery Receipt Parser:** Prioritizes common Indian formats (DMart, Reliance Smart, More Supermarket, BigBasket, Blinkit, Zepto, Swiggy Instamart, and independent supermarkets), INR/₹/Rs. prices, GST/CGST/SGST/discount/total exclusion, multiplication-based quantities, two-line item blocks, and Indian grocery staples (`atta`, `maida`, `rava`, `dal`, `dahi`, `paneer`, `poha`, `chana`, `rajma`, `methi`, `palak`, `jeera`, `haldi`, etc.).
- **Transparent Categorization & Confidence:** Rule-based classification across 13 categories (`Dairy`, `Vegetables`, `Fruits`, `Grains`, `Pulses`, `Bakery`, `Snacks`, `Beverages`, `Spices`, `Meat & Seafood`, `Frozen Foods`, `Household Essentials`, `Other`). Clearly separates measured Tesseract OCR confidence, parse certainty, category rule source, and expiry provenance (`manufacturer_verified`, `user_entered`, `estimated`, `unknown`).
- **Duplicate Detection:** Checks scanned candidates against existing pantry inventory by normalized name, category, unit compatibility, storage location, purchase date, and expiry date. Users choose to add as a separate batch, combine compatible quantities (with explicit confirmation if expiry dates differ), edit, or skip.
- **Fail-Closed Honesty:** No fabricated demo groceries when OCR fails, times out, or rejects an unsupported file.

### Capability Boundaries & Known Limitations

- **Local-only data storage:** Inventory, shopping lists, and waste history live in browser `localStorage`. Authentication and Supabase cloud sync belong to **Stage 2**.
- **Not universal receipt compatibility:** Handwritten, heavily crumpled, blurred, curved, or multi-column promo flyers may produce partial or noisy OCR results. Review every field before saving.
- **Shelf-life estimates are suggestions:** Estimated dates come from deterministic product/category rules, never verified manufacturer dates. Always inspect package labels and food safety yourself.
- **Barcode scanning & product photo recognition:** Not implemented in Stage 1.
- **Rule-based recipes & insights:** No external LLM API is called. Only explicitly logged actions count toward waste insights.

---

## Architecture Overview

```text
web/                         # React 18 + TypeScript + Tailwind CSS (Vite, port 3000)
  src/screens/ScanScreen.tsx       # Capture, Preview (rotation/replace/cancel), Processing/Error
  src/screens/ScanReviewScreen.tsx # Editable review, transparent confidence, duplicates, confirm
  src/services/api.ts              # Abortable fetch client for FastAPI (no fake fallbacks)
  src/services/store.ts            # Timezone-safe calendar expiry math & duplicate matching
  src/types.ts                     # Shared TypeScript interfaces (13 categories, provenance)

server/                      # Python 3.11 + FastAPI (uvicorn, port 8000)
  main.py                          # CORS-restricted FastAPI routes & .env loading
  receipt_ocr.py                   # Validation, adaptive Pillow/OpenCV preprocessing, Tesseract OCR
  receipt_parser.py                # Modular text/CSV parser with Indian retailer & unit rules
  product_catalog.py               # 13-category deterministic classifier & name normalization
  expiry_engine.py                 # Strict ISO date parsing & provenance-aware expiry engine
  scan_service.py                  # Size/magic-byte checks, bounded concurrency, safe error codes
  tests/test_haven.py              # Unit, security, parser, API, and real Tesseract OCR tests

.github/workflows/quality.yml      # CI: npm ci + tsc + build + Tesseract + compileall + unittest
```

---

## Tesseract OCR Setup

Image OCR requires a local Tesseract installation with English traineddata (`eng`).

- **Windows:** Install Tesseract OCR (typically `C:\Program Files\Tesseract-OCR`). Add it to `PATH` or set `TESSERACT_CMD` in `.env`.
- **Ubuntu / Debian:** `sudo apt-get update && sudo apt-get install -y tesseract-ocr tesseract-ocr-eng`
- **macOS (Homebrew):** `brew install tesseract`

Verify your installation:

```powershell
tesseract --version
tesseract --list-langs
python -c "import pytesseract; print(pytesseract.get_tesseract_version())"
```

Auto-discovery checks `TESSERACT_CMD` first, then `PATH`, then standard OS install directories. No machine-specific paths are hardcoded in production code.

---

## Environment Configuration

Copy `.env.example` to `.env` (never commit `.env`):

| Variable | Default | Purpose |
| --- | --- | --- |
| `VITE_API_URL` | `http://localhost:8000` | Backend origin used by the frontend |
| `HAVEN_ALLOWED_ORIGINS` | `http://localhost:3000,http://127.0.0.1:3000` | Comma-separated allowed CORS origins |
| `TESSERACT_CMD` | *(blank — auto-discover)* | Optional explicit path to `tesseract` executable |
| `OCR_LANGUAGE` | `eng` | Tesseract traineddata language code (e.g. `eng`) |
| `OCR_TIMEOUT_SECONDS` | `15` | Per-receipt OCR timeout (1–60 seconds) |
| `MAX_SCAN_BYTES` | `5242880` | Max upload size in bytes (5 MB) |
| `MAX_IMAGE_PIXELS` | `16000000` | Max decoded image pixels (16 MP) |
| `MAX_IMAGE_DIMENSION` | `8000` | Max single image edge length (px) |
| `MAX_CONCURRENT_OCR` | `2` | Bounded concurrent OCR jobs |
| `LOG_LEVEL` | `INFO` | Backend logging verbosity |

---

## Development Commands

Start the FastAPI backend:

```bash
cd server
python -m pip install -r requirements.txt
python -m uvicorn main:app --host 127.0.0.1 --port 8000 --reload
```

Start the frontend dev server (separate terminal):

```bash
cd web
npm ci
npm run dev
```

Open `http://localhost:3000`. API health & OCR readiness are exposed at `http://localhost:8000/api/health` and `http://localhost:8000/api/scan/status`.

---

## Testing & Verification Commands

Frontend typecheck and production build:

```bash
cd web
npx tsc --noEmit
npm run build
```

Backend compilation, unit tests, security tests, and real Tesseract OCR integration tests:

```bash
cd server
python -m compileall -q .
python -m unittest discover -s tests -v
```

---

## Receipt Privacy & Security

- Uploaded receipt images are processed **entirely in memory** and discarded immediately after OCR completes.
- No receipt images are retained on disk or sent to third-party AI/cloud OCR services.
- Logs record only non-sensitive metadata (line count, mean confidence, dimensions, preprocessing steps, elapsed milliseconds) — never raw receipt images or payment lines.
- Endpoints enforce upload size limits, content magic-byte validation, pixel/dimension bounds, execution timeouts, and bounded OCR concurrency.
- No real personal receipts are included in the repository or test suite.
