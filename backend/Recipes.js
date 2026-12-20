/**
 * MolEats backend – recipes, their versions and variations.
 *
 * A recipe is one Recipes row (title, description, tags, diet flags, current version number …) plus one
 * RecipeVersions row per saved version with the content: servings, times, ingredient groups, steps.
 * Only the author (and the admin) edits a recipe; every save adds a version, so the history stays.
 * Other members make their own version instead: a new recipe with parentId/parentVersion. The original
 * gets an automatic "variation" comment; the app shows what changed by comparing the two versions,
 * so the text can't be faked and later edits of the original don't change it.
 */

var RECIPES_PER_USER_PER_DAY = 20;
var RECIPE_COURSES = ['breakfast', 'starter', 'main', 'side', 'dessert', 'snack', 'drink', 'basic'];
var RECIPE_UNITS = ['g', 'kg', 'ml', 'l', 'tsp', 'tbsp', 'cup', 'pinch', 'piece', 'clove', 'slice', 'can', 'bunch',
  'stalk', 'leaf', 'sprig', 'handful', 'pack'];
var RECIPE_DIET_FLAGS = ['yes', 'no', 'on_request'];
var FOOD_REF = /^(u\d{1,9}|f[0-9a-f]{12,16})$/; // catalog food ("u" + USDA id) or a member's food (CustomFoods id)
var MAX_RECIPE_DATA_CHARS = 45000;              // a sheet cell holds 50,000 characters

