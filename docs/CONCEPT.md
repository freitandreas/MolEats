# MolEats – Concept

Status: draft for review · 2026-12-20

## 1. What it is

A web app for a closed group (about 20 people) to share restaurant and recipe recommendations. It is only advertised within the group, but anyone with the link can browse. Signing in is only needed to contribute. It can be installed on phones from the browser.

## 2. Who can do what

| | Visitor | Member | Admin |
|---|---|---|---|
| Browse map, restaurants, menus, recipes, ratings, comments | ✓ | ✓ | ✓ |
| Rate, comment, reply, upload photos, save for later | sign-in prompt | ✓ | ✓ |
| Add restaurants, import menus, add recipes and variations | sign-in prompt | ✓ | ✓ |
| Edit restaurant info and dish info (history kept) | – | ✓ | ✓ |
| Edit or delete recipes, comments, ratings, photos | – | own only | all |
| Approve new members, block users, read feedback | – | – | ✓ |
| What can I cook, week plan, shopping list (on the device) | ✓ | ✓ | ✓ |
| Sync them between own devices, send feedback | – | ✓ | ✓ |

Visitors see every contribution button. Tapping one opens sign-in. Anything already started (e.g. comment text) is kept on the device and restored after sign-in.

### Joining

1. The visitor taps a contribution button and enters an email address.
2. Unknown address: the app asks for a display name and a short note ("who are you?"). The admin gets an email with name, address, note and a **Review request** link.
3. The link opens a page in the app with **Approve** and **Reject** buttons; the one-time token in the link authorizes the decision. It is a page rather than a direct approve link, so email security scanners that open links cannot approve anyone.
4. On approval the new member gets a welcome email with a sign-in link and code (valid 24 hours). Rejected requests get no email.
5. The review link is valid for 7 days. The admin can also decide on the members page in the app at any time.
6. Pending requests are private: they never appear in the public data, and creating one doesn't make devices sync.

### Signing in

- Known members get a sign-in email right away. It holds a link and a 6-digit code. Both are valid for 15 minutes and work once. A wrong code can be entered 5 times at most.
- The code exists because on iOS an app installed on the home screen has its own storage. Tapping the link opens Safari and would sign in there, not in the installed app.
- The session lasts 90 days and is extended each time the app is used. Members can sign out on one device or everywhere. Blocking a user ends all their sessions.
- Changes compared to the Notfallplan code:
  - Tokens and codes are stored as hashes, so nobody with access to the sheet can sign in as someone else.
  - Session checks are cached instead of reading the whole token tab on every request.
  - Sign-in emails and join requests are rate-limited, which protects the email budget.

## 3. Architecture

```
Phone / browser — PWA on GitHub Pages
 ├─ device cache (IndexedDB): data, viewed items, pending writes, session
 ├─ static files from GitHub's CDN: app code, nutrition catalog
 ├─ Photon (OpenStreetMap): restaurant search, address of a dropped pin · OSM map tiles
 ├─ Nominatim (OpenStreetMap): tags of the chosen place (cuisine, website, phone, payment)
 ├─ Wikipedia API: dish/ingredient pictures and descriptions
 └─ fetch POST (JSON as text/plain) ──► Apps Script web app (runs as admin, "anyone")
                                         ├─ Google Sheet: all data
                                         ├─ Drive folder: photos
                                         ├─ MailApp: emails (~100/day)
                                         ├─ Script Properties: settings, error log
                                         └─ time triggers: notification emails (hourly), cleanup and digests (daily)
```

### Stack

- **Frontend:** Vite + Preact + TypeScript, built and deployed to GitHub Pages by a GitHub Action on every push to `main`.
  - Preact is a ~4 KB React-style UI library, so the first load on phones stays small.
  - The build step gives files hashed names, so the offline cache updates reliably after a deploy.
  - TypeScript and unit tests (Vitest) cover the error-prone logic: import parsing, recipe diffs, nutrition, scores.
- **Map:** Leaflet with marker clustering and OpenStreetMap tiles.
- **Restaurant search:** Photon (OpenStreetMap). It is free, needs no API key, is built for search-as-you-type, and its data may be stored.
- **Backend:** Apps Script web app in `backend/`, deployed with clasp. It runs as the admin account and anyone may call it. The frontend calls it with a plain `fetch` POST, not the iframe bridge from Notfallplan.
- **Data:** one private Google Sheet owned by the admin, one tab per table. Photos go into a Drive folder of the admin account. Emails are sent with MailApp from the admin account.
- **Config:** Script Properties `SHEET_ID`, `ADMIN_EMAIL`, `APP_URL`, `PHOTO_FOLDER_ID`. They are kept out of the code because the repo is public (needed for free GitHub Pages).

### Repo layout

```
backend/              Apps Script (clasp)
frontend/             Vite + Preact app
tests/                backend checks (mocked Apps Script) and browser checks (headless Chromium)
tools/                one-off scripts: nutrition catalog, geocoding seed data
data/seed/            initial restaurants
docs/                 this concept
.github/workflows/    build and deploy to GitHub Pages
```

### Speed

Each Apps Script call takes about 1–3 s. The rule: nobody waits for one.

| Situation | What the user waits for |
|---|---|
| Opening the app again | nothing: it shows the data on the device, fresh data follows 1–2 s later in the background |
| First visit | the snapshot from GitHub's CDN (~0.3 s), then changes from Apps Script in the background |
| Opening a restaurant or recipe | nothing: all public data is already on the device |
| Saving anything | nothing: shown at once, confirmed by the server a few seconds later |
| Signing in | one Apps Script call (unavoidable) |

- **All public data lives on the device:**
  - With tens to hundreds of entries, all public data (restaurants, menus, recipes, ratings, comments) is smaller than one photo. So the app keeps all of it, not just viewed items. Every page opens instantly and works offline.
  - Photos are cached once viewed.
  - If the data ever grows past a few MB, heavy parts (menus, comments) can switch to loading per item. The sync format allows that.
- **Revision numbers instead of timestamps:**
  - Every change gets the next global revision number. The device sends its last revision and gets only newer rows.
  - If nothing changed, the server answers from its cache without reading the sheet.
  - Deleted rows come along as deletions. If rows were removed by hand in the sheet, the server tells devices to reload everything.
- **The request starts first:** the sync request goes out while the app is still starting from local data.
- **Snapshot for first visits:** the deploy workflow saves a copy of the public data to GitHub Pages. A new visitor loads it from GitHub's CDN and then asks Apps Script only for what changed since.
- **Backend:**
  - When its cache is empty, the server reads all tabs in one Sheets API call. It keeps the public data in CacheService and updates that copy on every write instead of rebuilding it.
  - Manual edits in the sheet are caught by a trigger that raises the revision.
  - Averages and diet statistics are calculated on the device. The server only stores the raw rows.
- **Writes:**
  - Ratings, comments, edits and saves show immediately. If the server refuses or can't be reached, the change is undone with a message; an unsent comment stays in the comment box (drafts are kept on the device).
  - The response contains the saved rows and the new revision. If no one else wrote in between, the device moves to that revision without another sync.
  - Until the server confirms, comments are marked "Sending…". Unconfirmed rows are dropped when the app restarts; the next sync brings what was really saved.
  - Every new row's id is derived from an id made on the device, so a retry never creates duplicates. Writes that change nothing don't raise the revision.
  - On the server, a write reads the cached public data under the lock instead of the sheet, so it costs one append or update call.
  - **Offline queue:** a rating, comment, photo, save, restaurant edit or feedback made without a connection (or when the request times out) is kept on the device and sent when the connection is back, in order (a comment before its photos), also after the app was closed. Its rows stay on screen marked as waiting; a pill in the top bar counts them. Only actions the server deduplicates are queued (they carry a client id or set a value), so sending one twice changes nothing. Adding a restaurant or a recipe and receipts need a connection. A change the server refuses later is undone on screen and listed as "couldn't send" with the reason and its text, so nothing is lost silently.
