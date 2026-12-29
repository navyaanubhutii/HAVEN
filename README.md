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

- **Supabase configuration required for cloud sync:** When `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY`) are not configured, HAVEN operates cleanly in isolated Guest Mode using browser `localStorage`.
- **Not universal receipt compatibility:** Handwritten, heavily crumpled, blurred, curved, or multi-column promo flyers may produce partial or noisy OCR results. Review every field before saving.
- **Shelf-life estimates are suggestions:** Estimated dates come from deterministic product/category rules, never verified manufacturer dates. Always inspect package labels and food safety yourself.
- **Barcode scanning & product photo recognition:** Not implemented yet.
- **Rule-based recipes & insights:** No external LLM API is called. Only explicitly logged actions count toward waste insights.

---

## Stage 2 — Secure Identity, Database Architecture & Cloud Persistence

Stage 2 adds genuine Supabase authentication, household-scoped PostgreSQL persistence, non-recursive Row-Level Security (RLS), and guest-to-account isolation on top of Stage 1 HAVEN Vision.

### Key Capabilities

- **Supabase Authentication & Session Lifecycle:** Email/password registration, email verification & resend, sign-in, session restoration, automatic token refresh, forgot-password / password recovery (`PASSWORD_RECOVERY` flow), sign-out cleanup, and expired-session notices.
- **Atomic Household Initialization:** On first authenticated session, `initialize_household(...)` (with `pg_advisory_xact_lock`) atomically creates/ensures the user's profile, primary household, `owner` membership, and `user_preferences`.
- **Incremental PostgreSQL Schema & Non-Recursive RLS:** Migrations in `supabase/migrations/` enable RLS on all private tables (`profiles`, `households`, `household_memberships`, `user_preferences`, `inventory_items`, `shopping_lists`, `shopping_list_items`, `waste_history`, `migration_records`) using `SECURITY DEFINER` helpers (`SET search_path = public, auth`).
- **Repository Abstraction & Zero-Retention OCR:**
  - `inventoryRepository.ts` & `shoppingRepository.ts` isolate Guest Mode (`haven_guest_*_v2`) from Authenticated Cloud Mode (Supabase).
  - Receipt confirmation uses atomic, idempotent `commit_inventory_operations(...)` RPC (`client_request_id` deduplication) while keeping receipt photos and raw OCR text transient in memory.
- **Consent-Based Guest Migration:** Signing in with existing user-created guest items opens `GuestMigrationModal` with item & duplicate counts, offering explicit **Import my local data** (`migrate_guest_data(...)` RPC), **Keep local separate**, or **Skip for now**.
- **FastAPI JWT Verification:** `server/auth.py` verifies Supabase JWTs (JWKS `RS256`/`ES256` or `SUPABASE_JWT_SECRET` `HS256`, `exp`, `aud`, `iss`, `sub`) for protected routes (`/api/auth/me`) and rate-limits `/api/scan/extract`.

### Supabase Dashboard & Migration Setup

1. Create a Supabase project and enable **Email** provider under **Authentication → Providers**.
2. Under **Authentication → URL Configuration**, add your local origin (`http://localhost:3000`) to **Site URL** and **Redirect URLs**.
3. Apply the SQL migrations in order via Supabase SQL Editor or `supabase db push`:
   - `supabase/migrations/20261229_001_stage2_identity_households_rls.sql`
   - `supabase/migrations/20261229_002_stage2_transactional_rpcs.sql`
   - `supabase/migrations/20261229_003_stage3_intelligence_and_planning.sql`
4. Copy `.env.example` to `.env` (or `web/.env.local` + `server/.env`) and set `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (or `VITE_SUPABASE_ANON_KEY`), and `SUPABASE_URL`. Never put `SUPABASE_SERVICE_ROLE_KEY` or `OPENAI_API_KEY` in any `VITE_*` variable.

---

## Stage 3 — Household Intelligence & AI Ecosystem

Stage 3 transforms HAVEN into an intelligent household operating system grounded in real pantry, meal-plan, consumption, and waste data.

### Deterministic vs Optional AI Features

| Feature | Engine | External AI Required? |
| --- | --- | --- |
| **Kitchen Intelligence** (`server/recipe_engine.py`, `web/src/services/intelligenceEngine.ts`) | Deterministic ranking (excludes expired stock & declared allergies, scales servings) | **No** |
| **Weekly Meal Planner** (`server/meal_planner.py`, `MealPlannerScreen.tsx`) | Deterministic Monday–Sunday planner, ingredient overlap & pantry-checked shopping diff | **No** |
| **Predictive Grocery Intelligence** (`server/prediction_engine.py`, `InsightsScreen.tsx`) | Statistical consumption rate, run-out estimates, overbuying & waste alerts with data sufficiency labels | **No** |
| **HAVEN Copilot** (`server/copilot_engine.py`, `CopilotScreen.tsx`) | 8 grounded household tools + deterministic intent router with claim-type badges | **Optional** (`OPENAI_API_KEY` in backend `.env`; falls back deterministically when unconfigured) |

### Phase 3 Architecture

```text
React Frontend (web/src/)
  ├── Kitchen Intelligence (RecipesScreen.tsx) + Meal Planner (MealPlannerScreen.tsx)
  ├── Predictive Insights (InsightsScreen.tsx) + Grounded Copilot (CopilotScreen.tsx)
  ├── Deterministic Engine (services/intelligenceEngine.ts)
  └── Guest / Cloud Repositories (mealPlanRepository.ts, copilotRepository.ts)
          │                                       │
          ▼ (Supabase RLS)                        ▼ (Bearer JWT)
Supabase PostgreSQL                        FastAPI Backend (server/)
  ├── meal_plans, meal_plan_items            ├── /api/kitchen/recommend
  ├── consumption_events                     ├── /api/meals/shopping-diff
  └── copilot_conversations, messages        ├── /api/intelligence/predictions
                                             └── /api/copilot/ask (optional OPENAI_API_KEY)
```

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

Frontend typecheck, unit tests (Vitest + RTL), and production build:

```bash
cd web
npx tsc --noEmit
npm test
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
