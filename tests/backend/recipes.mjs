// Phase 5 checks: recipes, versions, variations (+ automatic comment), recipe ratings/comments/photos,
// members' own foods, and the drawn profile avatar.
import { createGas, assert } from './gas-mock.mjs';
import { randomUUID } from 'node:crypto';

const g = createGas();
const { props, mails, post, run } = g;
run('ensureAdminUser_(); importSeedPlaces_();');
const call = (action, args = {}, token) => post({ action, args, token });
const cid = () => randomUUID().replace(/-/g, '');
const rev = () => Number(props.get('REV'));
const codeIn = (mail) => /\n(\d{3}) (\d{3})\n/.exec(mail.body)?.slice(1).join('');
const linkIn = (mail, kind) => new RegExp(`#/${kind}/([A-Za-z0-9._-]+)`).exec(mail.body)?.[1];
const delta = (since, token) => call('sync', { since, epoch: 'ep1' }, token).data;
function jpeg(w, h, pad = 120) {
  const b = [0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0x01, 0x00, 0x00, 0x01, 0x00, 0x01, 0x00, 0x00];
  b.push(0xff, 0xfe, (pad + 2) >> 8, (pad + 2) & 0xff, ...new Array(pad).fill(0x20));
  b.push(0xff, 0xc0, 0x00, 0x11, 0x08, h >> 8, h & 0xff, w >> 8, w & 0xff, 0x03, 0x01, 0x22, 0x00, 0x02, 0x11, 0x01, 0x03, 0x11, 0x01, 0xff, 0xd9);
  return Buffer.from(b).toString('base64');
}
function session(email) {
  call('auth.request', { email });
  return call('auth.verifyCode', { email, code: codeIn(mails[mails.length - 1]) }).data.token;
}
function member(email, name) {
  call('auth.join', { email, name });
  call('review.decide', { token: linkIn(mails[mails.length - 1], 'review'), decision: 'approve' });
  return call('auth.verifyCode', { email, code: codeIn(mails[mails.length - 1]) }).data.token;
}
const admin = session('admin@example.com');
const ann = member('ann@example.com', 'Ann');
const bob = member('bob@example.com', 'Bob');
const annId = call('sync', { since: 0 }, ann).data.me.id;

const data = (extra = {}) => ({
  servings: 2,
  prepMin: 10,
  cookMin: 20,
  groups: [
    { items: [
      { name: { de: 'Tofu', en: 'Tofu' }, amount: 400, unit: 'g', food: 'u172475', wiki: 'Tofu' },
      { name: { de: 'Zucker', en: 'Sugar' }, amount: 2, unit: 'tbsp', food: 'u169655', grams: 25 },
    ] },
    { title: { de: 'Für die Sauce', en: 'For the sauce' }, items: [{ name: 'Sojasauce', amount: 3, unit: 'tbsp', note: { en: 'light' } }, { name: { en: 'Salt' } }] },
  ],
  steps: [{ de: 'Tofu würfeln.', en: 'Dice the tofu.' }, 'Alles braten.'],
  ...extra,
});
const recipe = (extra = {}) => ({ title: { de: 'Mapo Tofu', en: 'Mapo tofu' }, description: { en: 'Spicy.' }, cuisines: ['chinese'], tags: ['spicy'], course: 'main', diet: { vegan: 'yes', vegetarian: 'yes', gluten_free: 'unknown' }, conceptKey: 'Mapo_tofu', sourceUrl: 'https://example.org/mapo', image: 'https://upload.wikimedia.org/x/Mapo.jpg', ...extra });