- **Loading:**
  - The map library loads only when the map is shown.
  - Only the active language is loaded: each dictionary is its own chunk, and switching loads the other one first.
  - Recipes, the kitchen, prices, contributions, account pages, device sync, dish pages and the app tour are separate chunks, loaded when first opened.
  - The service worker keeps the app itself on the device.
  - Photos are resized on the phone before upload (max 1600 px) and served by Drive's image server in the size needed. They load only when scrolled into view.

### Security

- **Secrets:** nothing secret is in the repo. `SHEET_ID`, `ADMIN_EMAIL`, `APP_URL` and a random `TOKEN_PEPPER` (created by `setup()`) live in Script Properties.
- **Sheet:**
  - The sheet stays private, and the script runs as the admin.
  - Only public columns leave the server. Email addresses never do.
- **Formula injection:** all writes go through the Sheets API as raw values. A comment like `=IMPORTXML(...)` is stored as text and never runs as a formula in the admin's sheet, where it could leak data.
- **Sign-in tokens:**
  - Every token (sign-in link, welcome link, review link, session) has the form `<id>.<secret>.<MAC>`. The secret is random (about 240 bits). The sheet stores only an HMAC of it with the secret pepper. The MAC lets the server reject forged tokens without reading the sheet, so random-token spam can't use up the Sheets quota.
  - The sign-in link carries its token after `#`, so it never reaches a server log. The app removes it from the address bar and the history as soon as the page opens, keeps it only in memory, and replaces the history entry after signing in.
  - Sign-in tokens work once and expire after 15 minutes.
  - Codes allow 5 wrong guesses per email; after that only the link in the email works. Sign-in emails are limited to 3 per address and 20 overall per hour, join requests to 10 per day.
  - Sessions are checked from a 10-minute cache. Signing out, signing out everywhere and blocking remove the cache entries at once.
- **Server checks:**
  - Every write checks the session, the member's status and ownership on the server. The server never trusts an author or user id sent by the device.
  - Input is validated strictly: types, lengths, allowed values, size limits. Links must start with `https://` or `http://`.
  - Contribution limits per member: 30 new restaurants and 40 photos per day, 40 comments per hour, 4 photos per comment, 1000 saved items.
- **Browser protection:** the session token has to be stored in the browser, so preventing malicious scripts in the page (XSS) is the main defence.
  - User and LLM content is always shown as text, never as HTML.
  - A Content Security Policy allows scripts and styles only from the app itself, network connections only to the services listed above (Apps Script, Photon, Nominatim, the English and German Wikipedia), and pictures only from the map tiles, Google's photo server and `upload.wikimedia.org`. Pictures from restaurant websites are never loaded from there: the backend stores a copy. No plugins (`object-src 'none'`), no form posts, no `<base>` changes.
  - **Trusted Types:** the policy requires them, so no HTML or script string can reach the page by accident. The app never writes HTML; only the map library does, for its own controls and the attribution, and that passes a narrow check (a few tags, no event handlers or styles, links only to https) or is refused. Script URLs (the service worker) only from this site.
  - All libraries are bundled; there are no third-party scripts.
  - API calls send no cookies (`credentials: 'omit'`). The token is in the request body, so cross-site request forgery doesn't apply.
- **OpenStreetMap services:** the device talks to Photon and Nominatim directly. They receive only the typed search text and a map position, never anything about the member.
- **Photos:** re-encoded on the device, which removes EXIF data such as GPS location. The server accepts only JPEG (checks the file structure and reads the real dimensions) up to 1.5 MB and 4096 px.
- **Fetching from the web** (pictures, `place.importPictures`): members only, 20 runs per member per hour. Only public http(s) host names on standard ports (no IP addresses, no `localhost`/`.local`/`.internal` names, no user info in the link); redirects are followed one by one and each hop is checked again, at most 5. Pages are read as text up to 800,000 characters and never stored; downloads are kept only if their first bytes are a real JPEG, PNG or WebP of 12 KB to 4 MB. The requests carry no cookies, tokens or member data.
- **Email abuse:**
  - Join requests only email the admin. Sign-in emails go only to approved members.
  - Both are rate-limited, so the app can't be used to spam people.
  - The admin review link works once and needs a button press.
- **Logs and dependencies:** logs contain no email addresses or tokens. Dependencies are pinned by the lockfile.
- **Error log:** server errors and errors the app reports (`log.client`: message, file and line, screen, app build; at most 3 per page load, 20 from all devices together per 10 minutes) go into a short log in the Script Properties (40 entries, the same error counted instead of repeated). No user ids or names; email addresses and long tokens or ids in messages are masked. Only the admin sees it.
- **Known limits:**
  - GitHub Pages can't send security headers. The CSP is set in the page instead, and the app refuses to run inside a frame.
  - Anyone can call the public API. Caching and rate limits keep that cheap, but a deliberate attacker could use up Apps Script quotas. That's acceptable for a small group app.
  - The sign-in form says whether an address has an account, because it has to offer the join request. This reveals membership of an address to someone who already knows it; acceptable for this app.
- **Week plan, shopping list, pantry:** stored only on the device and never in the shared sheet. Device sync encrypts them on the device (section 7, Sync between devices). The server can't read them and keeps them for 6 hours in its cache, or, only if the member allows it, up to 14 days in the private DeviceInbox tab.
- **Device sync limits:** a device sets only its own key and lists or signs out only its member's devices. A message is at most 90,000 characters (45,000 when kept in the sheet), with at most 10 per request, and goes only to the member's own live sessions.
- **Feedback:** members only, 20 per day, 3 to 2000 characters, shown as text. It is private: only the admin sees it in the app.
- **No tracking:** no cookies, analytics or ads. The app only stores what it needs on the device. A one-time banner says so and links to the privacy note (`#/privacy`).
- **No HTML from the script:** the script never serves HtmlService pages. Any such page would let every visitor call every public script function through `google.script.run` with the admin's rights. Internal functions end with `_`, and the only public ones are `doGet`, `doPost`, `setup`, the two sheet triggers, the daily `cleanupAuthTokens` and the hourly `mailNotifications`.
- **Transport:** plain `fetch` to the web app (text/plain body, no cookies) works in Chromium and Firefox, tested in Phase 1. The iframe bridge from Notfallplan is not needed.

## 4. Shared building blocks

Restaurants, dishes and recipes use the same parts.

| Part | Restaurant | Dish (from a menu) | Recipe |
|---|---|---|---|
| Ratings: overall 5★ plus optional details | Food, Value, Service, Ambience, friendliness per diet | overall only, right on the dish page | Taste, Ease |
| Comments and replies | ✓ | ✓ | ✓ |
| Photos | ✓ | ✓, shared via the dish concept | ✓, shared via the dish concept |
| Save for later | ✓ | later | ✓ |
| Diet info | scores from menu and guests | flags per dish | flags from ingredients |
| Ingredients (tap for picture) | via its dishes | ✓ | ✓ |
| Prices | price level from menu | price per dish | – |
| Last updated | ✓ | ✓ (menu date) | ✓ (version date) |
| History | edits to restaurant info | menu versions | recipe versions and variations |
| LLM import | menu | via the menu | recipe |
| Nutrition table | – | – | ✓ |

### Ratings

- Each member has one rating per item and can change it.
- Every rating has an **overall** score (1–5★, required). Detailed criteria are optional and sit in an expandable section.
- Restaurant ratings can also rate friendliness for each diet (vegan, vegetarian, gluten-free, lactose-free, halal), each optional.
- Lists and the map show the average overall score and how many rated. The detailed averages show on the item's page.
- Dishes with an average of 4★ or more appear as **Recommended** at the top of a restaurant's menu.

### Comments

- Any restaurant, dish or recipe can get comments and replies. Replies to a reply join the same thread, so there are two levels.
- Comments can include up to 4 photos, added by the author.
- Authors can edit and delete their own comments; the admin can delete any. Deleted comments are hidden, not erased; their photos go too. Replies to a deleted comment stay under a "Comment deleted" line.
- The app also adds two kinds of comments itself: "variation" (what a recipe variation changed) and "menu updated".

