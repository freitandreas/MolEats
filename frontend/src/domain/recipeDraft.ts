/**
 * The recipe form's state and its conversion from and to what the server stores (pure; tested in
 * recipes.test.ts). Texts are edited in the member's language; a text left as it was keeps its other
 * language (e.g. the assistant's translation), an edited one is sent as plain text in the member's language.
 */
import type { Diet, DietFlag, Ingredient, Lang, LText, Recipe, RecipeCourse, RecipeData, Unit } from '../types';
import { DIETS, UNITS } from '../types';
import type { RecipeImport } from './recipeImport';
import { parseAmount } from './recipeImport';
import { textIn } from './recipes';

/** A text in the form and the stored text it came from. */
export interface TextDraft {
  text: string;
  orig?: LText;
}

export interface ItemDraft {
  key: string;
  amount: string;
  unit: Unit | '';
  name: TextDraft;
  note: TextDraft;
  food?: string;
  /** The member chose the food (or "none"): automatic matching leaves it alone. */
  foodPicked?: boolean;
  grams?: number;
  /** Amount and unit the weight estimate is for (it scales with the amount, and goes when the unit changes). */
  gramsFor?: { amount: string; unit: string };
  wiki?: string;
  /** The assistant's database name, for matching. */
  generic?: string;
}

export interface GroupDraft {
  key: string;
  title: TextDraft;
  items: ItemDraft[];
}

export interface RecipeDraft {
  title: TextDraft;
  description: TextDraft;
  course: RecipeCourse | '';
  cuisines: string[];
  tags: string[];
  conceptKey: string;
  sourceUrl: string;
  image?: string;
  servings: number;
  prepMin: string;
  cookMin: string;
  groups: GroupDraft[];
  steps: (TextDraft & { key: string })[];
  /** Diet flags set by the member, the assistant or the stored recipe; others follow the ingredients. */
  diet: Partial<Record<Diet, DietFlag>>;
  /** Change note (edit) or what the variation changes (vary). */
  note: string;
}

let seq = 0;
export const newKey = () => `k${Date.now().toString(36)}${(seq++).toString(36)}`;

const td = (v: LText | undefined | null, lang: Lang): TextDraft => (v ? { text: textIn(v, lang), orig: v } : { text: '' });

/** Amount as the member types it: "1,5" in German. */
export function amountInput(n: number | undefined, lang: Lang): string {
  if (n == null) return '';
  const s = String(Math.round(n * 1000) / 1000);
  return lang === 'de' ? s.replace('.', ',') : s;
}

export const emptyItem = (): ItemDraft => ({ key: newKey(), amount: '', unit: '', name: { text: '' }, note: { text: '' } });
export const emptyGroup = (): GroupDraft => ({ key: newKey(), title: { text: '' }, items: [emptyItem(), emptyItem(), emptyItem()] });

export function emptyRecipeDraft(): RecipeDraft {
  return {
    title: { text: '' },
    description: { text: '' },
    course: '',
    cuisines: [],
    tags: [],
    conceptKey: '',
    sourceUrl: '',
    servings: 2,
    prepMin: '',
    cookMin: '',
    groups: [emptyGroup()],
    steps: [{ key: newKey(), text: '' }],
    diet: {},
    note: '',
  };
}

/** "piece" is the same as no unit ("2 eggs"); the form offers no separate choice for it. */
const unit = (u: Unit | undefined): Unit | '' => (u && u !== 'piece' ? u : '');

function itemDraft(i: Ingredient & { generic?: string }, lang: Lang, picked: boolean): ItemDraft {
  const amount = amountInput(i.amount, lang);
  return {
    key: newKey(),
    amount,
    unit: unit(i.unit),
    gramsFor: i.grams ? { amount, unit: unit(i.unit) } : undefined,
    name: td(i.name, lang),
    note: td(i.note, lang),
    food: i.food,
    foodPicked: picked && !!i.food,
    grams: i.grams,
    wiki: i.wiki,
    generic: i.generic,
  };
}

function dataDraft(data: RecipeData, lang: Lang, picked: boolean) {
  return {
    servings: data.servings,
    prepMin: data.prepMin != null ? String(data.prepMin) : '',
    cookMin: data.cookMin != null ? String(data.cookMin) : '',
    groups: data.groups.map((g) => ({ key: newKey(), title: td(g.title, lang), items: g.items.map((i) => itemDraft(i, lang, picked)) })),
    steps: data.steps.map((s) => ({ key: newKey(), ...td(s, lang) })),
  };
}

/** Editing, or "my version" of, a stored recipe (its foods count as chosen). */
export function draftFromRecipe(r: Recipe, data: RecipeData, lang: Lang): RecipeDraft {
  return {
    ...emptyRecipeDraft(),
    title: td(r.title, lang),
    description: td(r.description, lang),
    course: r.course ?? '',
    cuisines: r.cuisines ?? [],
    tags: r.tags ?? [],
    conceptKey: r.conceptKey ?? '',
    sourceUrl: r.sourceUrl ?? '',
    image: r.image,
    diet: { ...(r.diet ?? {}) },
    ...dataDraft(data, lang, true),
  };
}

