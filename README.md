# HAVEN — Your home, remembered

A local-first pantry intelligence prototype: know what's in the kitchen, identify which ingredients need attention, discover meals, and track how much food you actually use.

## Haven Next

The new experience introduces an editorial, responsive home dashboard with a daily briefing, live pantry health, urgency-first expiry queue, recipe discovery, and fast actions. It keeps the existing pantry, shopping, recipe, and insights workflows.

### Important capability boundaries

- **Local demo, not cloud authentication:** guest mode stores inventory, shopping and waste history in your browser's localStorage. Email/password sign-in is intentionally disabled until a real authentication flow exists.
- **Receipt OCR:** JPEG, PNG and WebP photos are processed locally on the backend with Tesseract; text receipts also work. Review every candidate and estimated date. Barcode lookup is not implemented.
- **Expiry predictions are estimates:** review expiration dates and food safety yourself; estimated shelf lives are not a substitute for product labels or safe-storage practices.
- **AI is a product direction:** currently, the recipe engine is deterministic/rule-based. Receipt OCR requires a server-side Tesseract installation; LLM inference is not implemented.
- **Analytics are estimates:** only explicitly recorded actions count toward waste insights.

## Run locally

```bash
cd web
npm ci
npm run dev
```

In a separate terminal:

```bash
cd server
python -m pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000
```

The frontend defaults to `http://localhost:8000`. Set `VITE_API_URL` to your backend origin to override it. The API's allowed browser origins are configured with `HAVEN_ALLOWED_ORIGINS` (comma-separated), defaulting to localhost ports 3000. Start both apps locally before testing upload. Never commit real credentials.

## Quality checks

```bash
cd web && npm run build
cd ../server && python -m unittest discover -s tests -v
```

## What could come next

1. Real Supabase authentication with per-household authorization, account recovery, and syncing.
2. True OCR/barcode integration with confidence labels and human review.
3. Household collaboration and an accessible inventory activity timeline.
4. Notification opt-in, meal planning, and stronger dietary ingredient matching.
5. Browser/component tests and release CI before production deployment.

Haven is a prototype, not a food-safety certification or production-grade identity system.

## Receipt OCR setup
Install Tesseract OCR with English language data (Ubuntu: `sudo apt-get install tesseract-ocr`; Windows: install Tesseract and add it to PATH). Install Python requirements again. Images are limited to 5 MB and 16 million pixels; OCR has a 15-second execution timeout. No external OCR API is used. GitHub Actions now runs the frontend build and backend regression tests on pull requests.
