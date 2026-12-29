# Kitchen architecture
The existing Vite/React shell, auth flow, household isolation, pantry, shopping, OCR and FastAPI server remain in place. The Kitchen route uses a lazy-loaded screen; its client-side catalogue and deterministic utility modules provide the same guest and hosted frontend recipe behavior without a new service or paid dependency.

- `web/src/kitchen/catalogue.ts`: authored recipe records.
- `ingredients.ts`, `availability.ts`: canonical identities, compatible conversions, exact quantities and batch allocation; excludes expired/uncertain cooked lots.
- `nutrition.ts`, `nutrition-data.json`: sourced nutrient arithmetic, provenance and coverage, recorded cost estimates.
- `workspace.ts`: thali aggregation, planning reservations, local scoped preferences and leftover metadata.
- `web/src/services/intelligenceEngine.ts`: shared client-side recommendation and Copilot interfaces, preserving existing recipe types/routes.
- Existing inventory, shopping and meal repositories are reused. Explicit confirmation guards writes; guarded per-batch cloud mutations detect stale stock but are not an atomic transaction. Local settings/history remain browser-local for now.
- The existing FastAPI recipe API retains its legacy catalogue: API parity is unfinished. No database migrations or production data writes were made.

Build with `cd web && npm ci && npm run test && npm run build`. The strict catalogue release gate is `KITCHEN_REQUIRE_FULL_CATALOGUE=1 npm run test`; it currently fails as expected until target counts are met. Browser smoke scripts target a locally served production build on port 4567. See the tracker for remaining acceptance criteria.
