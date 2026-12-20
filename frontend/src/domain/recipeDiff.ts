/**
 * What changed between two versions of a recipe (a variation against the version it was copied from,
 * or a version against the one before): ingredients added, removed or with another amount, steps
 * changed/added/removed, servings and times. Pure: tested in recipes.test.ts.
 */
import type { Ingredient, LText, RecipeData, Unit } from '../types';
import { normalize } from './places';

export type RecipeChange =
  | { kind: 'servings'; from: number; to: number }
  | { kind: 'time'; which: 'prep' | 'cook'; from?: number; to?: number }
  | { kind: 'added'; item: Ingredient }
  | { kind: 'removed'; item: Ingredient }
  | { kind: 'amount'; item: Ingredient; from: { amount?: number; unit?: Unit }; to: { amount?: number; unit?: Unit } }
  | { kind: 'step'; change: 'changed' | 'added' | 'removed'; n: number };

const norm = (s: string | undefined) => normalize(s ?? '').replace(/[^a-z0-9]+/g, ' ').trim();

function names(v: LText | undefined): string[] {
  if (!v) return [];
  return (typeof v === 'string' ? [v] : [v.en, v.de]).map(norm).filter(Boolean);
}

function sameIngredient(a: Ingredient, b: Ingredient): boolean {
  if (a.food && b.food) return a.food === b.food;
  const na = names(a.name);
  return names(b.name).some((n) => na.includes(n));
}

const textKey = (v: LText | undefined) => (typeof v === 'string' ? norm(v) : `${norm(v?.de)}|${norm(v?.en)}`);

function sameText(a: LText | undefined, b: LText | undefined): boolean {
  if (textKey(a) === textKey(b)) return true;
  // the same text, once kept in one language only
  const sa = typeof a === 'string' ? [norm(a)] : [norm(a?.de), norm(a?.en)];
  const sb = typeof b === 'string' ? [norm(b)] : [norm(b?.de), norm(b?.en)];
  const ja = sa.filter(Boolean);
  const jb = sb.filter(Boolean);
  return ja.length > 0 && jb.length > 0 && (ja.every((x) => jb.includes(x)) || jb.every((x) => ja.includes(x)));
}

export function diffRecipes(before: RecipeData, after: RecipeData): RecipeChange[] {
  const out: RecipeChange[] = [];
  if (before.servings !== after.servings) out.push({ kind: 'servings', from: before.servings, to: after.servings });
  if (before.prepMin !== after.prepMin) out.push({ kind: 'time', which: 'prep', from: before.prepMin, to: after.prepMin });
  if (before.cookMin !== after.cookMin) out.push({ kind: 'time', which: 'cook', from: before.cookMin, to: after.cookMin });

  const old = before.groups.flatMap((g) => g.items);
  const now = after.groups.flatMap((g) => g.items);
  const used = new Set<number>();
  for (const item of now) {
    const i = old.findIndex((o, k) => !used.has(k) && sameIngredient(o, item));
    if (i === -1) {
      out.push({ kind: 'added', item });
      continue;
    }
    used.add(i);
    const o = old[i];
    if (o.amount !== item.amount || o.unit !== item.unit) {
      out.push({ kind: 'amount', item, from: { amount: o.amount, unit: o.unit }, to: { amount: item.amount, unit: item.unit } });
    }
  }
  old.forEach((o, k) => {
    if (!used.has(k)) out.push({ kind: 'removed', item: o });
  });

  out.push(...stepChanges(before.steps, after.steps));
  return out;
}

/** Aligns the steps (longest common subsequence) so an inserted step doesn't mark all later ones as changed. */
function stepChanges(a: LText[], b: LText[]): RecipeChange[] {
  const n = a.length;
  const m = b.length;
  const lcs: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      lcs[i][j] = sameText(a[i], b[j]) ? lcs[i + 1][j + 1] + 1 : Math.max(lcs[i + 1][j], lcs[i][j + 1]);
    }
  }
  const ops: { op: 'eq' | 'del' | 'ins'; i: number; j: number }[] = [];
  let i = 0;
  let j = 0;
  while (i < n || j < m) {
    if (i < n && j < m && sameText(a[i], b[j])) {
      ops.push({ op: 'eq', i, j });
      i++;
      j++;
    } else if (j < m && (i >= n || lcs[i][j + 1] >= lcs[i + 1][j])) {
      ops.push({ op: 'ins', i, j });
      j++;
    } else {
      ops.push({ op: 'del', i, j });
      i++;
    }
  }
  const out: RecipeChange[] = [];
  for (let k = 0; k < ops.length; k++) {
    const op = ops[k];
    if (op.op === 'eq') continue;
    const next = ops[k + 1];
    if (next && op.op !== next.op && next.op !== 'eq') {
      // a removal next to an insertion is one changed step
      out.push({ kind: 'step', change: 'changed', n: (op.op === 'ins' ? op.j : next.j) + 1 });
      k++;
    } else if (op.op === 'ins') out.push({ kind: 'step', change: 'added', n: op.j + 1 });
    else out.push({ kind: 'step', change: 'removed', n: op.i + 1 });
  }
  return out;
}
