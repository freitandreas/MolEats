/**
 * Prompts members copy into an AI assistant of their choice. MolEats itself calls no AI: the answer
 * is pasted back and read by domain/menuImport.ts. The prompts are in English (assistants follow it
 * most reliably); the answer carries German and English names.
 */
import { countryName } from '../../domain/geo';
import { CUISINES, TAGS } from '../../domain/labels';
import { MENU_FORMAT, RESTAURANT_FORMAT } from '../../domain/menuImport';
import type { Place } from '../../types';

export type MenuMethod = 'photo' | 'web';

const EXAMPLE = `{
  "format": "${MENU_FORMAT}",
  "status": "ok",
  "restaurant": { "name": "…", "currency": "EUR", "menuDate": "2026-11", "priceLevel": 2 },
  "sources": [ { "url": "https://…", "date": "2026-11", "note": "own website, PDF menu" } ],
  "dishes": [
    {
      "section": { "orig": "Hauptspeisen", "de": "Hauptspeisen", "en": "Mains" },
      "nameOrig": "Mapo Tofu",
      "name": { "de": "Mapo-Tofu", "en": "Mapo tofu" },
      "description": { "de": "Seidentofu in scharfer Bohnensauce", "en": "Silken tofu in spicy bean sauce" },
      "price": 13.9,
      "course": "main",
      "diet": { "vegan": "on_request", "vegetarian": "on_request", "gluten_free": "unknown", "lactose_free": "yes", "halal": "unknown" },
      "ingredients": [
        { "de": "Tofu", "en": "Tofu", "wiki": "Tofu" },
        { "de": "Doubanjiang", "en": "Doubanjiang", "wiki": "Doubanjiang" }
      ],
      "conceptKey": "Mapo tofu"
    }
  ]
}`;

const DISH_LINE = `{ "section": { "orig": "Hauptspeisen", "de": "Hauptspeisen", "en": "Mains" }, "nameOrig": "Mapo Tofu", "name": { "de": "Mapo-Tofu", "en": "Mapo tofu" }, "description": { "de": "Seidentofu in scharfer Bohnensauce", "en": "Silken tofu in spicy bean sauce" }, "price": 13.9, "course": "main", "diet": { "vegan": "on_request", "vegetarian": "on_request", "gluten_free": "unknown", "lactose_free": "yes", "halal": "unknown" }, "ingredients": [ { "de": "Tofu", "en": "Tofu", "wiki": "Tofu" } ], "conceptKey": "Mapo tofu", "picture": "https://…/mapo-tofu.jpg" }`;

const RESTAURANT_EXAMPLE = `{
  "format": "${RESTAURANT_FORMAT}",
  "status": "ok",
  "restaurant": {
    "name": "…",
    "address": "Burggasse 76",
    "postcode": "1070",
    "city": "Wien",
    "country": "AT",
    "website": "https://…",
    "phone": "+43 1 234567",
    "cuisines": ["chinese"],
    "cuisineDetail": "Sichuan",
    "tags": ["takeaway"],
    "priceLevel": 2,
    "currency": "EUR",
    "menuDate": "2026-11",
    "description": { "de": "…", "en": "…" },
    "openingHours": "Tu-Su 11:30-14:30,17:30-22:00; Mo off",
    "hours": { "de": "Küche bis 21:30", "en": "Kitchen until 21:30" },
    "wikipedia": null,
    "dietEstimate": { "vegan": 3, "vegetarian": 4, "gluten_free": 2, "lactose_free": 3, "halal": 1 }
  },
  "pictures": [
    { "url": "https://…/images/dining-room.jpg", "page": "https://…/galerie" },
    { "url": "https://…/images/mapo-tofu.jpg", "page": "https://…/speisekarte", "dish": "Mapo Tofu" }
  ],
  "sources": [ { "url": "https://…", "date": "2026-11", "note": "own website, PDF menu" } ],
  "dishes": [
    ${DISH_LINE}
  ]
}`;

