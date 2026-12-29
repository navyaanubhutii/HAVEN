# Kitchen architecture
Existing HAVEN Vite/React shell, auth, household access, pantry, shopping, OCR, FastAPI and guest mode remain. Client-side deterministic modules are the catalogue source of truth. Export the shared recipe records and canonical aliases/portions for the API with `cd web && npx vite-node checks/export_catalogue.ts`. The checked-in server/kitchen-data shards contain the same records, including 507 recipes, and the backend rejects a missing or incomplete catalogue.

- `catalogue.ts` and `catalogue-regional.ts`: structured authored recipes. Stable IDs, slug, category, cuisine, region, timing, units, servings, dietary metadata and original methods.
- `ingredients.ts`, `availability.ts`: aliases, compatible conversions, quantities, batch allocation; excludes expired and unverified cooked stock.
- `nutrition.ts`, `nutrition-data.json`: measured composition arithmetic, source and coverage, recorded INR estimates. No numeric guesses for unmatched foods.
- `workspace.ts`: regional thalis, combined ingredients, planning reservations, preferences, verified leftover metadata.
- `cloudState.ts`: browser-local cache with separate account/household/kind keys; cloud revisions, compare-and-swap conflict handling, explicit conflict resolution. Guest/timers remain local.
- Migration 006: RLS per current member and user, separate state records, idempotent atomic cooking RPC with stale-batch checks and transactional consumption event insertion. No removal of original tables. Apply in an isolated hosted staging project first.
- Existing meal and shopping repositories extended, preserving routes and access control. Planner changes are reservations until explicit cooking confirmation. Recipe art is shared category imagery, not a per-dish photograph.

Build: `cd web && npm ci && npm test && npm run build`. Catalogue counts and structural checks are mandatory in the normal frontend suite. API: `cd server && python -m unittest discover -s tests -v`. Database fixture: `node checks/households.mjs` with PGlite. Browser: serve dist at port 4567, run guest_smoke.py and kitchen_smoke.py at mobile/desktop; accessibility.py in both themes. See tracker for acceptance and production blockers.