/** The assistant's answer (foods are matched afterwards). */
export function draftFromImport(imp: RecipeImport, lang: Lang): RecipeDraft {
  const f = imp.recipe;
  const d = dataDraft(imp.data, lang, false);
  return {
    ...emptyRecipeDraft(),
    title: td(f.title, lang),
    description: td(f.description, lang),
    course: f.course ?? '',
    cuisines: f.cuisines,
    tags: f.tags,
    conceptKey: f.conceptKey ?? '',
    sourceUrl: f.sourceUrl ?? '',
    diet: { ...f.diet },
    ...d,
    steps: d.steps.length ? d.steps : [{ key: newKey(), text: '' }],
  };
}

/** The text to store: the original (both languages) while unchanged, else the member's text. */
export function textOut(t: TextDraft, lang: Lang): LText | undefined {
  const s = t.text.trim();
  if (!s) return undefined;
  if (t.orig && textIn(t.orig, lang).trim() === s) return t.orig;
  return s;
}

/** The weight estimate for the amount now in the form. */
export function gramsNow(i: ItemDraft, amount: number | undefined): number | undefined {
  if (!i.grams) return undefined;
  const base = i.gramsFor;
  if (!base || (base.amount.trim() === i.amount.trim() && base.unit === i.unit)) return i.grams;
  if (base.unit !== i.unit) return undefined;
  const before = parseAmount(base.amount);
  return before && amount ? Math.round(((i.grams * amount) / before) * 10) / 10 : undefined;
}

export type DraftProblem = 'title' | 'ingredients' | 'steps' | 'servings' | 'amount';

export interface RecipePayload {
  recipe: Record<string, unknown>;
  data: RecipeData;
}

const minutes = (s: string): number | undefined => {
  const n = Number(s.trim().replace(',', '.'));
  return s.trim() && Number.isFinite(n) && n >= 0 && n <= 10080 ? Math.round(n) : undefined;
};

/**
 * What recipe.create / recipe.update get, or the first problem. `diet`: the flags shown in the form
 * (the member's, else from the ingredients); "unknown" is left out.
 */
export function draftToPayload(d: RecipeDraft, lang: Lang, diet: Record<Diet, DietFlag>): RecipePayload | { problem: DraftProblem; at?: string } {
  const title = textOut(d.title, lang);
  if (!title) return { problem: 'title' };
  if (!(d.servings >= 1 && d.servings <= 100)) return { problem: 'servings' };
  const groups: RecipeData['groups'] = [];
  for (const g of d.groups) {
    const items: Ingredient[] = [];
    for (const i of g.items) {
      const name = textOut(i.name, lang);
      if (!name) continue;
      const item: Ingredient = { name };
      if (i.amount.trim()) {
        const a = parseAmount(i.amount);
        if (a == null) return { problem: 'amount', at: i.key };
        item.amount = a;
      }
      if (i.unit && (UNITS as readonly string[]).includes(i.unit)) item.unit = i.unit;
      const note = textOut(i.note, lang);
      if (note) item.note = note;
      if (i.food) item.food = i.food;
      const grams = gramsNow(i, item.amount);
      if (grams) item.grams = grams;
      // a renamed ingredient loses the Wikipedia link it had
      if (i.wiki && (!i.name.orig || name === i.name.orig)) item.wiki = i.wiki;
      items.push(item);
    }
    if (!items.length) continue;
    const t = textOut(g.title, lang);
    groups.push(t ? { title: t, items } : { items });
  }
  if (!groups.length) return { problem: 'ingredients' };
  const steps = d.steps.map((s) => textOut(s, lang)).filter((s): s is LText => !!s);
  if (!steps.length) return { problem: 'steps' };

  const data: RecipeData = { servings: Math.round(d.servings), groups, steps };
  const prep = minutes(d.prepMin);
  const cook = minutes(d.cookMin);
  if (prep != null) data.prepMin = prep;
  if (cook != null) data.cookMin = cook;

  const flags: Partial<Record<Diet, DietFlag>> = {};
  for (const k of DIETS) if (diet[k] && diet[k] !== 'unknown') flags[k] = diet[k];
  const recipe: Record<string, unknown> = {
    title,
    description: textOut(d.description, lang) ?? null,
    course: d.course || null,
    cuisines: d.cuisines,
    tags: d.tags,
    conceptKey: d.conceptKey.trim() || null,
    sourceUrl: d.sourceUrl.trim() || null,
    diet: Object.keys(flags).length ? flags : null,
    image: d.image ?? null,
  };
  return { recipe, data };
}

/** The flags shown: the member's (or the stored/assistant's) choice, else what the ingredients say. */
export function shownDiet(d: RecipeDraft, auto: Record<Diet, DietFlag>): Record<Diet, DietFlag> {
  const out = {} as Record<Diet, DietFlag>;
  for (const k of DIETS) out[k] = d.diet[k] ?? auto[k];
  return out;
}

