[![HAVEN — Your home, remembered. A receipt scanner reads a grocery list as a cat peeks out of a shopping bag.](assets/haven.svg)](https://haven-chi-lac.vercel.app/)

<p align="center">
  <a href="https://haven-chi-lac.vercel.app/"><strong>Open HAVEN</strong></a>　·　
  <a href="#a-two-minute-tour">Try it as a guest</a>　·　
  <a href="#run-locally">Run locally</a>　·　
  <a href="web/RELEASE.md">Release checks</a>
</p>

<p align="center">
  <a href="https://github.com/navyaanubhutii/HAVEN/actions/workflows/quality.yml"><img src="https://github.com/navyaanubhutii/HAVEN/actions/workflows/quality.yml/badge.svg?branch=main" alt="HAVEN quality checks"/></a>
</p>

# HAVEN

**Do we already have milk? What should we use first? What do we still need for dinner?**

HAVEN connects those questions. Review a receipt once, then use the same groceries to plan meals, check upcoming dates and build a shopping list. You can start in a browser without creating an account.

## A two-minute tour

1. [Open HAVEN](https://haven-chi-lac.vercel.app/), skip the introduction and choose **Continue as Demo Guest**.
2. Open **Pantry**. Filter by fridge and sort by earliest expiry. Undated batches are counted separately.
3. Open **Scan** and upload a photo or a text file. For a quick test, save the following three lines as `receipt.txt`.

   ```text
   Organic Spinach    40.00
   Whole Milk         60.00
   TOTAL             100.00
   ```

4. Review both items, check the prices and resolve any duplicate suggestions. Only confirmed items enter your pantry.
5. Open **Meal planner → Week at a glance**. Pick a slot, set servings and preview missing ingredients before adding them to your list.
6. Ask **Copilot** “What is on my shopping list?” or “Which items have no expiry date?”

## How the pieces fit together

| Area | What you can do |
| --- | --- |
| **Vision** | Review JPEG, PNG, WebP, text and CSV receipts. Edit names, units, quantities, storage, prices and dates. |
| **Pantry** | Keep purchases in separate batches, distinguish estimated dates and record use or disposal. |
| **Kitchen** | Match ingredients to recipes and organize 28 weekly meal slots across breakfast, lunch, dinner and snacks. |
| **Shopping** | Spot duplicate purchases, share open items and estimate a trip subtotal from recent matching INR prices. The estimate excludes unpriced items and mismatched units. |
| **Copilot** | Ask about household records. A supported browser with a ready language model can generate a read-only follow-up on device. |
| **Insights** | Compare use and discard events across 7, 30 or 90 days. Category bars measure logged events, not weight or carbon savings. |
| **Households** | Invite an existing verified user under **Me**. They can accept or decline in the app. Invitations expire after seven days. No email is sent. |

## Where your data goes

```mermaid
flowchart TD
    UI["React and TypeScript"] -->|Guest| Local["Browser storage"]
    UI -->|Signed in| Auth["Supabase Auth"]
    Auth --> DB["PostgreSQL with household access policies"]
    UI -->|Receipt photo| OCR{"Server OCR available?"}
    OCR -->|Yes| Native["Tesseract on FastAPI"]
    OCR -->|No| Browser["Tesseract.js in the browser"]
    Browser -->|Extracted text| Parser["FastAPI receipt parser"]
    Native --> Parser
    Parser --> Review["Editable review"]
    Review -->|Confirm| UI
```

- **Guest mode** keeps records in your browser. Clearing site data can remove them. Importing guest data into a household requires confirmation.
- **Offline use** starts after an online visit has cached the public app shell. While signed in, manual pantry additions, shopping additions and checkmarks can wait in the current tab. Reconnect before closing it. If a shared item changed, review the conflict before retrying. Other cloud operations and receipt parsing require a connection.
- **Receipt processing** uses the HAVEN backend. Browser OCR sends extracted text. Native OCR sends the photo. HAVEN does not intentionally archive receipt photos. Redact payment and personal details before uploading.
- **AI** is optional. Household lookups and recommendations work without a paid provider. The browser follow-up uses up to six recent messages. Configuring the optional server-side OpenAI integration sends relevant questions and household context to that provider.
- **Reminders** appear in the app. Signed-in users can opt into a generic morning notification on supported devices. The scheduled check uses household time and dates within three days. Product names stay off the lock screen.

> Shelf-life estimates are editable suggestions. Follow package labels and safe storage guidance. Check ingredients and allergy information independently.

## Run locally

Use Node.js 22 and Python 3.11 to match CI. Start the two processes in separate terminals from the repository root.

**Frontend**

```sh
cd web
npm ci
npm run dev
```

**Backend**

```sh
cd server
python -m venv .venv
# Windows PowerShell: .venv\Scripts\Activate.ps1
# macOS or Linux: source .venv/bin/activate
python -m pip install -r requirements.txt
python -m uvicorn main:app --reload --port 8000
```

Open [localhost:3000](http://localhost:3000). Check [API health](http://localhost:8000/api/health) and [scanner status](http://localhost:8000/api/scan/status). The frontend prepares the English browser OCR files before development and production builds. To use an existing native Tesseract installation, put its executable on PATH or configure `TESSERACT_CMD`.

### Optional cloud configuration

Start with [the environment template](.env.example). Keep actual values out of Git.

| File | Settings |
| --- | --- |
| `web/.env.local` | `VITE_API_URL`, `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` |
| `server/.env` | `SUPABASE_URL`, `HAVEN_ALLOWED_ORIGINS`, optional OCR settings and optional `OPENAI_API_KEY` |
| Supabase dashboard | Enable email authentication and allow your local and production callback URLs. |

Everything prefixed with `VITE_` is visible to visitors. Keep private keys on the server.

1. For a fresh Supabase project, apply [schema.sql](supabase/schema.sql), then [migrations 001–004](supabase/migrations) in order. Check existing objects before applying migrations to an established project.
2. For optional push, review [migration 005](supabase/migrations/20261229_005_haven_reminders.sql) and replace `YOUR_PROJECT_REF` with your project reference before execution. It uses pg_cron and pg_net. Set your frontend origin in the [reminder function](supabase/functions/haven-reminders/index.ts).
3. Deploy `haven-reminders` with its own request authentication. Account requests validate the bearer token with Supabase Auth. Scheduled calls consume a short-lived, single-use database ticket. The job skips dispatch when no devices are registered.
4. See the [release guide](web/RELEASE.md) for hosting, rollback and device checks.

## Test the project

```sh
cd web
npx tsc --noEmit
npm test
npm run build
cd ../server
python -m compileall -q .
python -m unittest discover -s tests -v
```

The native OCR integration tests require Tesseract with English language data. [GitHub Actions](.github/workflows/quality.yml) runs the build and regression suites.

For an isolated PostgreSQL test of household creation, membership and invitation acceptance, run these commands from the repository root. The test uses synthetic identities and an in-memory database.

```sh
npm install --prefix checks --no-save @electric-sql/pglite@0.6.4
node checks/households.mjs
```

The [browser smoke test](web/checks/guest_smoke.py) covers the guest workflow and offline reload. Hosted sign-in, real push delivery and browser model availability need separate device checks.

---

Built by [Navya Anubhuti](https://github.com/navyaanubhutii) · CSE undergraduate at BMSCE · [LinkedIn](https://www.linkedin.com/in/navya-anubhuti-554476199/)

## Kitchen intelligence (review branch)

An Indian-first kitchen catalogue, pantry quantity matching, Make My Thali, Aaj Kya Banaye, Second Serve, nutrition source coverage, and cooking mode are under development. See [upgrade tracker](KITCHEN_UPGRADE_TRACKER.md), [architecture](KITCHEN_ARCHITECTURE.md), [nutrition methodology](NUTRITION_METHODOLOGY.md), [data sources](RECIPE_DATA_SOURCES.md) and [changelog](CHANGELOG.md). The catalogue now has 507 structurally validated recipes (357 Indian / 150 international), with a shared backend export and 142 attributed USDA reference records. Production deployment remains gated on hosted staging tests and independent recipe/nutrition review.