### Photos

- Members can upload from the camera or gallery to restaurants, dishes, recipes, comments and their profile.
- Dish photos are shared across restaurants and recipes through the dish concept (section 6).
- **Pictures from the web:** restaurants and dishes get pictures automatically, with no extra step, when a restaurant is added, updated with AI or gets a menu (section 6). Places with a website or a Wikipedia article also have a **Find pictures on the website and Wikipedia** button.
  - **Where they come from:**
    1. picture links the member's AI assistant found on the restaurant's own pages, for the restaurant or for one dish;
    2. the picture of the restaurant's English Wikipedia article (freely licensed);
    3. a scan of the restaurant's website and up to two of its gallery or menu pages: the link preview picture (`og:image`), structured data, `<img>`/`srcset`/`<picture>`, background images, and picture links inside scripts (sites built in the browser, like Wix, keep them there). Thumbnail links are upgraded to the full size where the pattern is known (Wix, WordPress).
  - **Checks** (backend, `place.importPictures`, members only, 20 per member per hour): only public http(s) addresses on standard ports, no IP addresses or local names; every redirect is checked like the first, at most 5. At most 30 downloads per run, in parallel. A picture is kept only if it is a real JPEG, PNG or WebP (by its first bytes), 12 KB to 4 MB, at least 250 × 450 px and not a strip (ratio up to 3.2), has no icon/logo/sprite name, and isn't already on the place or its dishes (content hash).
  - **What is kept:** up to 8 restaurant pictures (the assistant's and Wikipedia's first, then the largest from the website) and one per dish. They are stored in Drive like member photos, credited with the page they came from (`Photos.source`, "Source: <site>" in the viewer). Only pictures are stored, never page text.
  - **Which picture leads:** the newest member photo; without one, the first picture from the web.
  - Why not Google or OpenStreetMap pictures: Google's terms forbid storing Places photos and need a paid key; OpenStreetMap had pictures for none of the starting restaurants.
- **Storage:** files go into a Drive folder the script created. The script only has the `drive.file` permission, so it can reach nothing else in the admin's Drive. Each file is readable by anyone with its id; the folder itself is not shared. The app shows pictures through `lh3.googleusercontent.com/d/<id>=s<size>`, which scales them on Google's side.
- Profile pictures are cropped square and scaled to 512 px on the device. Replacing or removing one moves the old file to the Drive trash.

### Save for later

- A bookmark on restaurants (later dishes and recipes). The filter **Only my saved places** shows them; saved places have a bookmark mark in the list.
- The list is private: it is kept in the member's own Users row (`saved`), never in the public data, and comes with `me` on sync. Saving doesn't raise the revision.

### Last updated

- Every fact shows its date and source. Examples:
  - "Price level €€ · from menu, Mar 2026"
  - "Vegan ★★★★☆ · menu Mar 2026 · 3 guests"
  - "Address updated 12 Jan 2026 by Anna"
- Information older than 12 months gets a "may be outdated" hint and an **Update menu** button.
- Edits to restaurant info are logged in the History tab.

## 5. Restaurants

### Map and list

- The map clusters nearby markers. Marker colour shows the overall rating, or the stars of the selected diet while a diet filter is active.
- A switch toggles between map and list. **Near me** sorts by distance.
- **Filters:**
  - cuisine and price level
  - diets, each with a minimum number of stars: vegan, vegetarian, gluten-free, lactose-free, halal
  - minimum overall rating, city, and district (Vienna only)
  - tags: cash only, book ahead, no reservations, takeaway, open late, dinner only
  - saved by me, has a menu, **open now** (only restaurants with known hours; the count says how many have them)
- The cards show whether a restaurant is open now ("Open until 22:00", "Closed · opens 17:30"). The state follows the clock while the app is in view.
- **Search** covers restaurant names, cuisines and dishes ("khinkali" finds Crazy Khinkali).

### Restaurant page

- **Header:** the leading picture, name, cuisine, price level, diet scores, overall rating and criteria, tags, opening hours, website, Wikipedia article, and the address with an **Open in Google Maps** link.
- **Opening hours:** whether it is open now and until when (or when it opens), and the week with today highlighted. Times are the restaurant's local time; outside its time zone the page says so. Notes that are not times ("kitchen until 21:30", "closed in August") are shown below.
- **Then:** recommended dishes, the menu (sections, prices, diet flags, menu date, a picture per dish), photos, comments, ratings and history.
- **Buttons:** Rate, Comment, Add photo, Save, Import/update menu, Update with AI, Edit info. Visitors see them too; tapping one asks them to sign in.
- The list cards show the leading picture as a thumbnail.
- **Footer:** "Added <date> by <member>" (or "From the starting list"), "Info updated <date>", and the edit history: who changed which field from what to what.
- **Deleting** a restaurant: the admin, or the member who added it while nobody else has rated, commented or added photos.

### Adding a restaurant

1. Search by name, anywhere in the world. Results come from Photon, favour the member's position or the last map area, and include only food places (restaurants, cafés, fast food, bars, pubs, bakeries, ice cream…).
2. Picking a result fills in name, address, country and coordinates; Nominatim adds cuisine, website, phone and tags like cash only, takeaway and reservations.
3. The member checks the form, adds price level, tags and a note, and can move the pin.
4. If nothing is found, the member enters the details by hand and taps the map. The address at the pin is filled in (or offered, if fields are already filled).
5. If the same OSM entry, or a place with the same name within 150 m, is already saved, the app says "Already in MolEats" and links to it. The server checks the same rule.
6. **With an AI assistant:** a button on the search step, or the AI panel in the form, gives a copyable request for the whole restaurant (section 6). The answer fills the empty fields only (name, address, cuisine, website, phone, tags, price level, description, opening hours, Wikipedia article, diet estimate); they stay highlighted until the member edits them. Without a pin yet, the app places it from the name and city, or else from the address.
7. **After saving:** pictures are fetched in the background (section 4, Photos). If the answer contained dishes, the menu review opens next with them.
8. Work in progress (form, AI answer) stays on the device until the place is saved or discarded.

### Opening hours

- Stored in `Places.openingHours` in a small subset of the OpenStreetMap `opening_hours` syntax, the same form everywhere: `Tu-Su 11:30-14:30,17:30-22:00; Mo off`, or `24/7`. At most 7 rules and 6 time spans per day; times after midnight are written as the closing time ("18:00-02:00"). The server accepts only this form.
- **Where it comes from:** the OpenStreetMap tag when a restaurant is added from the search, the assistant's answer (restaurant import, menu import, "Update with AI"), or the editor. The editor reads what members type in either language ("Mo–Fr 11–22 Uhr, Sa 12–23, So Ruhetag", "daily 11am–10pm", "rund um die Uhr") and shows how it understood it; it accepts only what it understood completely.
- `Places.hours` keeps notes in both languages that are not times. When the notes only repeat the hours, they are dropped.
- **Time zone:** for countries with one time zone it comes from the country; otherwise the device's zone is assumed.

### Places outside Vienna

- Members (including exchange students) can add restaurants in any city and country.
- Each place stores its country (ISO code) and city in the local spelling, as OpenStreetMap has it ("Wien", "Lisboa"). Places without a country are from the starting list and count as Austria.
- The **city** filter lists every city with places and how many; choosing one zooms the map to it. Vienna's districts appear only while Vienna is in view.
- Price symbols follow the local currency (€€, ££, ¥¥). The euro ranges below are shown only for euro countries.
- Search also finds places by city and country name in both languages.
- The map remembers where it was left and can zoom out to the whole world.

### Price level

- With a menu, it is calculated from the median main-course price: € under 10 · €€ 10–20 · €€€ 20–30 · €€€€ over 30. It shows the menu date.
- Without a menu, it is a manual estimate (as in the starting data).

### Diet information (per diet: vegan, vegetarian, gluten-free, lactose-free, halal)

Each diet gets three things:

- **Menu statistics** from the imported menu, per course, for example:
  > Vegan · Mains 3 of 12 · Starters & sides 5 of 8 · Desserts 1 of 4 · +2 on request