/** Editable recipe fields → cleaner (stored value, or undefined to leave empty). */
var RECIPE_FIELDS = {
  title: function (v, lang) { return cleanLText_(v, 'Title', 120, lang); },
  description: function (v, lang) { return cleanLText_(v, 'Description', 1000, lang, true); },
  conceptKey: function (v) { return cleanWikiTitle_(v) || undefined; },
  cuisines: function (v) { return cleanKeys_(v, 'Cuisines', 3); },
  tags: function (v) { return cleanKeys_(v, 'Tags', 10); },
  course: function (v) {
    if (v == null || v === '') return undefined;
    if (RECIPE_COURSES.indexOf(v) === -1) throw apiError_('invalid_input', 'Unknown course.');
    return v;
  },
  diet: function (v) {
    if (v == null || v === '') return undefined;
    if (typeof v !== 'object' || Array.isArray(v)) throw apiError_('invalid_input', 'Diet flags: invalid.');
    var out = {};
    Object.keys(v).forEach(function (k) {
      if (DIETS.indexOf(k) === -1) throw apiError_('invalid_input', 'Unknown diet ' + k + '.');
      if (v[k] == null || v[k] === '' || v[k] === 'unknown') return;
      if (RECIPE_DIET_FLAGS.indexOf(v[k]) === -1) throw apiError_('invalid_input', 'Invalid diet flag.');
      out[k] = v[k];
    });
    return Object.keys(out).length ? out : undefined;
  },
  sourceUrl: function (v) {
    if (v == null || v === '') return undefined;
    var u = cleanWebUrl_(v);
    if (!u || u.length > 300) throw apiError_('invalid_input', 'The source must be a web address (https://…).');
    return u;
  },
  /** Picture of the dish concept's Wikipedia article, found by the app. */
  image: function (v) {
    var s = typeof v === 'string' ? v.trim() : '';
    return s && s.length <= 400 && /^https:\/\/upload\.wikimedia\.org\/[^\s"'<>\\]+$/.test(s) ? s : undefined;
  }
};

/**
 * {clientId, lang, recipe: {title, …}, data: {servings, prepMin?, cookMin?, groups, steps}, changeNote?,
 *  variation?: {parentId, parentVersion, note?}} → the new recipe id.
 */
function actionRecipeCreate_(args, ctx) {
  var user = requireUser_(ctx);
  var clientId = cleanClientId_(args.clientId);
  var fields = cleanRecipeFields_(args.recipe, args.lang);
  var data = cleanRecipeData_(args.data, args.lang);
  var note = cleanLText_(args.changeNote, 'Change note', 300, args.lang);
  var v = args.variation && typeof args.variation === 'object' ? args.variation : null;
  var variationNote = v ? cleanText_(v.note == null ? '' : v.note, 'Note', { max: 300 }) : '';
  var title = fields.title.en || fields.title.de;
  var id = slugify_(title).slice(0, 30).replace(/-+$/, '') + '-' + clientId.slice(0, 6);

  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var again = snapFind_(snap, 'Recipes', id);
    if (again && again.createdBy === user.id) return NO_WRITE_; // retried request
    if (again) throw apiError_('invalid_input', 'Duplicate request id.');
    if (recentByUser_(snap, 'Recipes', user.id, 864e5) >= RECIPES_PER_USER_PER_DAY) {
      throw apiError_('rate_limited', 'That’s a lot of recipes for one day. Please continue tomorrow.');
    }
    var parent = null;
    var parentVersion = 0;
    if (v) {
      parent = liveRow_(snap, 'Recipes', v.parentId, 'Recipe');
      parentVersion = intInRange_(v.parentVersion, 1, 100000, 'Version');
      if (!recipeVersion_(snap, parent.id, parentVersion)) throw apiError_('not_found', 'That version of the recipe was not found.');
    }
    var now = nowIso_();
    var stamp = function (o) {
      o.rev = rev; o.createdAt = now; o.createdBy = user.id; o.updatedAt = now; o.updatedBy = user.id; o.deleted = false;
      return o;
    };
    var row = stamp(recipeRow_({ id: id, lang: cleanLang_(args.lang), version: 1 }, fields, data));
    if (parent) {
      row.parentId = parent.id;
      row.parentVersion = parentVersion;
    }
    var version = stamp({ id: 'v' + clientId, recipeId: id, version: 1, data: data });
    if (note) version.changeNote = note;
    appendRows_('Recipes', [row]);
    appendRows_('RecipeVersions', [version]);
    var written = { Recipes: [row], RecipeVersions: [version] };
    if (parent) {
      var comment = stamp({
        id: 'c' + clientId, targetType: 'recipe', targetId: parent.id, kind: 'variation', text: variationNote,
        data: { recipeId: id, version: parentVersion }
      });
      appendRows_('Comments', [comment]);
      written.Comments = [comment];
    }
    return written;
  });
  if (res.noWrite) res.written = {}; // the device gets the rows with its next sync
  return writeResult_(res, { id: id });
}

/** {id, baseVersion, clientId, lang, recipe, data, changeNote?} – author or admin; adds a version. */
function actionRecipeUpdate_(args, ctx) {
  var user = requireUser_(ctx);
  var clientId = cleanClientId_(args.clientId);
  var fields = cleanRecipeFields_(args.recipe, args.lang);
  var data = cleanRecipeData_(args.data, args.lang);
  var note = cleanLText_(args.changeNote, 'Change note', 300, args.lang);
  var versionId = 'v' + clientId;

  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var again = snapFind_(snap, 'RecipeVersions', versionId);
    if (again && again.createdBy === user.id) return NO_WRITE_; // retried request
    if (again) throw apiError_('invalid_input', 'Duplicate request id.');
    var cur = liveRow_(snap, 'Recipes', args.id, 'Recipe');
    if (!canModerate_(user, cur)) throw apiError_('forbidden', 'Only the author can edit this recipe. Make your own version instead.');
    if (Number(args.baseVersion) !== cur.version) {
      throw apiError_('conflict', 'The recipe was changed in the meantime. Reload it and edit again.', { version: cur.version });
    }
    var latest = recipeVersion_(snap, cur.id, cur.version);
    var next = recipeRow_({ id: cur.id }, fields, data);
    var same = function (a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); };
    var patch = { id: cur.id };
    Object.keys(RECIPE_FIELDS).concat(['servings', 'prepMin', 'cookMin']).forEach(function (k) {
      if (!same(cur[k], next[k])) patch[k] = next[k] === undefined ? '' : next[k];
    });
    var dataChanged = !latest || !same(latest.data, data);
    if (!dataChanged && Object.keys(patch).length === 1) return NO_WRITE_;
    var now = nowIso_();
    patch.version = cur.version + 1;
    patch.rev = rev;
    patch.updatedAt = now;
    patch.updatedBy = user.id;
    var version = {
      id: versionId, rev: rev, recipeId: cur.id, version: patch.version, data: data,
      createdAt: now, createdBy: user.id, updatedAt: now, updatedBy: user.id, deleted: false
    };
    if (note) version.changeNote = note;
    var rows = updateRows_('Recipes', [patch]);
    appendRows_('RecipeVersions', [version]);
    return { Recipes: rows, RecipeVersions: [version] };
  });
  if (res.noWrite) res.written = {};
  return writeResult_(res, { id: args.id });
}

