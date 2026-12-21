/**
 * MolEats backend – menus and dishes.
 *
 * An import replaces a restaurant's current menu: one new Menus row and new Dishes rows. The previous
 * dishes are hidden (kept in the sheet as the old version), so devices only sync the current menu.
 *
 * A dish keeps its identity across menu versions through its key (from the original name). Ratings,
 * comments and photos of a dish target "<placeId>.<key>", so they carry over to the next menu
 * version when the dish keeps its name.
 *
 * Price changes: a dish whose price differs from the same dish (key) in the menu it replaces gets
 * prevPrice (the old price) and prevAt (that menu's month, "2026-03"). With an unchanged price the
 * last change is carried over. Set by the server only.
 */

var MAX_DISHES = 300;
var MENU_IMPORTS_PER_USER_PER_DAY = 20;
var COURSES = ['starter', 'main', 'side', 'dessert', 'drink'];
var DIET_FLAGS = ['yes', 'no', 'on_request', 'unknown'];
var MENU_METHODS = ['photo', 'web', 'manual'];
var PRICE_LEVEL_EUR = [10, 20, 30]; // median main course: under 10 € → 1, under 20 € → 2, under 30 € → 3, else 4
var DISH_REF = /^([a-z0-9-]{1,80})\.([a-z0-9-]{1,60})$/;

/** {placeId, clientId, menu: {method, currency, menuDate?, sources?, priceLevel?}, dishes: [...]} */
function actionMenuImport_(args, ctx) {
  var user = requireUser_(ctx);
  var clientId = cleanClientId_(args.clientId);
  var m = args.menu && typeof args.menu === 'object' ? args.menu : {};
  if (MENU_METHODS.indexOf(m.method) === -1) throw apiError_('invalid_input', 'Unknown import method.');
  var currency = String(m.currency || '').trim().toUpperCase();
  if (!/^[A-Z]{3}$/.test(currency)) throw apiError_('invalid_input', 'Currency must be a three-letter code such as EUR.');
  var menuDate = cleanMenuDate_(m.menuDate);
  var sources = cleanSources_(m.sources);
  var estimate = m.priceLevel == null || m.priceLevel === '' ? undefined : intInRange_(m.priceLevel, 1, 4, 'Price level');
  if (!Array.isArray(args.dishes) || !args.dishes.length) throw apiError_('invalid_input', 'The menu has no dishes.');
  if (args.dishes.length > MAX_DISHES) throw apiError_('invalid_input', 'At most ' + MAX_DISHES + ' dishes per menu.');
  var keys = {};
  var dishes = args.dishes.map(function (d, i) { return cleanDish_(d, i, keys); });
  var menuId = 'm' + clientId;

  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var again = snapFind_(snap, 'Menus', menuId);
    if (again && again.createdBy === user.id) return NO_WRITE_; // retried request
    if (again) throw apiError_('invalid_input', 'Duplicate request id.');
    var place = liveTarget_(snap, 'place', args.placeId, ['place']);
    if (recentByUser_(snap, 'Menus', user.id, 864e5) >= MENU_IMPORTS_PER_USER_PER_DAY) {
      throw apiError_('rate_limited', 'That’s a lot of menus for one day. Please continue tomorrow.');
    }
    var now = nowIso_();
    var stamp = function (o) {
      o.rev = rev; o.createdAt = now; o.createdBy = user.id; o.updatedAt = now; o.updatedBy = user.id; o.deleted = false;
      return o;
    };
    var menu = stamp({ id: menuId, placeId: place.id, method: m.method, currency: currency });
    if (menuDate) menu.menuDate = menuDate;
    if (sources.length) menu.sources = sources;
    var rows = dishes.map(function (d, i) {
      var row = { id: 'd' + clientId.slice(0, 12) + '-' + i.toString(36), placeId: place.id, menuId: menuId };
      Object.keys(d).forEach(function (k) { row[k] = d[k]; });
      return stamp(row);
    });
    var current = snapRows_(snap, 'Dishes').filter(function (o) { return !o.deleted && o.placeId === place.id; });
    markPriceChanges_(snap, rows, current, currency);
    var hide = current.map(function (o) { return { id: o.id, rev: rev, deleted: true, updatedAt: now, updatedBy: user.id }; });

    var patch = { id: place.id, rev: rev, currentMenuId: menuId, updatedAt: now, updatedBy: user.id };
    var history = [historyRow_(rev, 'place', place.id, 'menu', place.currentMenuId ? { menuId: place.currentMenuId } : null,
      { menuId: menuId, dishes: rows.length, method: m.method }, user, now)];
    var level = currency === 'EUR' ? (priceLevelFromDishes_(rows) || estimate) : estimate;
    if (level) {
      patch.priceLevel = level;
      patch.priceSource = 'menu';
      patch.priceUpdatedAt = menuDate ? new Date(menuDate).toISOString() : now;
      if (level !== place.priceLevel) history.push(historyRow_(rev, 'place', place.id, 'priceLevel', place.priceLevel, level, user, now));
    }

    appendRows_('Menus', [menu]);
    appendRows_('Dishes', rows);
    var hidden = updateRows_('Dishes', hide);
    var places = updateRows_('Places', [patch]);
    appendRows_('History', history);
    return { Menus: [menu], Dishes: rows.concat(hidden), Places: places, History: history };
  });
  if (res.noWrite) res.written = {}; // the device gets the rows with its next sync
  return writeResult_(res, { id: menuId });
}