- **Menu rating (5★)** calculated from those numbers:
  - Weighted share: mains count double, starters/sides and desserts once, drinks not at all. "On request" counts half.
  - 0% → 1★ · under 10% → 2★ · 10–25% → 3★ · 25–50% → 4★ · 50% or more → 5★. The thresholds can be adjusted.
- **Member rating (5★):** the average of members' friendliness ratings for that diet.

How they are used:

- **Display:** the page shows the statistics and both ratings with their dates.
- **Filters and map:** they use the average of the menu and member ratings when both exist, otherwise whichever exists.
- **Starting data:** Little/none → 1★, A few → 2★, Some → 3★, Lots → 4★. These are labelled "estimate" and used only until a menu or member rating exists.
- **Disclaimer:** diet flags read by an AI from a menu are hints, not allergy information.

## 6. Restaurant and menu import (LLM)

MolEats calls no AI itself. Members use an assistant they already have (ChatGPT, Claude, Gemini…): the app writes the request, the member pastes the answer back. This costs nothing, needs no API key, and nothing about the member goes into the request.

There are two kinds of request:

- **Whole restaurant** (`moleats.restaurant.v1`): the facts, picture links and the current menu, looked up online. Used when adding a restaurant (section 5) and by **Update with AI** on a restaurant page (`#/place/<id>/import`).
- **Menu only** (`moleats.menu.v1`): **Import menu** / **Update menu** on a restaurant page (`#/place/<id>/menu`), from photos of the menu or looked up online.

### Whole restaurant

- **The request** contains the restaurant's name, address and website, and asks for:
  - facts only from the restaurant's own site, map entries, booking and delivery platforms, Wikipedia or reliable city guides; nothing guessed, gaps left out;
  - address, country (ISO code), city, website, phone, up to 3 cuisines from the app's list (anything more specific as detail text), tags from the app's list, price level and currency, a neutral two- or three-sentence description and the opening hours in German and English, the English Wikipedia title if the restaurant has an article, and a rough 1–5 estimate per diet;
  - up to 12 picture links, copied from the restaurant's own pages or Wikipedia/Commons (never constructed; no logos, maps or people), with the page they were found on and, for a photo of one dish, the dish;
  - the menu, with the same rules as the menu-only request below. A restaurant found without a menu is fine; a restaurant not found, or no web access, is answered with a status.