const RESTAURANT_RULES = `Rules for "restaurant":
- Facts only from the restaurant's own website, its entry on Google Maps or OpenStreetMap, booking and delivery platforms, Wikipedia or reliable city guides. Never guess; leave out what you did not find.
- "country": ISO 3166 two-letter code. "phone": international format. "website": the restaurant's own site (not a platform page).
- "cuisines": up to 3 of these keys: ${Object.keys(CUISINES).join(' ')}. Anything more specific (a region, a style) goes into "cuisineDetail", e.g. "Sichuan", "Neapolitan pizza", "Vegan bistro".
- "tags", only where they clearly apply: ${Object.keys(TAGS).join(' ')}.
- "description": two or three neutral sentences in German and English: what kind of place it is and what it is known for. No advertising language.
- "openingHours": the regular opening hours in OpenStreetMap syntax: day abbreviations Mo Tu We Th Fr Sa Su, 24-hour times, several times a day separated by commas, rules separated by "; ", closed days as "off", times past midnight like "18:00-02:00", "24/7" if always open. Example: "Mo-Fr 11:30-14:30,17:30-22:00; Sa 17:30-23:00; Su off". Leave it out if you did not find them.
- "hours": only what "openingHours" cannot say (kitchen closing time, holidays, seasonal closing), short, in German and English; otherwise leave it out.
- "wikipedia": the exact title of the English Wikipedia article about this restaurant, only if there is one (rare), otherwise null.
- "dietEstimate": 1 (hardly anything) to 5 (excellent, many dishes) for how well vegan, vegetarian, gluten-free, lactose-free and halal guests can eat here, judged from the menu; leave a diet out if you cannot tell.
- "priceLevel" 1–4 for the city (1 cheap, 2 moderate, 3 upscale, 4 expensive). "currency" as ISO 4217 code.

Rules for "pictures":
- Up to 12 links to photos of the restaurant (dining room, outside, food) from the restaurant's own website and from Wikipedia/Wikimedia Commons. Look at the home page, gallery, "about" and menu pages.
- Direct links to the image files (.jpg, .png, .webp), copied exactly as they appear on the page; "page" is the page you found them on. Prefer the largest version. Never construct or guess links, and leave out logos, icons, maps and pictures of people.
- If a photo shows one dish of the menu, set "dish" to that dish's "nameOrig" and also put the link into that dish's "picture".

Rules for "dishes": the current menu, see below. If you find the restaurant but no menu, keep "dishes" empty. If you cannot access the web, answer with "status": "cannot_browse"; if you cannot find this restaurant, with "status": "restaurant_not_found".`;

const RULES = `Rules:
- One entry per dish, in menu order. Drinks: only house specialities (e.g. home-made lemonade), at most 10.
- "nameOrig": the name exactly as on the menu (original language and script). "name": German and English translation. "description": German and English, only if the menu describes the dish, or one short sentence if the name alone is not understandable.
- "price": a number in the menu currency without symbol (14.5, not "14,50 €"); the regular portion, with several sizes the smallest; null if there is no price.
- "course": one of "starter", "main", "side", "dessert", "drink". Soups and salads are "starter" unless clearly a main dish.
- "diet": for each of vegan, vegetarian, gluten_free, lactose_free, halal one of
  "yes" (the menu says so, or certain from the ingredients),
  "on_request" (the menu offers it, e.g. "vegan on request", "tofu instead of chicken"),
  "no" (contains meat, fish, egg, dairy, wheat … as applicable),
  "unknown".
  Be cautious and think of hidden ingredients: fish sauce, oyster sauce, shrimp paste, dashi, meat broth, lard, butter, cream, ghee, cheese, egg in pasta or batter, gelatine, honey (not vegan), wheat in soy sauce, seitan, breadcrumbs, beer batter. If unsure, use "unknown", never "yes". "vegan": "yes" only if also vegetarian and lactose-free.
  "halal": "yes" only if the menu or the restaurant states it; dishes with pork or alcohol "no"; otherwise "unknown".
- "ingredients": up to 8 main ingredients that the menu names or that are certain, each with German and English name and "wiki": the exact title of the English Wikipedia article (e.g. "Bok choy", "Shiitake"). Leave "wiki" out if unsure.
- "conceptKey": the exact title of the English Wikipedia article about this kind of dish (e.g. "Mapo tofu", "Wiener schnitzel", "Pad thai"), if there is one; otherwise leave it out.
- "picture" (optional): a direct link to a photo of exactly this dish that you saw on the restaurant's own pages; never guess links.
- "section": the menu heading the dish is under, as on the menu ("orig"), plus German and English.
- "restaurant": "currency" as ISO 4217 code; "menuDate" when the menu was valid or published, as "YYYY", "YYYY-MM" or "YYYY-MM-DD", only if known; "priceLevel" 1–4 for the city (1 cheap, 2 moderate, 3 upscale, 4 expensive).
- Long menus: if you cannot fit all dishes into one answer, stop after a complete dish, close the JSON properly and set "status": "partial". I will ask for the rest.
- Plain JSON: double quotes, no comments, no trailing commas. Answer with this one JSON object in a code block and no other text.`;