// ---------- create: validation
assert(call('recipe.create', { clientId: cid(), recipe: recipe(), data: data() }).error.code === 'unauthorized', 'creating needs a session');
const bad = (args, msg) => assert(call('recipe.create', { clientId: cid(), lang: 'de', recipe: recipe(), data: data(), ...args }, ann).error?.code === 'invalid_input', msg);
bad({ recipe: recipe({ title: '' }) }, 'title required');
bad({ recipe: recipe({ course: 'brunch' }) }, 'unknown course refused');
bad({ recipe: recipe({ diet: { keto: 'yes' } }) }, 'unknown diet refused');
bad({ recipe: recipe({ diet: { vegan: 'maybe' } }) }, 'unknown diet flag refused');
bad({ recipe: recipe({ sourceUrl: 'javascript:alert(1)' }) }, 'source must be a web address');
bad({ recipe: recipe({ cuisines: ['a', 'b', 'c', 'd'].map((x) => x + 'xx') }) }, 'at most 3 cuisines');
bad({ data: data({ servings: 0 }) }, 'servings 1–100');
bad({ data: data({ groups: [] }) }, 'needs ingredients');
bad({ data: data({ steps: [] }) }, 'needs steps');
bad({ data: data({ groups: [{ items: [{ name: 'X', unit: 'bucket' }] }] }) }, 'unknown unit refused');
bad({ data: data({ groups: [{ items: [{ name: 'X', amount: -1 }] }] }) }, 'negative amount refused');
bad({ data: data({ groups: [{ items: [{ name: 'X', food: '../etc' }] }] }) }, 'bad food reference refused');
bad({ data: data({ groups: [{ items: [{ amount: 1 }] }] }) }, 'ingredient without name refused');
bad({ data: data({ steps: new Array(51).fill('x') }) }, 'at most 50 steps');
bad({ data: data({ steps: ['x'.repeat(2001)] }) }, 'overlong step refused');
bad({ data: data({ groups: [{ items: new Array(101).fill({ name: 'X' }) }] }) }, 'at most 100 ingredients');
bad({ data: data({ steps: new Array(40).fill({ de: 'ü'.repeat(1990), en: 'x'.repeat(1990) }) }) }, 'whole recipe too long for a sheet cell');

// ---------- create
const r0 = rev();
const c1 = cid();
const made = call('recipe.create', { clientId: c1, lang: 'de', recipe: recipe(), data: data(), changeNote: 'Erste Fassung' }, ann);
assert(made.ok, `recipe created (${JSON.stringify(made.error)})`);
const id = made.data.id;
assert(/^mapo-tofu-[0-9a-f]{6}$/.test(id), `readable id (${id})`);
const R = made.data.tables.Recipes[0];
const V = made.data.tables.RecipeVersions[0];
assert(R.version === 1 && R.servings === 2 && R.prepMin === 10 && R.cookMin === 20 && R.lang === 'de', 'row holds version, servings, times, language');
assert(R.conceptKey === 'Mapo tofu' && R.image.startsWith('https://upload.wikimedia.org/') && R.sourceUrl === 'https://example.org/mapo', 'concept, picture and source kept');
assert(JSON.stringify(R.diet) === '{"vegan":"yes","vegetarian":"yes"}', 'unknown diet flags left out');
assert(V.recipeId === id && V.version === 1 && V.changeNote.de === 'Erste Fassung', 'first version with change note in the writer’s language');
assert(V.data.groups[1].items[0].name.de === 'Sojasauce' && !V.data.groups[1].items[0].name.en, 'plain text stored in the writer’s language');
assert(V.data.steps[1].de === 'Alles braten.' && V.data.groups[1].title.en === 'For the sauce', 'steps and group titles kept');
assert(V.data.groups[0].items[0].food === 'u172475' && V.data.groups[0].items[1].grams === 25, 'food match and gram estimate kept');
assert(rev() === r0 + 1, 'one revision');
const again = call('recipe.create', { clientId: c1, lang: 'de', recipe: recipe(), data: data() }, ann);
assert(again.ok && again.data.id === id && rev() === r0 + 1, 'retried create changes nothing');
const synced = delta(r0);
assert(synced.tables.Recipes?.some((r) => r.id === id) && synced.tables.RecipeVersions?.some((v) => v.recipeId === id), 'recipe and version are public');

// ---------- update: author only, versions, conflicts
const upd = (token, extra = {}) => call('recipe.update', { id, baseVersion: 1, clientId: cid(), lang: 'de', recipe: recipe(), data: data(), ...extra }, token);
assert(upd(bob, { data: data({ servings: 4 }) }).error.code === 'forbidden', 'others cannot edit');
const r1 = rev();
assert(upd(ann).ok && rev() === r1, 'saving without changes adds no version');
const u1 = upd(ann, { data: data({ servings: 4 }), changeNote: 'Serves 4' });
assert(u1.ok && u1.data.tables.Recipes[0].version === 2 && u1.data.tables.Recipes[0].servings === 4, 'edit adds version 2');
assert(u1.data.tables.RecipeVersions[0].version === 2 && u1.data.tables.RecipeVersions[0].changeNote.de === 'Serves 4', 'version 2 stored');
const stale = upd(ann, { data: data({ servings: 6 }) });
assert(stale.error.code === 'conflict' && stale.error.data.version === 2, 'edit based on an old version is refused');
const u2 = upd(admin, { baseVersion: 2, recipe: recipe({ tags: [], description: '' }) });
assert(u2.ok && u2.data.tables.Recipes[0].version === 3, 'admin may edit');
assert(!u2.data.tables.Recipes[0].tags && !u2.data.tables.Recipes[0].description, 'cleared fields are emptied');
const retry = call('recipe.update', { id, baseVersion: 3, clientId: 'feedfeedfeedfeed', lang: 'de', recipe: recipe(), data: data({ servings: 3 }) }, ann);
const r2 = rev();
const retry2 = call('recipe.update', { id, baseVersion: 3, clientId: 'feedfeedfeedfeed', lang: 'de', recipe: recipe(), data: data({ servings: 3 }) }, ann);
assert(retry.ok && retry2.ok && rev() === r2, 'retried update adds no second version');