/** Sets prevPrice/prevAt on the new dish rows from the dishes they replace (same key, same currency). */
function markPriceChanges_(snap, rows, current, currency) {
  var byKey = {};
  current.forEach(function (o) { if (o.key) byKey[o.key] = o; });
  var menus = {};
  rows.forEach(function (row) {
    var o = byKey[row.key];
    if (!o || typeof row.price !== 'number' || typeof o.price !== 'number') return;
    var menu = menus[o.menuId] || (menus[o.menuId] = snapFind_(snap, 'Menus', o.menuId) || {});
    if (menu.currency && menu.currency !== currency) return;
    if (o.price !== row.price) {
      row.prevPrice = o.price;
      var date = String(menu.menuDate || '');
      row.prevAt = date.length >= 7 ? date.slice(0, 7) : String(menu.createdAt || o.createdAt || '').slice(0, 7);
      if (!/^\d{4}-\d{2}$/.test(row.prevAt)) delete row.prevAt;
    } else if (typeof o.prevPrice === 'number') {
      row.prevPrice = o.prevPrice;
      if (o.prevAt) row.prevAt = o.prevAt;
    }
  });
}

/** One dish from the import → stored fields. `keys` collects keys already used in this menu. */
function cleanDish_(d, i, keys) {
  if (!d || typeof d !== 'object') throw apiError_('invalid_input', 'Dish ' + (i + 1) + ': invalid.');
  var label = 'Dish ' + (i + 1);
  var out = { nameOrig: cleanText_(d.nameOrig, label + ' name', { min: 1, max: 120 }) };
  var name = cleanBilingual_(d.name, label + ' name', 120);
  if (name) out.name = name;
  var description = cleanBilingual_(d.description, label + ' description', 500);
  if (description) out.description = description;
  var section = cleanBilingual_(d.section, label + ' section', 80, true);
  if (section) out.section = section;
  out.course = COURSES.indexOf(d.course) !== -1 ? d.course : 'main';
  if (d.price !== null && d.price !== undefined && d.price !== '') {
    var p = Number(d.price);
    if (!isFinite(p) || p < 0 || p > 1e6) throw apiError_('invalid_input', label + ': invalid price.');
    out.price = Math.round(p * 100) / 100;
  }
  if (d.diet != null) {
    if (typeof d.diet !== 'object' || Array.isArray(d.diet)) throw apiError_('invalid_input', label + ': invalid diet flags.');
    var diet = {};
    Object.keys(d.diet).forEach(function (k) {
      if (DIETS.indexOf(k) === -1) throw apiError_('invalid_input', label + ': unknown diet ' + k + '.');
      if (DIET_FLAGS.indexOf(d.diet[k]) === -1) throw apiError_('invalid_input', label + ': invalid diet flag.');
      if (d.diet[k] !== 'unknown') diet[k] = d.diet[k];
    });
    if (Object.keys(diet).length) out.diet = diet;
  }
  if (d.ingredients != null) {
    if (!Array.isArray(d.ingredients) || d.ingredients.length > 40) throw apiError_('invalid_input', label + ': at most 40 ingredients.');
    var ingredients = d.ingredients.map(function (x) {
      var item = cleanBilingual_(x, label + ' ingredient', 80) || {};
      var wiki = cleanWikiTitle_(x && x.wiki);
      if (wiki) item.wiki = wiki;
      return item;
    }).filter(function (x) { return x.de || x.en; });
    if (ingredients.length) out.ingredients = ingredients;
  }
  var concept = cleanWikiTitle_(d.conceptKey);
  if (concept) out.conceptKey = concept;
  // Picture of the dish's Wikipedia article, found by the app when the menu was checked.
  var image = typeof d.image === 'string' ? d.image.trim() : '';
  if (image && image.length <= 400 && /^https:\/\/upload\.wikimedia\.org\/[^\s"'<>\\]+$/.test(image)) out.image = image;

  var base = dishSlug_(out.nameOrig) || dishSlug_((name && (name.en || name.de)) || '') || 'dish';
  var key = base;
  for (var n = 2; keys[key]; n++) key = base + '-' + n;
  keys[key] = true;
  out.key = key;
  return out;
}

/** Latin-letter slug of a name, '' if it has none (e.g. a name in Thai script). */
function dishSlug_(s) {
  return /[a-z0-9]/i.test(String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '')) ? slugify_(s) : '';
}

/** {de?, en?} (and {orig?} for sections) with limited length, or undefined. A plain string counts as both. */
function cleanBilingual_(v, field, max, withOrig) {
  if (v == null || v === '') return undefined;
  if (typeof v === 'string') v = { de: v, en: v };
  if (typeof v !== 'object' || Array.isArray(v)) throw apiError_('invalid_input', field + ': invalid.');
  var out = {};
  (withOrig ? ['orig', 'de', 'en'] : ['de', 'en']).forEach(function (k) {
    var s = cleanText_(v[k] == null ? '' : String(v[k]), field, { max: max, multiline: max > 200 });
    if (s) out[k] = s;
  });
  return Object.keys(out).length ? out : undefined;
}

/** English Wikipedia article title, e.g. "Green papaya salad". */
function cleanWikiTitle_(v) {
  if (typeof v !== 'string') return '';
  var s = v.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();
  if (!s || s.length > 120 || /[#<>\[\]{}|\u0000-\u001f]/.test(s)) return '';
  return s;
}

/** "2026", "2026-11" or "2026-11-02", not later than tomorrow; '' if missing or invalid. */
function cleanMenuDate_(v) {
  var s = String(v || '').trim();
  if (!/^\d{4}(-(0[1-9]|1[0-2])(-(0[1-9]|[12]\d|3[01]))?)?$/.test(s)) return '';
  var t = Date.parse(s.length === 4 ? s + '-01-01' : s);
  if (!isFinite(t) || t > Date.now() + 864e5 || t < Date.parse('2000-01-01')) return '';
  return s;
}

/** Where the menu came from: up to 10 × {url?, date?, note?}. */
function cleanSources_(v) {
  if (!Array.isArray(v)) return [];
  return v.slice(0, 10).map(function (s) {
    if (!s || typeof s !== 'object') return null;
    var out = {};
    var url = cleanWebUrl_(s.url);
    if (url && url.length <= 300) out.url = url;
    var date = cleanMenuDate_(s.date);
    if (date) out.date = date;
    var note = cleanText_(s.note == null ? '' : String(s.note), 'Source note', { max: 200 });
    if (note) out.note = note;
    return Object.keys(out).length ? out : null;
  }).filter(Boolean);
}

/** Price level from the median main-course price in euros (or all food if fewer than 3 mains have prices). */
function priceLevelFromDishes_(rows) {
  var priced = function (course) {
    return rows.filter(function (r) { return r.price > 0 && (course ? r.course === course : r.course !== 'drink'); })
      .map(function (r) { return r.price; }).sort(function (a, b) { return a - b; });
  };
  var prices = priced('main');
  if (prices.length < 3) prices = priced(null);
  if (prices.length < 3) return 0;
  var mid = prices.length >> 1;
  var median = prices.length % 2 ? prices[mid] : (prices[mid - 1] + prices[mid]) / 2;
  for (var i = 0; i < PRICE_LEVEL_EUR.length; i++) if (median < PRICE_LEVEL_EUR[i]) return i + 1;
  return 4;
}

/** The live dish behind "<placeId>.<key>". */
function liveDish_(snap, ref) {
  var m = typeof ref === 'string' ? DISH_REF.exec(ref) : null;
  var dish = m && snapRows_(snap, 'Dishes').filter(function (r) { return !r.deleted && r.placeId === m[1] && r.key === m[2]; })[0];
  if (!dish) throw apiError_('not_found', 'Dish not found.');
  return dish;
}
