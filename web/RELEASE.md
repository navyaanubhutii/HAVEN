# HAVEN production checks

Run `npm ci`, `npm test` and `npm run build` from web. The build prepares the English OCR worker and writes a versioned service worker. Deploy dist as one unit. Never publish local configuration files.

Serve the built output with `python -m http.server 4567 -d dist`. In a separate terminal with Python Playwright and Chromium available, run `python checks/guest_smoke.py` and repeat with WIDTH set to 1366. CHROME_BIN can point to an existing Chromium executable. Use a clean browser profile. This exercises demo records only.

## Operational boundaries

- The production frontend calls https://haven-backend-2vol.onrender.com. Keep the exact Vercel production origin in the API allowlist. Check the scanner after either host changes.
- Browser OCR loads an English model from the same origin on demand when native Tesseract is unavailable. Only extracted text is submitted in this fallback. Native mode sends photos to FastAPI. Review results before saving. Scanning requires connectivity.
- Only the public shell and static assets are precached. Guest records use browser storage. Authenticated edits require connectivity. No automatic replay of failed cloud writes is implemented.
- Open shopping list sharing exports a snapshot. Household refresh reads existing authorized memberships. Owners can separately invite verified HAVEN users from Me. Apply migration 004 before enabling this feature. Reminders appear in the app.
- Price estimates exclude missing prices, different units and currencies other than INR. Waste comparisons count events and depend on how consistently actions are logged.
- Before enabling shared offline edits, validate the existing three migrations, membership policies, sign-in, account switching and cloud writes in a dedicated test project.
- To roll back, promote the last verified Vercel build and check that the service worker updates after closing existing tabs. No database changes are required for these frontend releases.