// ---------- variation
const vc = cid();
const vary = (extra = {}) => call('recipe.create', { clientId: vc, lang: 'en', recipe: recipe({ title: { en: 'Spicy mapo tofu' } }), data: data({ servings: 4 }), variation: { parentId: id, parentVersion: 2, note: 'less oil, more heat' }, ...extra }, bob);
assert(call('recipe.create', { clientId: cid(), lang: 'en', recipe: recipe(), data: data(), variation: { parentId: id, parentVersion: 9 } }, bob).error.code === 'not_found', 'variation of a missing version refused');
assert(call('recipe.create', { clientId: cid(), lang: 'en', recipe: recipe(), data: data(), variation: { parentId: 'nope', parentVersion: 1 } }, bob).error.code === 'not_found', 'variation of a missing recipe refused');
const v = vary();
assert(v.ok, `variation created (${JSON.stringify(v.error)})`);
const VR = v.data.tables.Recipes[0];
assert(VR.parentId === id && VR.parentVersion === 2 && VR.version === 1 && VR.createdBy !== annId, 'variation points to the copied version');
const VC = v.data.tables.Comments[0];
assert(VC.kind === 'variation' && VC.targetType === 'recipe' && VC.targetId === id && VC.text === 'less oil, more heat', 'automatic comment on the original');
assert(VC.data.recipeId === v.data.id && VC.data.version === 2, 'comment names the variation and the copied version');
assert(call('comment.update', { id: VC.id, text: 'hacked' }, bob).error.code === 'forbidden', 'variation comments cannot be edited into something else');

// ---------- ratings, comments, photos, saves on recipes
const rate = call('rating.set', { targetType: 'recipe', targetId: id, overall: 5, details: { taste: 5, ease: 3 }, clientId: cid() }, bob);
assert(rate.ok && rate.data.tables.Ratings[0].details.ease === 3, 'recipe rating with taste and ease');
assert(call('rating.set', { targetType: 'recipe', targetId: id, overall: 4, details: { food: 4 }, clientId: cid() }, bob).error.code === 'invalid_input', 'restaurant criteria refused on recipes');
assert(call('rating.set', { targetType: 'recipe', targetId: id, overall: 4, diets: { vegan: 4 }, clientId: cid() }, bob).error.code === 'invalid_input', 'diet ratings refused on recipes');
assert(call('comment.create', { targetType: 'recipe', targetId: id, text: 'Lecker!', clientId: cid() }, bob).ok, 'comment on a recipe');
assert(call('photo.add', { targetType: 'recipe', targetId: id, image: jpeg(800, 600), clientId: cid() }, bob).ok, 'photo of a recipe');
assert(call('save.set', { targetType: 'recipe', targetId: id, saved: true }, bob).data.saved[0] === `recipe:${id}`, 'recipe saved for later');
assert(call('comment.create', { targetType: 'recipe', targetId: 'nope', text: 'x', clientId: cid() }, bob).error.code === 'not_found', 'comment on a missing recipe');

// ---------- delete
assert(call('recipe.delete', { id: v.data.id }, ann).error.code === 'forbidden', 'others cannot delete');
const del = call('recipe.delete', { id: v.data.id }, bob);
assert(del.ok && del.data.tables.Recipes[0].deleted === true, 'author deletes the variation');
assert(del.data.tables.RecipeVersions.every((x) => x.deleted) && del.data.tables.Comments[0].id === VC.id && del.data.tables.Comments[0].deleted, 'its versions and its variation comment go too');
assert(call('recipe.update', { id: v.data.id, baseVersion: 1, clientId: cid(), recipe: recipe(), data: data() }, bob).error.code === 'not_found', 'deleted recipes cannot be edited');
assert(call('recipe.delete', { id }, admin).ok, 'admin deletes any recipe');

