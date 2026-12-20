/**
 * MolEats backend – members' own foods for the nutrition table (CustomFoods), e.g. a fortified soy milk
 * with the values from its package label. The common ingredients come from a static catalog in the app.
 */

var FOODS_PER_USER_PER_DAY = 30;
/** Per 100 g; same keys and units as the app's catalog (frontend/public/nutrition/foods.json). */
var FOOD_NUTRIENTS = ['kcal', 'protein', 'fat', 'satFat', 'monoFat', 'polyFat', 'carbs', 'sugars', 'fibre', 'salt', 'chol',
  'b12', 'iron', 'vitA', 'vitD', 'vitE', 'vitK', 'vitC', 'b1', 'b2', 'b3', 'b6', 'folate', 'calcium', 'magnesium', 'zinc',
  'potassium', 'phosphorus', 'selenium', 'ala', 'epa', 'dha', 'la'];
var FOOD_PORTIONS = ['piece', 'clove', 'slice', 'can', 'bunch', 'stalk', 'leaf', 'sprig', 'cup', 'tbsp', 'tsp', 'pack'];

/** {clientId, lang, food: {name, nutrients, portions?, gml?, diet?}} → the new food id. */
function actionFoodCreate_(args, ctx) {
  var user = requireUser_(ctx);
  var id = 'f' + cleanClientId_(args.clientId);
  var food = cleanFood_(args.food, args.lang);
  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var again = snapFind_(snap, 'CustomFoods', id);
    if (again && again.createdBy === user.id) return NO_WRITE_;
    if (again) throw apiError_('invalid_input', 'Duplicate request id.');
    if (recentByUser_(snap, 'CustomFoods', user.id, 864e5) >= FOODS_PER_USER_PER_DAY) {
      throw apiError_('rate_limited', 'That’s a lot of foods for one day. Please continue tomorrow.');
    }
    var now = nowIso_();
    var row = { id: id, rev: rev };
    Object.keys(food).forEach(function (k) { row[k] = food[k]; });
    row.createdAt = now;
    row.createdBy = user.id;
    row.updatedAt = now;
    row.updatedBy = user.id;
    row.deleted = false;
    appendRows_('CustomFoods', [row]);
    return { CustomFoods: [row] };
  });
  if (res.noWrite) res.written = { CustomFoods: [snapFind_(snapshotNow_(), 'CustomFoods', id)] };
  return writeResult_(res, { id: id });
}

/** {id, lang, food} – creator or admin. */
function actionFoodUpdate_(args, ctx) {
  var user = requireUser_(ctx);
  var food = cleanFood_(args.food, args.lang);
  var res = transact_(function (rev) {
    var cur = liveRow_(snapshotNow_(), 'CustomFoods', args.id, 'Food');
    if (!canModerate_(user, cur)) throw apiError_('forbidden', 'You can only change your own foods.');
    var patch = { id: cur.id };
    var changed = false;
    ['name', 'nutrients', 'portions', 'gml', 'diet'].forEach(function (k) {
      var next = food[k] === undefined ? '' : food[k];
      if (JSON.stringify(cur[k] === undefined ? '' : cur[k]) !== JSON.stringify(next)) {
        patch[k] = next;
        changed = true;
      }
    });
    if (!changed) return NO_WRITE_;
    patch.rev = rev;
    patch.updatedAt = nowIso_();
    patch.updatedBy = user.id;
    return { CustomFoods: updateRows_('CustomFoods', [patch]) };
  });
  return writeResult_(res);
}

/** {id} – creator or admin. Recipes that use it keep the name; the app shows it as not matched. */
function actionFoodDelete_(args, ctx) {
  var user = requireUser_(ctx);
  var res = transact_(function (rev) {
    var cur = liveRow_(snapshotNow_(), 'CustomFoods', args.id, 'Food');
    if (!canModerate_(user, cur)) throw apiError_('forbidden', 'You can only delete your own foods.');
    return { CustomFoods: updateRows_('CustomFoods', [{ id: cur.id, rev: rev, deleted: true, updatedAt: nowIso_(), updatedBy: user.id }]) };
  });
  return writeResult_(res);
}

function cleanFood_(src, lang) {
  src = src && typeof src === 'object' ? src : {};
  var out = { name: cleanLText_(src.name, 'Name', 80, lang) };
  if (!out.name) throw apiError_('invalid_input', 'The food needs a name.');
  var n = src.nutrients;
  if (!n || typeof n !== 'object' || Array.isArray(n)) throw apiError_('invalid_input', 'Nutrients missing.');
  var nutrients = {};
  Object.keys(n).forEach(function (k) {
    if (FOOD_NUTRIENTS.indexOf(k) === -1) throw apiError_('invalid_input', 'Unknown nutrient ' + k + '.');
    if (n[k] == null || n[k] === '') return;
    var v = Number(n[k]);
    if (!isFinite(v) || v < 0 || v > 100000) throw apiError_('invalid_input', 'Invalid value for ' + k + '.');
    nutrients[k] = Number(v.toPrecision(4));
  });
  if (nutrients.kcal == null) throw apiError_('invalid_input', 'Energy (kcal) is required.');
  out.nutrients = nutrients;
  if (src.portions != null && src.portions !== '') {
    if (typeof src.portions !== 'object' || Array.isArray(src.portions)) throw apiError_('invalid_input', 'Portions: invalid.');
    var portions = {};
    Object.keys(src.portions).forEach(function (k) {
      if (FOOD_PORTIONS.indexOf(k) === -1) throw apiError_('invalid_input', 'Unknown portion ' + k + '.');
      if (src.portions[k] == null || src.portions[k] === '') return;
      portions[k] = positive_(src.portions[k], 'Portion weight');
    });
    if (Object.keys(portions).length) out.portions = portions;
  }
  if (src.gml != null && src.gml !== '') {
    var g = Number(src.gml);
    if (!isFinite(g) || g < 0.1 || g > 3) throw apiError_('invalid_input', 'Density must be 0.1–3 g/ml.');
    out.gml = Math.round(g * 100) / 100;
  }
  if (src.diet != null && src.diet !== '') {
    var d = String(src.diet);
    if (!/^[VEGLHgh]{1,7}$/.test(d) || /(.).*\1/.test(d)) throw apiError_('invalid_input', 'Diet: invalid.');
    out.diet = d;
  }
  return out;
}
