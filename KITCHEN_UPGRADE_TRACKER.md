# Kitchen upgrade tracker

Baseline: main at 1812d2531b8996569bf97b54436042e66b8906fd. Clean source checkout; generated OCR assets remain untracked.
Architecture: Vite/React/TypeScript with local guest storage, Supabase household-scoped RLS and existing meal/shopping repositories, FastAPI OCR and intelligence services. Keep current routes, auth, OCR and household policies. No production database writes during development.

Baseline checks: TypeScript passed; 20 frontend tests passed; production build passed. Backend initially lacked Python dependencies; installed declared requirements without reinstalling Tesseract, then all 39 backend tests passed.

Stages tracked honestly below. Catalogue target is 350 Indian + 150 international distinct validated recipes; no padded records or unverified nutrition.

| Stage | Status | Implemented and remaining |
|---|---|---|
| 1 Indian knowledge | Partial | 80 distinct Indian recipes including existing recipes, across multiple regions; 270 still required. More regional review, metadata, images, and human cooking validation required. |
| 2 Around the World | Partial | 36 distinct international recipes; 114 still required. Cuisine filtering; broader regional and substitution review required. |
| 3 Ingredient intelligence | Partial | Canonical names/aliases, quantity allocation across lots, compatible units, raw vs cooked distinction, purchase-brand cleanup. Broader regional alias coverage and OCR corpus needed. |
| 4 Nutrition | Partial | 67 sourced USDA records, deterministic scaling, coverage indicators, provenance, unknown values omitted. IFCT source permission/data, wider nutrient coverage, cooking retention/yields and independent expert validation outstanding. |
| 5 Thali | Implemented core | Regional starting plates, configurable dishes, aggregated amounts, shopping/planning, nutrition. Richer personalization and regional validation outstanding. |
| 6 Aaj Kya Banaye | Implemented core | Quantity-aware pantry match, expiry-aware recommendations, filters and explanations. More ranking preference signals and evaluation needed. |
| 7 Dietary preferences | Partial | Local scoped preferences, allergy exclusions, diet filters, household serving size, nutrition visibility, measures. Individual household profiles, cloud sync and audited allergen coverage outstanding. |
| 8 Second Serve | Implemented core | Recorded chilled storage/time required, conservative eligibility, no unknown/expired reuse. Better leftover lifecycle and additional food safety review needed. |
| 9 Shopping/cost | Implemented core | Missing amounts, compatible units, existing purchase prices and INR-only estimates, merges, shopping list. Merchant price integrations and full package costing outstanding. |
| 10 Weekly planner | Implemented core | Preview and explicitly confirm empty-slot plan, sequential stock reservation; retains existing planner. Richer meal diversity and full synchronization testing outstanding. |
| 11 Hinglish Copilot | Partial | Local pantry-grounded cooking suggestions, recipe links and common Hinglish intents. Expanded server-side catalogue, broader language evaluation and remote AI validation outstanding. |
| 12 Kitchen UI | Partial | Existing HAVEN shell/brand retained; Indian-first tabs, search, cards, recipe detail, save, checklist, cooking mode, timer, voice, responsive and offline shell. Individual dish images, remaining UX refinements and device QA outstanding. |
| 13 Nutrition overview | Partial | Planned and explicitly consumed records separated with coverage; local history. Longitudinal, cloud-synced and richer nutrient views outstanding. |
| 14 Data/offline/performance | Partial | No destructive migration; lazy loaded recipe screen, optimized illustrations and offline caching. New local preferences/history are scoped but not synchronized; cloud cooking uses guarded per-batch updates, not an atomic transaction. |
| 15 QA | Partial | 31 frontend tests, 39 existing backend tests, isolated household DB policy test, TypeScript and production build passed. Full catalogue target intentionally fails; hosted authentication, real household/device QA and expert nutrition/recipe review outstanding. |
| 16 Docs/release | Partial | Methodology, sources, architecture and release notes provided. Review branch only; production deployment remains blocked pending completion and hosted verification. |

Release blockers: full 350/150 catalogue, human recipe/nutrition verification and wider coverage, backend catalogue parity, hosted device/auth and household synchronization verification, and the outstanding scope above. No production deployment or live database changes during this upgrade.
