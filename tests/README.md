# Tests

Unit tests of the pure frontend logic live in `frontend/src/*.test.ts` (`logic`, `recipes`, `catalog`, which checks the real nutrition catalog, `kitchen`: merging the local lists, weeks, what can I cook and the ingredient matching, the shopping list, the ideas prompt, and the device-sync encryption with a tampering check; and `prices`: reading receipt answers, stores and products, price changes, markets compared, the shopping-list estimate; `npm test` in `frontend/`).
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
| `devices` | device list, names and keys, sign out a device, relay through the cache, kept messages in the sheet, daily cleanup, feedback (limits, admin list, status) and the admin's feedback digest |
| `prices` | members only, separate revision and snapshot, receipt submit (known/new store and products, receipt texts, unit prices, retries), limits and validation, deleting own prices, no authors in answers |

## Browser (`tests/browser/`)

Drives the built app in headless Chromium against a mocked API, Photon, Nominatim and Wikipedia.

```sh
cd tests/browser && npm install                                  # once (puppeteer-core)
cd frontend && npm run build && npx vite preview --port 4173 --strictPort   # in another terminal
node tests/browser/restaurant.mjs http://localhost:4173/MolEats/ /tmp/shots
```

`CHROME_PATH` selects the browser (default `/snap/bin/chromium`). Suites: `account`, `contrib`,
`menu`, `restaurant`, `recipes` (recipe list and page, nutrition table, AI import, own food, edit with conflict, my version, avatar maker), `kitchen` (what can I cook, ideas prompt, week plan, shopping list, sync between two signed-in browsers, keeping messages for an offline device and its consent question, devices, privacy banner and page, feedback and its admin list), `prices` (members only, price changes, markets compared, receipt import and review, receipt page, product chart, shelf prices, shopping-list hints, deleting); each prints `ok`/`FAIL` per check and writes screenshots to the folder given (default `tests/browser/.screenshots/`, gitignored).
All suites except `kitchen` mark the privacy banner as already seen, so it doesn't cover buttons.