function restaurantLines(place: Place, country: string): string {
  const where = [place.address, [place.postcode, place.city].filter(Boolean).join(' '), countryName(country, 'en')].filter(Boolean).join(', ');
  return [`Restaurant: ${place.name}`, where && `Address: ${where}`, place.website && `Website: ${place.website}`].filter(Boolean).join('\n');
}

export function menuPrompt(method: MenuMethod, place: Place, country: string): string {
  const task =
    method === 'photo'
      ? `Task: Read the menu in the photos I attach. Include every dish you can read. If the photos show no menu, answer with "status": "not_a_menu" and no dishes.`
      : `Task: Find the current menu of this restaurant online: first its own website (also PDF menus), then delivery and booking platforms (e.g. Lieferando, foodora, Wolt, TheFork), then other reliable pages. Use only a menu of exactly this restaurant at this address, and say in "sources" which pages you used and how current they are. Never make up dishes or prices. If you cannot access the web, answer with "status": "cannot_browse"; if you find no menu, with "status": "menu_not_found" – both with no dishes.`;
  return `You help a small group of friends record restaurant menus for their app MolEats.

${restaurantLines(place, country)}

${task}

Answer format:
${EXAMPLE}
${method === 'photo' ? '\nFor photos, "sources" is [ { "note": "photos" } ].\n' : ''}
${RULES}`;
}

/** Everything about a restaurant: facts, picture links and the menu. `place` may be only a name and a city. */
export function restaurantPrompt(place: Partial<Place> & { name: string }, country: string): string {
  return `You help a small group of friends record restaurants for their app MolEats.

${restaurantLines(place as Place, country)}

Task: Find this restaurant online and collect what the app needs: the facts about it, links to photos of it, and its current menu. Search its own website first (also PDF menus), then Google Maps, booking and delivery platforms (e.g. Lieferando, foodora, Wolt, TheFork) and other reliable pages. Make sure it is exactly this restaurant at this address. Say in "sources" which pages you used and how current they are. Never make up facts, dishes, prices or links. If I attach photos of the menu, read the dishes from the photos instead.

Answer format:
${RESTAURANT_EXAMPLE}

${RESTAURANT_RULES}

${RULES.replace('Rules:', 'Rules for "dishes":')}`;
}

/** After a cut-off or partial answer. */
export function continuePrompt(lastDish: string): string {
  return `Thank you. Please continue the menu after the dish "${lastDish}". Answer with a new JSON object in the same format ("format", "status", "dishes", and "pictures" for the remaining dishes if any) that contains only the remaining dishes. Set "status" to "partial" again if you still cannot finish, otherwise "ok".`;
}

/** When the answer could not be read. */
export function fixPrompt(format: string = MENU_FORMAT): string {
  return `Your answer could not be read. Please send it again as ONE JSON object in the format "${format}" exactly as described before, in a code block, without any other text. Use double quotes and no comments. If it is too long, stop after a complete dish and set "status": "partial".`;
}
