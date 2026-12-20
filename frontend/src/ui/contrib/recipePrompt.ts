/**
 * The prompt members copy into an AI assistant to import a recipe (from a web page, a photo of a
 * cookbook page or pasted text). The answer is read by domain/recipeImport.ts. In English, like the
 * menu prompts; the answer carries German and English texts.
 */
import { CUISINES, RECIPE_TAGS } from '../../domain/labels';
import { RECIPE_FORMAT } from '../../domain/recipeImport';
import { RECIPE_COURSES, UNITS } from '../../types';

const EXAMPLE = `{
  "format": "${RECIPE_FORMAT}",
  "status": "ok",
  "recipe": {
    "title": { "de": "Mapo-Tofu", "en": "Mapo tofu" },
    "description": { "de": "…", "en": "…" },
    "course": "main",
    "cuisines": ["chinese"],
    "tags": ["spicy"],
    "conceptKey": "Mapo tofu",
    "sourceUrl": "https://…",
    "servings": 4,
    "prepMin": 15,
    "cookMin": 20,
    "diet": { "vegan": "yes", "vegetarian": "yes", "gluten_free": "no", "lactose_free": "yes", "halal": "yes" }
  },
  "groups": [
    {
      "title": null,
      "items": [
        { "amount": 400, "unit": "g", "name": { "de": "Seidentofu", "en": "Silken tofu" }, "note": { "de": "gewürfelt", "en": "diced" }, "generic": "tofu, silken", "grams": 400, "wiki": "Tofu" },
        { "amount": 1.5, "unit": "tbsp", "name": { "de": "Doubanjiang", "en": "Doubanjiang" }, "generic": "chili bean paste", "grams": 27, "wiki": "Doubanjiang" },
        { "amount": 2, "unit": "clove", "name": { "de": "Knoblauch", "en": "Garlic" }, "generic": "garlic", "grams": 6, "wiki": "Garlic" },
        { "amount": 250, "unit": "g", "name": { "de": "Reis", "en": "Rice" }, "note": { "de": "zum Servieren", "en": "to serve" }, "generic": "rice, white, raw", "grams": 250, "estimated": true, "wiki": "Rice" },
        { "amount": null, "unit": null, "name": { "de": "Salz", "en": "Salt" }, "note": { "de": "nach Geschmack", "en": "to taste" }, "generic": "salt", "grams": 3 }
      ]
    }
  ],
  "steps": [
    { "de": "…", "en": "…" }
  ]
}`;

const RULES = `Rules:
- "title", "description", ingredient "name" and "note", group "title" and "steps": German and English. "description": one or two sentences about the dish, no advertising language.
- "steps": the preparation as a list of clear steps without numbers, in your own words (do not copy the source text). One stage of the work per step, with temperatures and times. Up to 30 steps.
- "groups": the ingredients in the order of the recipe; use several groups only if the recipe has parts (e.g. "Dough", "Filling", "Sauce"), otherwise one group with "title": null.
- "servings": always a number; estimate it from the amounts if the recipe doesn't say.
- "amount": a number (0.5, not "1/2") for the number of servings in "servings". EVERY ingredient needs one: if the recipe gives no amount (e.g. just "tofu", "noodles", "a splash of oil", "rice to serve"), estimate a typical amount for these servings and add "estimated": true. Only seasonings used "to taste" (salt, pepper, chili flakes …) may have "amount": null.
- "unit": one of ${UNITS.join(' ')} or null for whole pieces ("2 eggs" → amount 2, unit null). Convert other units (oz → g, lb → g, fl oz → ml, stick of butter → g). Anything else that is not a unit (e.g. "a knife tip") goes into "note".
- "generic": the plain English food name as in a nutrition database (USDA style), e.g. "onion", "tofu, silken", "chili bean paste", "olive oil", "flour, wheat", "milk, whole".
- "grams": REQUIRED for every ingredient, also for pieces, spoons, estimated amounts and seasonings "to taste" (use a typical amount, e.g. salt 3 g): the weight of this ingredient for the whole recipe, as a number. It is used for the nutrition table, so never leave it out.
- "wiki": the exact title of the English Wikipedia article about the ingredient (e.g. "Bok choy", "Shiitake"); leave it out if unsure.
- "course": one of ${RECIPE_COURSES.join(' ')}. "cuisines": up to 3 of these keys: ${Object.keys(CUISINES).join(' ')}. "tags", only where they clearly apply: ${Object.keys(RECIPE_TAGS).join(' ')}.
- "conceptKey": the exact title of the English Wikipedia article about this kind of dish (e.g. "Mapo tofu", "Wiener schnitzel"), if there is one; otherwise leave it out.
- "prepMin", "cookMin": active preparation and cooking/baking time in minutes, if given or clear.
- "diet": for each of vegan, vegetarian, gluten_free, lactose_free, halal one of "yes", "on_request" (only with a suitable product, e.g. vegan cheese, gluten-free pasta, halal meat), "no". Think of hidden ingredients (fish sauce, broth, butter, honey, wheat in soy sauce, gelatine, alcohol).
- "sourceUrl": the page the recipe is from, if it is from the web; leave it out for photos, texts and recipes from this conversation.
- Before answering, check that every ingredient has "amount" (or null only "to taste") and "grams".
- Plain JSON: double quotes, no comments, no trailing commas. Answer with this one JSON object in a code block and no other text.`;

/**
 * `url`: the web page with the recipe. Without it the member attaches photos or pastes the text, or sends
 * the prompt in the chat where the assistant wrote the recipe.
 */
export function recipePrompt(url: string): string {
  const task = url
    ? `Task: Read the recipe on this web page and convert it: ${url}
If you cannot open the page, answer with {"format": "${RECIPE_FORMAT}", "status": "cannot_access"}; if it shows no recipe, with "status": "not_a_recipe". Never make up a recipe.`
    : `Task: Convert a recipe into the format below:
- the recipe in the photos or text I attach to this message, or
- if I attach nothing: the recipe from earlier in this conversation (for example one you wrote for me). If there are several, take the last one, with all changes we agreed on.
If there is no recipe, answer with {"format": "${RECIPE_FORMAT}", "status": "not_a_recipe"}. Never make up a recipe that is not in the photos, the text or this conversation.`;
  return `You help a small group of friends collect recipes for their app MolEats.

${task}

Answer format:
${EXAMPLE}

${RULES}`;
}

/** When the answer could not be read. */
export function recipeFixPrompt(): string {
  return `Your answer could not be read. Please send it again as ONE JSON object in the format "${RECIPE_FORMAT}" exactly as described before, in a code block, without any other text. Use double quotes and no comments.`;
}
