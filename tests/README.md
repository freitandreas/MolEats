# Tests

Unit tests of the pure frontend logic live in `frontend/src/*.test.ts` (`logic`, `recipes`, and `catalog`, which checks the real nutrition catalog; `npm test` in `frontend/`).
This folder holds the slower end-to-end checks. Nothing here is pushed to Apps Script (clasp only
pushes `backend/`).

## Backend (`tests/backend/`)

Loads every file of `backend/` into a Node VM with in-memory mocks of the Apps Script services
(Sheets, Drive, Cache, Mail, UrlFetchApp …) and calls `doPost` like the app does.

```sh
node tests/backend/run.mjs          # all suites
node tests/backend/pictures.mjs     # one suite
```

| Suite | Covers |
|---|---|
| `core` | seed import, sync, snapshot cache, tombstones, request validation |
| `auth` | join → review → welcome → code/link → session → profile/avatar → admin → sign-out |
| `contrib` | places, ratings, comments, photos, saves, history |
| `menu` | menu import, dish keys, price level, dish targets |
| `pictures` | `place.importPictures` (website scan, Wikipedia, AI links, checks, limits, URL safety), place texts |
| `recipes` | recipe create/update/delete, versions and conflicts, variations and their comment, recipe ratings/comments/photos/saves, own foods, drawn avatars |

## Browser (`tests/browser/`)

Drives the built app in headless Chromium against a mocked API, Photon, Nominatim and Wikipedia.

```sh
cd tests/browser && npm install                                  # once (puppeteer-core)
cd frontend && npm run build && npx vite preview --port 4173 --strictPort   # in another terminal
node tests/browser/restaurant.mjs http://localhost:4173/MolEats/ /tmp/shots
```

`CHROME_PATH` selects the browser (default `/snap/bin/chromium`). Suites: `account`, `contrib`,
`menu`, `restaurant`, `recipes` (recipe list and page, nutrition table, AI import, own food, edit with conflict, my version, avatar maker); each prints `ok`/`FAIL` per check and writes screenshots to the folder given (default `tests/browser/.screenshots/`, gitignored).
