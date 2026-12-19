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

2. **Run `setup()`** once in the Apps Script editor and allow the requested access. It creates the sheet tabs, the admin user, the starting restaurants and the sheet triggers, and generates `TOKEN_PEPPER`. Running it again only adds what's missing.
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

Backend:

```sh
cd backend
clasp push --force                       # upload code
clasp update-deployment <deploymentId>   # publish it at the same web app URL
```

Starting data: `data/seed/places.json` → `node tools/geocode-seed.mjs` (adds coordinates) → `node tools/build-seed.mjs` (writes `backend/SeedData.js` and the fallback `frontend/public/snapshot.json`).

## Editing data in the sheet

Edits by hand are fine: a trigger gives changed rows a new revision so all devices pick them up. Columns are matched by header name. Deleting rows makes every device reload all data; prefer setting `deleted` to `TRUE`.