/** {id} – author or admin. The recipe, its versions and its "variation" comment are hidden; variations of it stay. */
function actionRecipeDelete_(args, ctx) {
  var user = requireUser_(ctx);
  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var cur = liveRow_(snap, 'Recipes', args.id, 'Recipe');
    if (!canModerate_(user, cur)) throw apiError_('forbidden', 'You can only delete your own recipes.');
    var now = nowIso_();
    var gone = function (r) { return { id: r.id, rev: rev, deleted: true, updatedAt: now, updatedBy: user.id }; };
    var written = { Recipes: updateRows_('Recipes', [gone(cur)]) };
    var versions = snapRows_(snap, 'RecipeVersions').filter(function (r) { return !r.deleted && r.recipeId === cur.id; });
    if (versions.length) written.RecipeVersions = updateRows_('RecipeVersions', versions.map(gone));
    var comments = snapRows_(snap, 'Comments').filter(function (c) {
      return !c.deleted && c.kind === 'variation' && c.data && c.data.recipeId === cur.id;
    });
    if (comments.length) written.Comments = updateRows_('Comments', comments.map(gone));
    return written;
  });
  return writeResult_(res);
}

/* ---------- validation ---------- */

function cleanRecipeFields_(src, lang) {
  src = src && typeof src === 'object' ? src : {};
  var out = {};
  Object.keys(RECIPE_FIELDS).forEach(function (k) {
    var v = RECIPE_FIELDS[k](src[k], lang);
    if (v !== undefined) out[k] = v;
  });
  if (!out.title) throw apiError_('invalid_input', 'The recipe needs a title.');
  return out;
}

/** The Recipes row: fields plus servings and times from the version data (for lists and filters). */
function recipeRow_(row, fields, data) {
  Object.keys(fields).forEach(function (k) { row[k] = fields[k]; });
  row.servings = data.servings;
  if (data.prepMin != null) row.prepMin = data.prepMin;
  if (data.cookMin != null) row.cookMin = data.cookMin;
  return row;
}

/**
 * Version content: {servings, prepMin?, cookMin?, groups: [{title?, items: [{name, amount?, unit?, note?, food?,
 * grams?, wiki?}]}], steps: [text]}. Texts are {de?, en?}; a plain string is stored in the writer's language.
 */