- **Update with AI** shows a review of the facts: each line shows the new value and the old one; empty fields are ticked, changed ones are not (the name never is), new tags are added to the existing ones, and a price level calculated from a menu is kept. Then the dishes, if any, as in the menu review below.
- **Saving:** the ticked facts (`place.update`), then the menu (`menu.import`) if there are dishes, then the pictures in the background (`place.importPictures` with the assistant's links, the Wikipedia article and a website scan; section 4, Photos). A notice says how many pictures were added.
- The description and hours are stored in both languages if the member left the assistant's text unchanged, otherwise in the language they edited it in.

### Menu only

1. On a restaurant page, a member taps **Import menu** (or **Update menu**) and picks **From photos of the menu** or **Look it up online**.
2. The member copies the request. It is in English (assistants follow it most reliably) and contains only the restaurant's name, address and website.
   - **Photos:** the member attaches photos of the menu in the assistant.
   - **Online:** the assistant is asked to find the current menu itself (own website, then delivery and booking platforms) and to cite its sources with dates. If it cannot browse or finds nothing, it must answer with a status instead of inventing a menu.
3. The member pastes the answer and taps **Read answer** (section 8). The review screen lists the dishes by menu section with a Wikipedia picture where found. Name, price and course can be edited, diet marks changed with a tap, and dishes removed. Gaps are highlighted (no price, price range, course guessed); a filter shows only those dishes.
   - **Long menus:** if the answer was cut off or marked partial, the complete dishes are kept and the app offers a follow-up request ("continue after the dish …"). Its answer is added without duplicates. Answers for further photos can be added the same way.
   - **Work in progress** stays on the device until saved or discarded, because phones often reload the page while the member is in the assistant app.
4. Saving (`menu.import`) stores a new menu version:
   - The new dishes become the restaurant's menu; the previous dishes are hidden (kept in the sheet, no longer synced).
   - **Dish identity:** each dish gets a key made from its original name (`mapo-tofu`, `mapo-tofu-2` for a second one). Ratings, comments and photos address `<placeId>.<key>`, so they carry over to the next version as long as the dish keeps its name.
   - **Price level:** in euro countries, from the median main-course price (needs 3 priced mains, otherwise all food): € under 10 · €€ 10–20 · €€€ 20–30 · €€€€ over 30. Elsewhere, the assistant's estimate for the city. The price shows "from menu" and the menu date.
   - Diet statistics and scores are recalculated from the new dishes; the history shows "Menu: imported with n dishes".
   - Limits: 300 dishes per menu, 20 imports per member per day.

**Per dish, the assistant provides:**

- original name, German and English name, and a description if the menu has one
- price as a number, the menu section, and the course: starter, main, side, dessert or drink
- diet flags for vegan, vegetarian, gluten-free, lactose-free and halal: yes, no, on request or unknown
  - The request asks it to be cautious: "unknown" unless clear, with hidden ingredients in mind (fish sauce, oyster sauce, butter, lard, egg in pasta, honey, wheat in soy sauce…). Halal only when the restaurant states it.
- up to 8 main ingredients with German and English names and their English Wikipedia titles
- the dish concept: the English Wikipedia title of the kind of dish, e.g. "Mapo tofu"
- optionally a link to a photo of exactly this dish seen on the restaurant's own pages

**On the restaurant page** the menu shows its sections (collapsed for long menus), dishes with a small picture, price, diet marks (VG vegan, V vegetarian, GF gluten-free, LF lactose-free, H halal; dashed = on request) and member ratings, a diet selector, **Recommended by members** (4★ or more), the menu date, how it was made ("read from photos by AI" / "researched online by AI", with sources) and who imported it, and a note that AI-read diet flags are hints, not allergy information.

**Price changes:** when a menu is updated, the server compares each dish with the previous menu (same dish key, same currency) and stores the old price and the month it was from (`Dishes.prevPrice`, `prevAt`). An unchanged price keeps the earlier change. The review screen already shows the changes ("12 dishes dearer (on average +8 %)") and warns about jumps of 50 % or more, which are often reading errors. The menu shows the same summary, each changed dish has a badge ("+10 %") and its old price ("was €12.90 (Mar 2026)"), and so does the dish page.

**Dish search:** the search box also finds dishes (original and translated names, dish concept); the restaurant card then names the matching dishes.

### Dish page and pictures

- Tapping a dish opens its page over the restaurant (`#/place/<id>/dish/<key>`, a link that can be shared): picture, names, price, description, diet flags, the member's own rating (tap a star), photos, main ingredients, a short Wikipedia introduction (German when the German article exists), "Also served at …" (same dish concept elsewhere) and comments.
- **Picture order:**
  1. a member's photo of this dish
  2. a picture of this dish from the restaurant's website (section 4, Photos)
  3. a member's photo of the same dish concept at another restaurant
  4. the Wikipedia picture (its address is stored on the dish, `Dishes.image`, so the menu shows it without asking Wikipedia)
  5. a placeholder
- **Why Wikipedia titles, and why picture links from the assistant are only a hint:**
  - Assistants often invent image URLs that don't exist, and arbitrary web images are copyrighted. So the app never shows a link from the assistant: the backend downloads it, keeps it only if it is a real picture from the restaurant's own pages, stores a copy and credits the page.
  - A Wikipedia title can be checked during review: the app looks all titles up at once, stores redirects under the article's real title and leaves out titles without an article (or with only a disambiguation page).
  - It also gives a freely licensed picture and descriptions in both languages.
- Wikipedia is asked directly from the browser (no detour through the backend; anonymous, no cookies, no referrer; cached for a day). Only links to Wikipedia and pictures from `upload.wikimedia.org` are used. The text is credited "Wikipedia, CC BY-SA" with a link to the article.
- The dish concept and ingredient titles are stored on the dish itself; a separate Glossary tab turned out to be unnecessary for menus.

## 7. Recipes

### Content

- title, short description, course (breakfast, starter, main, side, dessert, snack, drink, basic), servings (the page scales the amounts), prep and cook time
- up to 3 cuisines, tags (one pot, meal prep, budget, spicy, baking, for guests, comfort food, kid-friendly), dish concept (English Wikipedia title: gives a picture until members add photos), photos, source URL
- ingredient groups ("for the sauce") with amount, unit, name and note. Each ingredient links to a food of the nutrition catalog (or a member's own food) and, if known, its Wikipedia article (thumbnail and link on the recipe page).
- steps
- diet flags per diet: ✓ yes, (✓) with a suitable product (vegan cheese, gluten-free pasta, halal meat), ✗ no, ? unsure. They follow the ingredients' foods; the author can set any flag, and the editor then shows what the ingredients say.
- The recipe list (the **Recipes** tab: bottom switch on phones, top bar on desktop, where recipes use the full width instead of the map) has search, diet, "quick" (≤ 30 min), saved and course filters.

### Cooking mode

- **Cook** on a recipe page opens one step at a time in large type (`#/recipe/<id>/cook`, with the chosen servings). The screen stays on where the browser allows it.
- It starts with **Get everything ready**: all ingredients for the chosen servings.
- A duration in a step ("10 min", "1 Std. 20 Min.", "5–7 minutes") starts a timer with one tap. It rings and vibrates at the end, also while another step is shown. Running timers stay listed (pause, remove, jump to their step).
- Each step lists the ingredients it mentions, with the amounts for the chosen servings.
- Swipe, arrow keys or buttons move between steps. Step and timers survive a reload.

### Versions and variations

- Only the author (and the admin) can edit a recipe. Each save creates a new version with an optional change note, and the history is visible: every version can be opened (`#/recipe/<id>/v/<n>`) and lists what changed against the one before. If the author saved on another device meanwhile, the app says so and can save this one as the newest.
- The editor keeps an unsaved draft on the device (members switch to an assistant app and back).
- Other members tap **My version**. The editor opens with the recipe filled in. When saved, it becomes its own recipe, marked "Based on <recipe> by <author>".
- The original gets an automatic comment listing the changes and the note from the person who made the variation, for example:

  > Anna made a variation: **Spicy Mapo Tofu** – "less oil, more heat"
  > + 1 tsp chili flakes · − 2 tbsp sugar · tofu 400 g → 600 g · step 4 changed · serves 2 → 4

- The comparison is against the version that was copied, so later edits to the original don't change it.
- The original shows **Variations (n)** with their ratings, and each variation links back to the recipe it was based on. Variations of variations work the same way.

### Recipe import (LLM)

1. The member enters the recipe's web address (optional) and copies the prompt (in English, like the menu prompts; the answer carries both languages).
2. They give it to their assistant; without a web address they attach photos of a cookbook page or paste the text, or send the prompt in the chat where the assistant wrote the recipe for them (it then converts the last recipe of that conversation, with the changes agreed there).
3. They paste the answer. The app checks it and fills in the editor for review, with a box listing what to check (the matched foods; units it didn't know, which go into the ingredient's note; missing servings or steps). Nothing is saved before they confirm.

The prompt asks the LLM for:

- the recipe in German and English
- per ingredient: amount and unit from a fixed list (always – where the recipe gives none, e.g. just "tofu" or "noodles", the assistant estimates it and marks it `estimated`; only seasonings "to taste" may have none), a gram weight for the whole recipe (always, also for "to taste": it feeds the nutrition table) and a generic English database name (for nutrition matching), plus the Wikipedia title
- The check box after the import lists the estimated amounts and any ingredient still without a weight; the editor offers a gram field (≈ g) wherever amount and unit don't tell the weight
- steps reworded rather than copied from the source: ingredient lists can be reused freely, instruction text is copyrighted

The source URL is stored with the recipe.

### What can I cook?

- The **Cook** tab (next to Recipes, Plan, Shopping and Prices) lists the ingredients of all recipes as chips, grouped by aisle (vegetables, grains, legumes, spices …, from the catalog's USDA food group). The member taps what they have, or searches the catalog or types any food (a typed name that is a known food gets that food). This is the pantry, which stays selected for next time.
- Salt, pepper, oil and water (also iodised salt, frying oil) count as available unless the member turns that off.
- The results are the recipes that can be made with the selection, then those missing 1, 2 or 3 ingredients (the member sets the limit). Each card names what's missing, with a button to put it on the shopping list. When nothing is within the limit, the three closest recipes are shown instead.
- **Matching** an ingredient to the pantry, in this order:
  - the same food of the nutrition catalog, or the same name in either language: **have**
  - a basic: **have** (unless turned off)
  - the same words in another form ("Zwiebeln" for "Onion", whose food is called "Zwiebel"): **have**
  - the general thing for a specific one or the other way round ("Nudeln" for "Soba-Nudeln", "Erbsen" for "Tiefkühlerbsen", also as the end of a German compound): **instead**, shown on the card ("Soba noodles for wok noodles")
  - another variety of the same thing, for catalog foods of the same aisle among vegetables, fruit, grains, legumes and bread ("soba" for "wok noodles", red for brown lentils): **instead**
  - never across aisles (bell pepper is not black pepper), and products ("seasoning mix", "Würzmischung", "onion powder", "stock") only match exactly
- Ingredients marked optional ("optional", "nach Belieben", "if you like") don't count as missing; the card lists them.
- **Ideas with an AI assistant:** the member chooses servings, maximum time, diets, the number of ideas, and "only what I have" or "a few extra items allowed", then copies a prompt (in the app's language) with the selected ingredients. If they then want to keep a recipe, the recipe import prompt (Recipe import) converts the assistant's recipe in the same chat.

### Week plan and shopping list

- **Week plan:** weeks from Monday to Sunday with breakfast, lunch, dinner and snack. An entry is a recipe with servings, or free text. Recipes are planned from the recipe page ("Plan") or the plan itself.
- **Nutrition per week:** under the plan, what one person gets from the planned recipes: energy per day as bars against the reference intake, the daily average of the main nutrients, and the vitamins and minerals far below or above the reference. Only planned recipes count (free-text entries don't), which the note says.
- **Shopping list:**
  - Items come from a recipe page (scaled to the chosen servings), from the week plan (today to the end of the shown week, recipes combined: 200 g + 300 g → 500 g, ≥ 1000 g → kg), from the Cook results, or are typed ("500 g flour").
  - Before adding, a sheet shows what will be added. Pantry items and items already on the list are unticked, and pantry items are listed last.
  - Items are ticked off while shopping and removed together. The list can be copied as text.
- The Recipes, Cook, Plan and Shopping tabs share one bar. Shopping shows how many items are open.

### On the device only

- The pantry, week plan and shopping list are stored in the browser only (`localStorage`), never in the shared sheet. Visitors can use them too.
- Each entry carries the time of its last change. A deletion is kept as a marker for 60 days, so it reaches the other devices. When two devices changed the same entry, the newer change wins.
- Limits: 1500 pantry items, 2000 plan entries, 1500 shopping items and 1000 receipts (see Grocery prices).

### Sync between devices

A member signed in on several devices (phone, laptop) can sync these lists. It is on by default and can be turned off per device in the profile.

- **Keys:** each device makes an ECDH P-256 key pair when it first syncs. The private key can't be exported and stays in the browser's IndexedDB. The public key is stored with the device's session.
- **Encryption:** a key for each pair of devices (ECDH, then HKDF-SHA-256 over both session ids), AES-256-GCM with a random IV, and "from → to" as additional data, so a message can't be redirected. The content is gzipped first.
- **Sending:** a device sends its whole state to each other device that doesn't have it yet (compared by a hash), shortly after a change and when the app comes back into view. It checks every minute while another device exists and the app is visible, otherwise every 10 minutes. The receiving device merges, and answers if it has something the sender lacks.
- **Relay:**
  - Messages wait in the script's cache for 6 hours, newest only per sender.
  - Both devices only need to be online within those 6 hours.
  - For longer gaps the member can let the server keep them in the private DeviceInbox tab for up to 14 days, until the other device picks them up.
  - This is asked the first time a message goes to a device that isn't online: yes or no. Closing the question asks again on the next app start. The answer can be changed in the profile.
  - Kept messages are still encrypted. They are deleted when picked up, after 14 days, or when that device signs out.
- **Devices:** the profile lists the member's devices (one per session) with name, sign-in date, last activity and "online" (seen in the last 5 minutes). A device can be renamed and signed out. The name is guessed from the browser ("Chrome · Linux", "App · Android"). Turning sync off removes this device's key, so the others stop sending to it.

### Grocery prices

What a product costs depends on the market, the branch, the brand, the pack size and the day. Members collect prices from their receipts; the app finds what got more expensive and where things are cheaper.

- **Adding prices:**
  - **Receipt:** the member copies a prompt, sends it with a photo of the receipt to any AI assistant, and pastes the answer (format `moleats.receipt.v1`, section 8). The photo never reaches MolEats.
  - **From the shelf:** the same editor without the assistant, for a few prices seen in a shop.
  - **Review:** the app recognises the store (same chain, address or branch, city) and each product (the receipt text seen at that chain before, else brand + pack + name), and shows each line as *known* or *new*, with the change since the last price at the same chain ("↑ +6.7 %, was €1.49 on 15 Nov"). Lines can be left out, edited, or linked to another known product. Deposits, bags, discounts and payments are left out of the prices; the items plus those must add up to the total.
  - A new product gets German and English names, brand, pack size (g, ml or pieces, or sold by weight), aisle and the catalog food (from the assistant's plain English name). The receipt text is remembered for the chain, so the product is recognised next time.
- **What is shared:** stores, products and prices are shared with the group (members only, not in the public data) without names. The receipt itself – which store, when, the total – stays on the member's devices like the shopping list (and syncs between them encrypted). The price rows of a receipt are `q<receipt id>-<n>`, so only that device knows they are the member's, and can delete them.
- **Comparing:** prices are compared as **regular prices**: an offer is stored with its regular price and is not a price change. Unit prices (per kg, l, piece; per pack if the size is unknown) make packs comparable.
  - **Price changes:** the latest change per product and chain in the last 90 days, dearer or cheaper.
  - **Markets compared:** for each product – or, across brands, each catalog food – with regular prices at two or more chains in the last 4 months, each chain's cheapest unit price against the average; per chain the geometric mean, as "5 % cheaper". Optionally for one city.
  - **Receipt page:** per line the change since the last time and, if the same product is cheaper at another chain, where.
  - **Product page:** latest price per chain (cheapest first), the price history as a stepped line per chain, all prices as a table, other products of the same food.
  - **Shopping list:** what the open items cost at the chains with the most of them (whole packs; by weight via the catalog's piece weights), compared by the items every listed chain has, in the city of the last receipt; per item the cheapest chain.
- **Price trends:** how the prices of the same things changed, month by month, for all shops, per chain and per shop. Each regular price seen in a month is compared with the last known one of the same product at the same chain (or shop), at most a year older; a month's change is the geometric mean of those ratios (a chained index). Offers and products seen only once don't count. Shown as lines from each one's first month (0 % = as then) with a table view, on the Prices page (chains compared), on a chain's page (`#/prices/chain/<key>`: its trend, its shops and products with their latest change) and on a shop's page (`#/prices/store/<id>`: the shop against its chain).
- **Limits:** 100 items per receipt, 40 receipts and 600 prices per member per day, prices at most 400 days old.

### Nutrition table

- **Data:**
  - A catalog of about 860 common ingredients (vegetables, fruit, herbs and spices, legumes, nuts, grains, dairy, meat, fish, sauces, sweeteners, stocks, drinks), each with 33 nutrients per 100 g, German and English names with synonyms, diet letters and typical portion weights ("1 medium onion = 110 g", "1 clove garlic = 3 g", g/ml for liquids).
  - The curated list `data/nutrition/foods.tsv` (USDA id, names, diet letters, synonyms) plus USDA FoodData Central SR Legacy (public domain) → `node tools/build-nutrition.mjs` → `frontend/public/nutrition/foods.json` (about 87 KB gzipped). The USDA download is cached in `data/nutrition/.cache/` (not in git).
  - It loads when a recipe is opened and the service worker keeps it for offline use.
  - Members can add their own foods with values from a package label (e.g. a specific fortified soy milk): energy is required; fat, saturates, carbohydrates, sugars, fibre, protein, salt, B12, iron, calcium and vitamin D are optional, plus a piece weight, density and diet flags (CustomFoods tab).
- **Matching:**
  - Each ingredient in the editor shows its food. Imported ingredients are matched by the assistant's database name, typed ones by their name in either language (with synonyms; "red onion" finds Onion, "onion powder" its own food).
  - Tapping it opens a search over the catalog and the members' foods, with "no nutrition data" and "add own food".
- **Units:** g, kg, ml, l, tsp, tbsp, cup, pinch, and piece/clove/slice/can/bunch/stalk/leaf/sprig/cup via the portion weights. Where neither tells the weight (a handful, a pack), the editor asks for grams.
- **Display:** per portion and per 100 g, with % of the EU daily reference intake where one exists.
  - **Main values:** energy (kcal/kJ), fat, saturated fat, carbohydrates, sugars, fibre, protein, salt, vitamin B12, iron
  - **Expandable section:**
    - other vitamins: A, D, E, K, C, B1, B2, B3, B6, folate, …
    - minerals: calcium, magnesium, zinc, potassium, phosphorus, selenium, …
    - fatty acids: omega-3 (ALA, EPA, DHA), omega-6, mono- and polyunsaturated
    - cholesterol
- **Coverage note:** shown when ingredients couldn't be matched or have no amount ("salt to taste"). Values where some foods lack data are shown as "≥".
- Diet letters of a food: V vegan, E vegetarian, G gluten-free, L lactose-free, H halal; lower-case g/h mean "with a suitable product" (soy sauce → tamari, chicken → halal chicken).

## 8. LLM import: format and error feedback

- **Answer format:** one JSON code block with a format id (`moleats.restaurant.v1`, `moleats.menu.v1`, `moleats.recipe.v1` or `moleats.receipt.v1`). Keys are always English. Text fields contain both German and English. A restaurant answer is also accepted where a menu is asked for (its facts are then ignored), and a menu answer where a restaurant is asked for.
- **Prompts:** in English (the answer carries both languages), with a copy button. They contain the format, a full example dish and the rules.
- **Tolerant reading:** the app finds the JSON even inside chat text or code fences. It fixes common slips (trailing commas, typographic quotes, "14,50 €" → 14.50) and reports what it fixed.
- **Feedback** is in plain language and says where the problem is:

| Problem | Example message | Import |
|---|---|---|
| No data block | "The answer contains no MolEats data. Did you copy the whole answer?" | blocked |
| Answer cut off or partial | "The answer stopped after 23 dishes (last: 'Mapo Tofu'). Copy the follow-up request…" | allowed: complete dishes kept, rest can be added |
| Wrong type | "This is a recipe, not a menu. Switch to recipe import?" | offers switch |
| LLM couldn't browse / found no menu | "Your assistant cannot look things up online. Use photos of the menu instead…" | blocked, offers switching to photos |
| Restaurant not found | "Your assistant could not find this restaurant. Check the name and city…" | blocked |
| Restaurant found, no menu | "No menu found." | allowed in restaurant import (facts and pictures only) |
| Picture links | at most 40 http(s) links are kept; SVG, GIF and ICO links are dropped. The backend checks the rest (section 4, Photos) | allowed |
| Missing or odd fields | "Dish 12 'Mapo Tofu': price missing" | allowed, highlighted in review |
| Fixed automatically | "3 prices converted from '14,50 €'" | allowed, shown as info |

- **Share to the assistant:** next to every copy button, phones that can share offer **Share**: it copies the request and opens the share sheet, so it goes straight to the assistant app. Where photos belong to the request (menu photos, receipts, a cookbook page), the member can add up to 10 photos to the same share.
- **Copy correction prompt:** when no data could be read, a ready-made message asks the assistant to send the menu again in the right format.
- The assistant's restaurant name is compared with the place; a different name gets a warning ("Is that really this restaurant?").

## 9. Notifications and email budget

The admin's Gmail account can email about 100 recipients per day. Sign-in emails count toward that.

- **What counts:**
  - **For you:** a comment, rating or variation on your restaurant, recipe or a dish of your restaurant, and a reply in a thread you wrote in (after your comment).
  - **In the group:** a new restaurant, recipe or menu by someone else. A variation of your own recipe is told once, as "for you". Rows without an author (the starting list) are not news.
  - Never your own doings, deleted or unsent rows.
- **Nothing is stored per notification:** each device works the notes out from the data it already syncs (comments, ratings, recipes, restaurants, menus), and the email job applies the same rules on the server. Commenting or rating costs no extra writes.
- **In the app:** members get a bell in the top bar with the unread count. The page (`#/notifications`) lists the last 30 days, newest first, with who, what, where and when, and filters for all, for you and in the group. Each note links to its restaurant, dish or recipe (a variation to the new recipe). New ones stay highlighted during the visit.
- **Seen:** opening the page stores "seen up to" the newest note in the member's private `notify` column, so all their devices agree. Without a connection the device keeps it and sends it later.
- **Email:** an hourly trigger (`mailNotifications`), at most one email per member per run, with both groups in one email:

| Group | Settings (default first) | When |
|---|---|---|
| sign-in link and code, join request to admin, welcome after approval | – | immediately |
| for you | within the hour / once a day / off | hourly run, or 18:00 |
| in the group | once a day / once a week / off | 18:00, or Sunday 18:00 |

- **No duplicates:** an email lists only what is newer than both what the member has seen in the app and what earlier emails sent (a watermark per group in `notify`), at most 7 days back and 15 lines ("and 4 more"). Its button opens the notification page; a link goes to the settings in the profile. Times are Vienna time.
- **Reserve:** notification emails are only sent while more than 30 emails of the daily quota are left. Otherwise they wait for the next run; nothing is lost.
- **Start:** the first run after an update only notes the time, so members don't get a burst of old news.
- **Worst case for 20 members:** 20 daily digests + about 20 personal emails ≈ 40 emails a day, leaving about 60 for sign-ins.
- **Limits:** at most 3 sign-in emails per address per hour, and about 10 join requests per day overall.
- **Feedback and errors:** the daily cleanup emails the admin one digest of new feedback and one of new errors (each at most once a day, only while at least 10 emails of the quota are left).

## 10. Accounts and profile

- The email address is the account id. It cannot be changed and is never shown to other members.
- **Profile settings:** display name (unique), profile picture (uploaded and cropped square, or drawn with the avatar maker: 12 food characters – tomato, avocado, dumpling, onigiri, egg, broccoli, pizza, cupcake, ice cream, strawberry, mushroom, tofu – with faces, colours, accessories and backgrounds, stored as five numbers and drawn as SVG; initials if neither), language, notification settings, my contributions, sign out here or everywhere.
- **Public profile:** name, picture, contributions.
- **Devices:** the profile lists the member's signed-in devices, with device sync settings (section 7, Sync between devices).
- **Feedback:** "Send feedback" in the menu, and "Feedback on this page" on the Cook, Plan and Shopping pages and in the device settings. Members choose the area (places, menus, recipes, nutrition, cook, plan, shopping, devices, account, the app in general, or an idea for something new), the kind (bug, idea, praise, question), the text and an optional rating (not for new ideas).
- **Privacy:** a one-time banner (no tracking cookies; the app stores only what it needs on the device) links to the privacy note (`#/privacy`, also in the menu). The note covers what stays on the device, what is in the sheet, the lists and their sync, and the services the app talks to. A button there deletes everything MolEats stored on this device (signs out, clears its storage and reloads), and a feedback button writes to the admin.
- **Admin screen:** pending requests, members (block/unblock), feedback (new or all, mark as done or reopen), and editing or deleting any content. The sheet remains available for manual fixes.
- **Status (admin):** a health check (sheet tabs and columns, installed triggers and their last run, the email quota left, revisions, server version) with a hint when `setup()` should run again, and the error log (section 3, Security) with a button to clear it.
- **App tour:** a short walk through the app (map, search, filters, a restaurant, adding one, recipes, cook, plan, shopping, prices, notifications for members, the profile and the menu). Each step opens its page and highlights the control, or shows a card in the middle where that control isn't on screen. It is offered once after the privacy note (start or "no thanks") and can be started again from the menu.

## 11. Languages

- The UI is in German and English. It starts in the phone's language and can be switched.
- Imported menus and recipes arrive in both languages from the LLM. The prompts always ask for both, whatever language the app is in.
- Only the dictionary of the active language is loaded.
- Content typed by hand stays in the language it was written in. Recipes store that language. Comments are shown as written.

## 12. Installing on a phone

- The app is a PWA (manifest, icons, service worker) and can be added to the home screen. On iOS that is the Share menu in Safari; Android offers an install prompt. The app shows a hint explaining how.
- It opens instantly and works offline for everything cached.
- After a deploy it shows "New version available".

## 13. Data model

- One sheet tab per table.
- Every row has `id`, `rev`, `createdAt`, `createdBy`, `updatedAt`, `updatedBy` and `deleted`. Deleting only sets `deleted`. `rev` is the global revision number of the row's last change, used for sync.
- Columns are found by their header name, so they can be reordered in the sheet.
- Text that members may write in either language is stored as `{"de": …, "en": …}`. Only one of them may be filled.
- Nested data is stored as JSON in a cell. Times are ISO 8601.
- `createdBy` holds a user id from the Users tab. To set the author of the starting data by hand, copy the id from there.

| Tab | Main columns |
|---|---|
| Users | email, name, avatarPhotoId, avatar (drawn avatar, public: {char, tint, face, acc, bg}), lang, role (admin/member), status (pending/active/rejected/blocked), requestNote, notify (private: {personal, news, seenAt, mailed: {personal, news}}), saved (private: ["place:<id>", …]), approvedAt, lastSeenAt |
| AuthTokens | type (signin/session/approval), tokenHash, codeHash, userId, expiresAt, attempts, deviceName and deviceKey (sessions only: the device's name and its public sync key) |
| Places | name, cuisines (keys), cuisineDetail, address, postcode, city, country (ISO 3166, e.g. AT), lat, lng, osmId, website, phone, tags (keys), note {de,en}, openingHours (OSM subset, section 5), hours {de,en} (notes on the hours), wiki (English Wikipedia title), priceLevel (1–4), priceSource (estimate/menu), priceUpdatedAt, dietEstimate ({vegan: 1–5, …}), currentMenuId |
| Menus | placeId, method (photo/web/manual), sources ([{url, date, note}]), menuDate (YYYY, YYYY-MM or YYYY-MM-DD), currency (ISO 4217) |
| Dishes | placeId, menuId, key (from the original name, stable across menu versions), section {orig,de,en}, course, nameOrig, name {de,en}, description {de,en}, price, ingredients ([{de,en,wiki}]), diet ({vegan: yes/no/on_request, …}; unknown left out), conceptKey (English Wikipedia title), image (Wikipedia picture of the concept, `upload.wikimedia.org` only), prevPrice and prevAt (set by the server: the price on an earlier menu and its month, YYYY-MM) |
| Recipes | title {de,en}, lang, description {de,en}, conceptKey, cuisines (keys), tags (keys), course, servings, prepMin, cookMin, diet ({vegan: yes/no/on_request, …}), parentId, parentVersion, version (current), sourceUrl, image (Wikipedia picture of the concept) |
| RecipeVersions | recipeId, version, data ({servings, prepMin, cookMin, groups: [{title, items: [{name, amount, unit, note, food, grams, wiki}]}], steps}), changeNote |
| Glossary | key (English Wikipedia title or slug), type (dish/ingredient), name {de,en}, wiki {de,en}, foodId |
| CustomFoods | name {de,en}, nutrients (per 100 g, same keys as the catalog), portions ({piece: g, …}), gml (g/ml), diet (letters) |
| Photos | targetType, targetId, conceptKey, driveFileId, width, height, caption, source (page a web picture came from; empty for member photos), hash (content hash of a web picture, to skip duplicates) |
| Ratings | targetType, targetId, userId, overall (1–5), details ({food: 4, value: 5, …}), diets ({vegan: 4, …}) |
| Comments | targetType, targetId, parentId, kind (comment/variation/menu-update), text, data |
| History | targetType, targetId, field (or `location`, `deleted`), oldValue, newValue |
| DeviceInbox | private: id (`<to>:<from>`), userId, toDevice, fromDevice, data (encrypted sync message), at, expiresAt |
| Feedback | private: userId, area, kind (bug/idea/praise/question), rating (1–5, optional), text, lang, status (new/done), mailedAt |
| Stores | members only: chain, branch, address, postcode, city, country, currency |
| Products | members only: name {de,en}, brand, size, unit (g/ml/piece), loose (sold by weight), food, aisle, aliases ([{c: chain key, t: receipt text}]) |
| Prices | members only: storeId, productId, date, price (per pack or per kg), qty, unitPrice, per (kg/l/piece/pack), regular (before an offer), currency, source (receipt/shelf) |

Stores, Products and Prices have their own revision counter (`PREV`) and cached snapshot, and are loaded only by signed-in members (`prices.sync`); the public sync and `snapshot.json` never contain them. `createdBy` is in the sheet (limits, deleting one's own prices) but never sent to the app.

`targetType` is one of `place`, `dish`, `recipe`, `comment`, `user`. Dishes are addressed as `<placeId>.<key>`, so ratings, comments and photos survive menu updates.

## 14. Backend API

- **Requests:** one endpoint, `POST {action, args, token, clientVersion}`.
- **Responses:** `{ok, data | error: {code, message, data?}, serverTime}`. The app translates error codes; `data` carries details such as the attempts left for a code.
- **Sync with a session token** also returns `me` (the own account) or `session: 'invalid'`, so devices notice a blocked account or a sign-out elsewhere.
- **Actions:**
  - **Reading:** `sync(since)`, `getPlace`, `getRecipe`, `getConcept`
  - **Accounts:** `auth.request`, `auth.join`, `auth.verifyLink`, `auth.verifyCode`, `auth.signOut`, `auth.signOutAll`, `profile.update`, `profile.avatar`, `review.info`, `review.decide` (review-link token instead of a session), `admin.users`, `admin.setStatus`
  - **Writing (Phase 3):** `place.create/update/delete`, `rating.set/delete`, `comment.create/update/delete`, `photo.add/delete`, `save.set`. Each returns `{rev, epoch, tables}` with the rows it changed; `place.create`, `comment.create` and `photo.add` also return the new `id`.
  - **Phase 4:** `menu.import` (returns the new menu `id`). Ratings, comments and photos also accept `targetType: 'dish'`.
  - **Phase 4b:** `place.importPictures({placeId, pictures?: [{url, dish?}], wiki?, scan?})` downloads, checks and stores pictures for the place and its dishes and returns `{added, found}` with the new Photos rows (section 4, Photos). `place.create`/`place.update` also accept `hours`, `wiki` and `dietEstimate`, and `note`/`hours` as `{de, en}` (the assistant's text) as well as plain text.
  - **Phase 5:** `recipe.create({clientId, lang, recipe, data, variation?: {parentId, parentVersion, note}})` (a variation also adds the "variation" comment to the original), `recipe.update({id, baseVersion, clientId, lang, recipe, data, changeNote?})` (author or admin; a stale `baseVersion` gives `conflict` with the current version), `recipe.delete`, `food.create/update/delete` (own foods; creator or admin). Ratings (details `taste`, `ease`), comments, photos and saves accept `targetType: 'recipe'`. `profile.update` accepts `avatar` (a drawn avatar retires the uploaded photo and vice versa).
  - **Phase 6:** `device.list`, `device.update({id?, name?, key?})` (a device may rename any of its member's devices but set only its own key; `key: null` turns its sync off), `device.signOut({id})`, `relay.sync({send?: [{to, data, keep?}], since?})` (delivers messages, returns those waiting for this device, newest per sender, and the device list), `feedback.send({clientId, area, kind, text, rating?, lang})`, `admin.feedback`, `admin.feedbackStatus({id, status})`. Every call with a session updates the device's "last seen" in the cache.
  - **Phase 7:** `prices.sync({since, epoch})` (members only, like `sync` for the price tables), `price.submit({clientId, source, date, store: {id} | {chain, branch?, address?, postcode?, city, country, currency}, items: [{product: {id} | {name, brand?, size?, unit?, loose?, food?, aisle?}, text?, price, qty?, regular?}]})` (finds or creates the store and products, remembers receipt texts, returns the rows, `ids`, `storeId` and `products`; a repeated `clientId` writes nothing), `price.delete({ids})` (own prices; the admin any).
  - **Batch after Phase 7:** `log.client({message, where?, route?, build?})` (anyone; see Error log), `admin.status`, `admin.clearErrors`, `notify.seen({at})` (moves forward only, never past now), `notify.settings({personal?, news?})`. `sync` with a session returns `me.notify` ({personal, news, seenAt}). `place.create`/`place.update` accept `openingHours`.
  - **Writing (later):** `dish.update`
- **`doGet`:** plain text only. The admin's review page is part of the app (see Security).
- **Writes:**
  - Use LockService.
  - Check the session and the member's permissions.
  - Ignore repeated client ids.
- **Triggers:** the two sheet triggers, the daily cleanup at 4:00 (expired tokens, compacting AuthTokens, old DeviceInbox rows, the admin's feedback and error digests) and the hourly notification emails.

## 15. Phases

Each phase ends with a deployed, usable app.

1. **Foundation and browsing:**
   - Frontend setup with PWA, both languages and the deploy workflow.
   - Backend router, sheet setup and Script Properties.
   - The starting restaurants, geocoded and imported.
   - Map, list, filters and restaurant pages (read-only), with cache and sync.
2. **Accounts:**
   - Join request, admin approval, sign-in link and code, sessions.
   - Profile and picture, sign-in prompts on all contribution buttons, admin screen.
3. **Restaurant contributions:** add via search, edit info with history, ratings, comments and replies, photos, save for later, last-updated labels.
4. **Menus and dishes:** menu import (prompt, checking, review), dishes, price level and diet scores, dish and ingredient pictures, dish ratings and photos, dish search.
   - **4b:** restaurant import with an AI assistant (when adding and as "Update with AI"), opening hours and Wikipedia article, pictures from the restaurant's website and Wikipedia for the place and its dishes, leading pictures on cards, pages and menus.
5. **Recipes and nutrition:** editor, import, versions, variations with automatic change comments, nutrition catalog and table, custom foods.
6. **Kitchen, devices and feedback:** what can I cook with an ideas prompt, week plan, shopping list (all on the device), device list, encrypted sync between a member's devices with optional storage in the sheet, feedback with an admin list and digest, privacy banner and note.
7. **Grocery prices:** receipts via an AI assistant and shelf prices, recognised stores and products, price changes, markets compared, product history chart, shopping-list estimate; smarter ingredient matching and an aisle-grouped Cook tab.
8. **Everyday use, robustness and notifications:**
   - Only the active language loaded, Content Security Policy with Trusted Types, error log and status page, offline write queue.
   - Cooking mode, nutrition per week, price trends per chain and shop, open now, menu price changes, sharing prompts (with photos) to the assistant, app tour.
   - Notification centre: bell and page worked out on the device, seen time and email settings per member, hourly and daily emails within the quota reserve.