// ---------- members' own foods
const food = { name: 'Sojadrink, angereichert', nutrients: { kcal: 39, protein: 3.3, fat: 1.8, carbs: 2.5, b12: 0.38, calcium: 120, salt: 0.1 }, portions: { cup: 250 }, gml: 1.03, diet: 'VEGLH' };
const badFood = (f, msg) => assert(call('food.create', { clientId: cid(), lang: 'de', food: { ...food, ...f } }, ann).error?.code === 'invalid_input', msg);
badFood({ name: '' }, 'food name required');
badFood({ nutrients: { protein: 3 } }, 'energy required');
badFood({ nutrients: { kcal: 40, magic: 1 } }, 'unknown nutrient refused');
badFood({ nutrients: { kcal: -1 } }, 'negative value refused');
badFood({ portions: { bucket: 5 } }, 'unknown portion refused');
badFood({ gml: 9 }, 'odd density refused');
badFood({ diet: 'VV' }, 'repeated diet letters refused');
badFood({ diet: '<b>' }, 'unknown diet letters refused');
const fc = cid();
const f1 = call('food.create', { clientId: fc, lang: 'de', food }, ann);
assert(f1.ok && f1.data.id === 'f' + fc.slice(0, 16), 'food created');
const F = f1.data.tables.CustomFoods[0];
assert(F.name.de === 'Sojadrink, angereichert' && F.nutrients.b12 === 0.38 && F.portions.cup === 250 && F.gml === 1.03 && F.diet === 'VEGLH', 'food values stored');
assert(call('food.update', { id: F.id, lang: 'de', food: { ...food, nutrients: { kcal: 40 } } }, bob).error.code === 'forbidden', 'others cannot change a food');
const f2 = call('food.update', { id: F.id, lang: 'de', food: { ...food, portions: undefined, nutrients: { ...food.nutrients, kcal: 41 } } }, ann);
assert(f2.ok && f2.data.tables.CustomFoods[0].nutrients.kcal === 41 && !f2.data.tables.CustomFoods[0].portions, 'own food updated, removed portions cleared');
const r3 = rev();
assert(call('food.update', { id: F.id, lang: 'de', food: { ...food, portions: undefined, nutrients: { ...food.nutrients, kcal: 41 } } }, ann).ok && rev() === r3, 'unchanged food adds no revision');
const withFood = call('recipe.create', { clientId: cid(), lang: 'de', recipe: recipe(), data: data({ groups: [{ items: [{ name: 'Sojadrink', amount: 250, unit: 'ml', food: F.id }] }] }) }, ann);
assert(withFood.ok, 'recipes may use a member’s food');
assert(call('food.delete', { id: F.id }, ann).data.tables.CustomFoods[0].deleted === true, 'own food deleted');

// ---------- drawn avatar
const annAvatar = { char: 3, tint: 1, face: 5, acc: 7, bg: 2 };
assert(call('profile.update', { avatar: { ...annAvatar, face: 40 } }, ann).error.code === 'invalid_input', 'avatar parts must be 0–31');
assert(call('profile.update', { avatar: { char: 1 } }, ann).error.code === 'invalid_input', 'all avatar parts required');
assert(call('profile.update', { avatar: '<svg onload=x>' }, ann).error.code === 'invalid_input', 'no markup as avatar');
const pic = call('profile.avatar', { image: jpeg(512, 512) }, ann);
assert(pic.ok && pic.data.me.avatarPhotoId, 'profile photo set');
const av = call('profile.update', { avatar: annAvatar }, ann);
assert(av.ok && JSON.stringify(av.data.me.avatar) === JSON.stringify(annAvatar) && av.data.me.avatarPhotoId === '', 'drawn avatar replaces the photo');
assert(av.data.photos?.[0]?.deleted === true, 'old profile photo retired');
const pub = delta(0).tables.Users.find((u) => u.id === annId);
assert(JSON.stringify(pub.avatar) === JSON.stringify(annAvatar) && !pub.email, 'avatar is public, email is not');
const r4 = rev();
assert(call('profile.update', { avatar: annAvatar }, ann).ok && rev() === r4, 'same avatar again changes nothing');
const pic2 = call('profile.avatar', { image: jpeg(512, 512) }, ann);
assert(pic2.ok && pic2.data.me.avatar === null && pic2.data.me.avatarPhotoId, 'a new photo replaces the drawn avatar');
assert(call('profile.update', { avatar: null }, ann).ok, 'clearing an empty avatar is fine');

console.log('all recipe checks passed');