function cleanRecipeData_(d, lang) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw apiError_('invalid_input', 'Recipe content missing.');
  var out = { servings: intInRange_(d.servings, 1, 100, 'Servings') };
  ['prepMin', 'cookMin'].forEach(function (k) {
    if (d[k] != null && d[k] !== '') out[k] = intInRange_(d[k], 0, 10080, k === 'prepMin' ? 'Preparation time' : 'Cooking time');
  });
  if (!Array.isArray(d.groups) || !d.groups.length || d.groups.length > 12) throw apiError_('invalid_input', 'Ingredients: 1–12 groups.');
  var count = 0;
  out.groups = d.groups.map(function (g, gi) {
    if (!g || typeof g !== 'object' || !Array.isArray(g.items)) throw apiError_('invalid_input', 'Ingredient group ' + (gi + 1) + ': invalid.');
    var group = {};
    var title = cleanLText_(g.title, 'Group title', 80, lang);
    if (title) group.title = title;
    group.items = g.items.map(function (x, i) { return cleanIngredient_(x, 'Ingredient ' + (count + i + 1), lang); });
    count += group.items.length;
    return group;
  }).filter(function (g) { return g.items.length; });
  if (!count) throw apiError_('invalid_input', 'The recipe needs at least one ingredient.');
  if (count > 100) throw apiError_('invalid_input', 'At most 100 ingredients.');
  if (!Array.isArray(d.steps) || d.steps.length > 50) throw apiError_('invalid_input', 'At most 50 steps.');
  out.steps = d.steps.map(function (s, i) { return cleanLText_(s, 'Step ' + (i + 1), 2000, lang, true); }).filter(Boolean);
  if (!out.steps.length) throw apiError_('invalid_input', 'The recipe needs at least one step.');
  if (JSON.stringify(out).length > MAX_RECIPE_DATA_CHARS) throw apiError_('invalid_input', 'The recipe is too long.');
  return out;
}

function cleanIngredient_(x, label, lang) {
  if (!x || typeof x !== 'object') throw apiError_('invalid_input', label + ': invalid.');
  var item = { name: cleanLText_(x.name, label, 100, lang) };
  if (!item.name) throw apiError_('invalid_input', label + ': name missing.');
  if (x.amount != null && x.amount !== '') item.amount = positive_(x.amount, label + ' amount');
  if (x.unit != null && x.unit !== '') {
    if (RECIPE_UNITS.indexOf(x.unit) === -1) throw apiError_('invalid_input', label + ': unknown unit.');
    item.unit = x.unit;
  }
  var note = cleanLText_(x.note, label + ' note', 150, lang);
  if (note) item.note = note;
  if (x.food != null && x.food !== '') {
    if (typeof x.food !== 'string' || !FOOD_REF.test(x.food)) throw apiError_('invalid_input', label + ': unknown food.');
    item.food = x.food;
  }
  if (x.grams != null && x.grams !== '') item.grams = positive_(x.grams, label + ' grams');
  var wiki = cleanWikiTitle_(x.wiki);
  if (wiki) item.wiki = wiki;
  return item;
}

/** A number > 0 and ≤ 100,000, rounded to 3 decimals. */
function positive_(v, field) {
  var n = Number(v);
  if (!isFinite(n) || n <= 0 || n > 100000) throw apiError_('invalid_input', field + ': invalid number.');
  return Math.round(n * 1000) / 1000;
}

/** {de?, en?}, or a string stored in the writer's language; undefined when empty. */
function cleanLText_(v, field, max, lang, multiline) {
  if (v == null || v === '') return undefined;
  var out = {};
  if (typeof v === 'object' && !Array.isArray(v)) {
    ['de', 'en'].forEach(function (l) {
      var t = cleanText_(v[l] == null ? '' : String(v[l]), field, { max: max, multiline: !!multiline });
      if (t) out[l] = t;
    });
  } else if (typeof v === 'string') {
    var s = cleanText_(v, field, { max: max, multiline: !!multiline });
    if (s) out[cleanLang_(lang)] = s;
  } else {
    throw apiError_('invalid_input', field + ': invalid.');
  }
  return Object.keys(out).length ? out : undefined;
}

function recipeVersion_(snap, recipeId, version) {
  return snapRows_(snap, 'RecipeVersions').filter(function (r) {
    return !r.deleted && r.recipeId === recipeId && r.version === version;
  })[0] || null;
}
