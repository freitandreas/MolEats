# MolEats

Restaurant and recipe recommendations shared within a group: a map with filters (cuisine, price, diets), ratings, menus and recipes. Anyone with the link can browse; members sign in by email to contribute.

- **Frontend:** `frontend/` – Vite + Preact + TypeScript, a PWA deployed to GitHub Pages
- **Backend:** `backend/` – Google Apps Script web app (clasp), data in a private Google Sheet
- **Concept:** [docs/CONCEPT.md](docs/CONCEPT.md)

## One-time setup

1. **Script Properties** (Apps Script editor → Project Settings → Script properties):

   | Property | Value |
   |---|---|
   | `SHEET_ID` | ID of the data spreadsheet (the part between `/d/` and `/edit` in its URL) |
   | `ADMIN_EMAIL` | the admin's email address |
   | `APP_URL` | `https://<github-user>.github.io/MolEats/` |

2. **Run `setup()`** once in the Apps Script editor and allow the requested access. It creates the sheet tabs, the admin user, the starting restaurants, the photo folder in Drive (`PHOTO_FOLDER_ID`), the sheet triggers and a daily cleanup of expired sign-in tokens, and generates `TOKEN_PEPPER`. Running it again only adds what's missing.
   - When an update needs new permissions (Phase 2: sending email, creating Drive files), run `setup()` again *before* updating the deployment. Until the new access is approved, the web app can't run.
   - Phase 3 needs no new permissions. Running `setup()` again is optional: it marks the starting restaurants as being in Austria (the app assumes that anyway) and adds the new sheet columns (`Places.country`, `Users.saved`), which the backend also adds by itself on first use.
   - Phase 4 (menus, restaurant import, pictures from the web) needs one new permission: *Connect to an external service* (`script.external_request`), used only to fetch pictures from restaurant websites and Wikipedia. Run `setup()` again and allow it **before** updating the deployment. The new columns (`Dishes.key`, `Dishes.image`, `Places.hours`, `Places.wiki`, `Photos.source`, `Photos.hash`) are added by the backend on first use.
   - Phase 5 (recipes, nutrition, own foods, drawn avatars) needs no new permissions and no `setup()` run: the new columns (`Recipes.course`, `Recipes.image`, `CustomFoods.gml`, `CustomFoods.diet`, `Users.avatar`) are added by the backend on first use.
   - Phase 6 (what can I cook, week plan, shopping list, devices and encrypted device sync, feedback, privacy note) needs no new permissions and no `setup()` run: the new tabs (`DeviceInbox`, `Feedback`) and columns (`AuthTokens.deviceName`, `AuthTokens.deviceKey`) are created by the backend on first use. The existing daily cleanup trigger now also clears old sync messages and emails the admin a digest of new feedback.
   - Phase 7 (grocery prices, smarter "what can I cook") needs no new permissions and no `setup()` run: the new tabs (`Stores`, `Products`, `Prices`) are created by the backend on first use, and the prices get their own revision counter (`PREV` in the Script Properties), which the backend also sets by itself.
   - Phase 8 (error log and status page, opening hours, menu price changes, notification centre and emails, …) needs no new permissions, but **run `setup()` once** after pushing: it installs the new hourly trigger `mailNotifications` (notification emails). Until then the status page (profile → Manage members → Status) says setup is needed. The new columns (`Places.openingHours`, `Dishes.prevPrice`, `Dishes.prevAt`) are added by the backend on first use; the error log lives in the Script Properties (`ERRLOG`). The old, empty `Notifications` tab is no longer used and can be deleted.
3. **Web app access:** Deploy → Manage deployments → the web app must run as *Me* with access *Anyone*.
4. **GitHub Pages:** repo Settings → Pages → Source: *GitHub Actions*.

## Development

```sh
cd frontend
npm install
npm run dev        # local dev server (uses the API from frontend/.env)
npm test           # unit tests
npm run build      # type-check + production build
```

The Content Security Policy (with Trusted Types) is added to production builds only, so check anything that loads resources or writes to the page with `npm run build && npx vite preview`.

Tests outside the app (see [tests/README.md](tests/README.md)):

```sh
node tests/backend/run.mjs   # backend actions against a mocked Apps Script runtime
node tests/browser/restaurant.mjs http://localhost:4173/MolEats/   # browser checks (needs npm run build + vite preview)
```

Backend:

```sh
cd backend
clasp push --force                       # upload code
clasp update-deployment <deploymentId>   # publish it at the same web app URL
```

Update the backend deployment *before* pushing a frontend that uses new actions; otherwise the app shows "The server doesn't support this yet".

The admin signs in like everyone else (with the `ADMIN_EMAIL` address). Join requests arrive by email with a review link; the members page in the app (profile → Manage members) lists requests and members too.

Nutrition catalog: edit `data/nutrition/foods.tsv` (USDA FoodData Central id, English and German name, diet letters, synonyms) → `node tools/build-nutrition.mjs` (downloads the USDA SR Legacy data once into `data/nutrition/.cache/`, checks the list and writes `frontend/public/nutrition/foods.json`; `--portions` shows which USDA portion each unit weight came from).

Starting data: `data/seed/places.json` → `node tools/geocode-seed.mjs` (adds coordinates) → `node tools/build-seed.mjs` (writes `backend/SeedData.js` and the fallback `frontend/public/snapshot.json`).

## Editing data in the sheet

Edits by hand are fine: a trigger gives changed rows a new revision so all devices pick them up. Columns are matched by header name. Deleting rows makes every device reload all data; prefer setting `deleted` to `TRUE`.
