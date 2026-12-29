# HAVEN production checks

Run `npm ci`, `npm test` and `npm run build` from web. The build prepares the English OCR worker and writes a versioned service worker. Deploy dist as one unit. Never publish local configuration files.

Serve the built output with `python -m http.server 4567 -d dist`. In a separate terminal with Python Playwright and Chromium available, run `python checks/guest_smoke.py` and repeat with WIDTH set to 1366. CHROME_BIN can point to an existing Chromium executable. Use a clean browser profile. This exercises demo records only.

## Operational boundaries

- The production frontend calls https://haven-backend-2vol.onrender.com. Keep the exact Vercel production origin in the API allowlist. Check the scanner after either host changes.
- Browser OCR loads an English model from the same origin on demand when native Tesseract is unavailable. Only extracted text is submitted in this fallback. Native mode sends photos to FastAPI. Review results before saving. Scanning requires connectivity.
- Only the public shell and static assets are precached. Guest records use browser storage. While signed in, pantry and shopping additions and shopping checkmarks can queue in this tab. Reconnect before closing. Existing conflicts must be reviewed. Other cloud edits require connectivity.
- Open shopping list sharing exports a snapshot. Household refresh reads existing authorized memberships. Owners can separately invite verified HAVEN users from Me. Apply migration 004 before enabling this feature. In-app reminders work without push. For optional Web Push, configure migration 005 and deploy the haven-reminders function. Confirm the project reference and allowed frontend origin first.
- Price estimates exclude missing prices, different units and currencies other than INR. Waste comparisons count events and depend on how consistently actions are logged.
- Before a wider rollout, verify email sign-in, account switching, invitation acceptance, offline replay, and a real notification on two authorized test devices. The local fixture tests database behavior, not the hosted identity provider.
- To roll back, promote the last verified Vercel build and check that the service worker updates after closing existing tabs. A frontend rollback does not remove database objects or stop the scheduled reminder job. Disable that job separately if retiring reminders.

## Automated accessibility checks

From the repository root, install the isolated test dependencies with `npm install --prefix checks --no-save @electric-sql/pglite@0.6.4 axe-core@4`. With the built site served locally as above, run these from web with Python Playwright and Chromium available.

```sh
python checks/accessibility.py
python checks/accessibility.py dark
```

The script checks nine guest screens using axe rules tagged WCAG 2 A, AA and 2.1 AA. Also check keyboard order, focus restoration, reduced motion, zoom, screen reader announcements and other authenticated screens manually.

## Kitchen upgrade acceptance
- Run the full frontend suite (including the mandatory 350/150 minimum and structural catalogue validation), backend suite, production build, and the isolated household fixture. Re-export API catalogue files with `npx vite-node checks/export_catalogue.ts` and verify a clean generated-data diff.
- Run `checks/kitchen_smoke.py` at widths 390 and 1366, the existing guest smoke tests, and light/dark accessibility scans.
- Migration 006 adds per-user/household state revisions and an atomic cooking transaction. Apply to a confirmed isolated Supabase staging project, configure Vercel preview to use that project's public credentials, and verify sign-in, household isolation, two-device conflict resolution, stale cooking rollback, idempotent retry and offline reconnection with synthetic records only.
- Have a culinary/nutrition reviewer accept ingredient mappings, regional methods, timings, substitutions, nutrient limitations and allergen classification. Unknown data remain unknown. Do not imply all recipes were physically tested.
- Do not merge main, promote the Vercel production alias, or apply production migration until all release gates are approved.
