/**
 * MolEats backend – grocery prices from receipts (and prices seen on the shelf).
 *
 * Shared with the group, without names:
 *  - Stores: chain and branch (address, postcode, city, country, currency)
 *  - Products: name {de,en}, brand, pack size, the food it is, aisle, and the receipt texts it was
 *    seen as per chain ("aliases": the app recognises the product on the next receipt)
 *  - Prices: store, product, day, price per pack (per kg when sold by weight), quantity, unit price,
 *    the regular price when it was on offer
 * Which receipt is whose stays on the member's devices: the author is kept only in private columns
 * (createdBy/createdAt, for limits and for deleting one's own receipt) and never leaves the server.
 * Members only. The tables form the "prices" scope (own revision counter and snapshot, see Db.js).
 * Receipts are read by the member's AI assistant; the app checks the answer and the member reviews it.
 */

var PRODUCT_UNITS = ['g', 'ml', 'piece'];
var AISLES = ['veg', 'fruit', 'bread', 'grains', 'legumes', 'dairy', 'meat', 'fish', 'nuts', 'spices', 'oils', 'sauces',
  'sweets', 'drinks', 'frozen', 'household', 'other'];
var PRICE_ID_RE = /^q[0-9a-f]{16}-\d{1,3}$/;
var PRODUCT_ALIASES_MAX = 40;

/** {since, epoch} → changes of the price tables, like sync. Members only. */
function actionPricesSync_(args, ctx) {
  requireUser_(ctx);
  return syncScope_(args, 'prices');
}

/**
 * {clientId, source: 'receipt'|'shelf', date: 'YYYY-MM-DD', store: {id} | {chain, branch?, address?, postcode?,
 *  city, country, currency}, items: [{product: {id} | {name {de,en}, brand?, size?, unit?, loose?, food?, aisle?},
 *  text?, price, qty?, regular?}]} → {ids (price rows, in item order), storeId, products (ids, in item order)}.
 * Price row ids are "q<clientId>-<n>", so a retried request writes nothing twice and the device can find
 * its receipt's rows again without the server knowing which receipt is whose.
 */
function actionPriceSubmit_(args, ctx) {
  var user = requireUser_(ctx);
  var cid = cleanClientId_(args.clientId);
  if (args.source !== 'receipt' && args.source !== 'shelf') throw apiError_('invalid_input', 'Unknown source.');
  var source = args.source;
  var date = cleanDay_(args.date);
  var storeIn = cleanStoreInput_(args.store);
  var items = Array.isArray(args.items) ? args.items : null;
  if (!items || !items.length || items.length > PRICE_ITEMS_MAX) {
    throw apiError_('invalid_input', 'A receipt has 1–' + PRICE_ITEMS_MAX + ' lines.');
  }
  var lines = items.map(cleanPriceItem_);
  var ids = lines.map(function (l, i) { return 'q' + cid + '-' + i; });

  var res = transact_(function (rev) {
    var snap = snapshotNow_('prices');
    var again = snapFind_(snap, 'Prices', ids[0]);
    if (again && again.createdBy === user.id) return NO_WRITE_; // retried request
    if (again) throw apiError_('invalid_input', 'Duplicate request id.');
    checkPriceLimits_(snap, user, lines.length);

    var now = nowIso_();
    var stamp = function (o) {
      o.rev = rev; o.createdAt = now; o.createdBy = user.id; o.updatedAt = now; o.updatedBy = user.id; o.deleted = false;
      return o;
    };
    var written = { Stores: [], Products: [], Prices: [] };

    var store = storeIn.id ? liveRow_(snap, 'Stores', storeIn.id, 'Store') : findStore_(snap, storeIn);
    if (!store) {
      store = stamp(storeIn);
      store.id = 'st' + cid;
      written.Stores.push(store);
    }
    var chain = slugify_(store.chain);

    var byKey = {};
    var aliasesOf = {}; // existing product id → its aliases plus this receipt's new ones
    var productRows = lines.map(function (l, i) {
      var p;
      if (l.product.id) {
        p = liveRow_(snap, 'Products', l.product.id, 'Product');
      } else {
        var key = productKey_(l.product);
        p = byKey[key] || findProduct_(snap, l.product);
        if (!p) {
          p = stamp(l.product);
          p.id = 'pd' + cid + '-' + i;
          p.aliases = [];
          written.Products.push(p);
        }
        byKey[key] = p;
      }
      if (l.text) {
        var isNew = written.Products.indexOf(p) !== -1;
        var list = isNew ? p.aliases : aliasesOf[p.id] || (p.aliases || []).slice();
        if (!list.some(function (x) { return x && x.c === chain && x.t === l.text; })) {
          list.push({ c: chain, t: l.text });
          if (list.length > PRODUCT_ALIASES_MAX) list.splice(0, list.length - PRODUCT_ALIASES_MAX);
          if (!isNew) aliasesOf[p.id] = list;
        }
      }
      return p;
    });

    lines.forEach(function (l, i) {
      var unit = unitPrice_(productRows[i], l.price);
      var row = { id: ids[i], storeId: store.id, productId: productRows[i].id, date: date, price: l.price, qty: l.qty,
        unitPrice: unit.unitPrice, per: unit.per, currency: store.currency, source: source };
      if (l.regular) row.regular = l.regular;
      written.Prices.push(stamp(row));
    });

    if (written.Stores.length) appendRows_('Stores', written.Stores);
    if (written.Products.length) appendRows_('Products', written.Products);
    var patches = Object.keys(aliasesOf).map(function (id) {
      return { id: id, rev: rev, aliases: aliasesOf[id], updatedAt: now, updatedBy: user.id };
    });
    if (patches.length) written.Products = written.Products.concat(updateRows_('Products', patches));
    appendRows_('Prices', written.Prices);
    return written;
  }, 'prices');

  var out = writeResult_(res, { ids: ids });
  if (!res.noWrite) {
    out.storeId = res.written.Prices[0].storeId;
    out.products = res.written.Prices.map(function (r) { return r.productId; });
  }
  return out;
}

/** {ids: [price row ids]} → deletes the prices (the member's own receipt or shelf prices; the admin: any). */
function actionPriceDelete_(args, ctx) {
  var user = requireUser_(ctx);
  var ids = Array.isArray(args.ids) ? args.ids : null;
  if (!ids || !ids.length || ids.length > PRICE_ITEMS_MAX) throw apiError_('invalid_input', 'Give 1–' + PRICE_ITEMS_MAX + ' prices.');
  ids.forEach(function (id) {
    if (typeof id !== 'string' || !PRICE_ID_RE.test(id)) throw apiError_('invalid_input', 'Unknown price.');
  });
  var res = transact_(function (rev) {
    var snap = snapshotNow_('prices');
    var now = nowIso_();
    var patches = [];
    ids.forEach(function (id) {
      var row = snapFind_(snap, 'Prices', id);
      if (!row) throw apiError_('not_found', 'Price not found.');
      if (!canModerate_(user, row)) throw apiError_('forbidden', 'Only your own prices can be deleted.');
      if (!row.deleted) patches.push({ id: id, rev: rev, deleted: true, updatedAt: now, updatedBy: user.id });
    });
    if (!patches.length) return NO_WRITE_;
    return { Prices: updateRows_('Prices', patches) };
  }, 'prices');
  return writeResult_(res);
}

/* ---------- checks ---------- */

function checkPriceLimits_(snap, user, adding) {
  var since = Date.now() - 864e5;
  var rows = 0;
  var submits = 0;
  snapRows_(snap, 'Prices').forEach(function (r) {
    if (r.createdBy !== user.id || !(Date.parse(r.createdAt) > since)) return;
    rows++;
    if (/-0$/.test(r.id)) submits++;
  });
  if (rows + adding > PRICE_ROWS_PER_USER_PER_DAY || submits >= PRICE_SUBMITS_PER_USER_PER_DAY) {
    throw apiError_('rate_limited', 'That’s a lot of prices for one day. Please continue tomorrow.');
  }
}

/** 'YYYY-MM-DD', a real day, not in the future (one day of slack for time zones) and at most PRICE_MAX_AGE_D old. */
function cleanDay_(v) {
  var s = typeof v === 'string' ? v : '';
  var m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  var t = m ? Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) : NaN;
  if (!m || new Date(t).toISOString().slice(0, 10) !== s) throw apiError_('invalid_input', 'Date: invalid.');
  if (t > Date.now() + 864e5 || t < Date.now() - PRICE_MAX_AGE_D * 864e5) throw apiError_('invalid_input', 'Date: out of range.');
  return s;
}

function cleanMoney_(v, field) {
  var n = typeof v === 'number' ? v : NaN;
  if (!isFinite(n) || n <= 0 || n > 100000) throw apiError_('invalid_input', field + ': invalid amount.');
  return Math.round(n * 1000) / 1000;
}

function cleanStoreInput_(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw apiError_('invalid_input', 'Store: missing.');
  if (v.id != null) {
    if (typeof v.id !== 'string' || !/^st[0-9a-f]{16}$/.test(v.id)) throw apiError_('invalid_input', 'Store: unknown.');
    return { id: v.id };
  }
  var out = { chain: cleanText_(v.chain, 'Chain', { min: 1, max: 40 }), city: cleanText_(v.city, 'City', { min: 1, max: 60 }) };
  var branch = cleanText_(v.branch == null ? '' : v.branch, 'Branch', { max: 80 });
  var address = cleanText_(v.address == null ? '' : v.address, 'Address', { max: 120 });
  var postcode = cleanText_(v.postcode == null ? '' : v.postcode, 'Postcode', { max: 12 });
  if (branch) out.branch = branch;
  if (address) out.address = address;
  if (postcode) out.postcode = postcode;
  var country = String(v.country || '');
  if (!/^[A-Z]{2}$/.test(country)) throw apiError_('invalid_input', 'Country: invalid.');
  var currency = String(v.currency || '');
  if (!/^[A-Z]{3}$/.test(currency)) throw apiError_('invalid_input', 'Currency: invalid.');
  out.country = country;
  out.currency = currency;
  return out;
}

function cleanPriceItem_(v) {
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw apiError_('invalid_input', 'Line: invalid.');
  var p = v.product;
  if (!p || typeof p !== 'object' || Array.isArray(p)) throw apiError_('invalid_input', 'Product: missing.');
  var product;
  if (p.id != null) {
    if (typeof p.id !== 'string' || !/^pd[0-9a-f]{16}-\d{1,3}$/.test(p.id)) throw apiError_('invalid_input', 'Product: unknown.');
    product = { id: p.id };
  } else {
    product = { name: cleanLText_(p.name, 'Product name', 80, 'en') };
    if (!product.name) throw apiError_('invalid_input', 'Product name: missing.');
    var brand = cleanText_(p.brand == null ? '' : p.brand, 'Brand', { max: 40 });
    if (brand) product.brand = brand;
    if (p.loose === true) {
      product.loose = true;
    } else if (p.size != null) {
      var size = typeof p.size === 'number' ? p.size : NaN;
      if (!isFinite(size) || size <= 0 || size > 100000) throw apiError_('invalid_input', 'Size: invalid.');
      if (PRODUCT_UNITS.indexOf(p.unit) === -1) throw apiError_('invalid_input', 'Unit: invalid.');
      product.size = Math.round(size * 1000) / 1000;
      product.unit = p.unit;
    }
    if (p.food != null && p.food !== '') {
      if (typeof p.food !== 'string' || !FOOD_REF.test(p.food)) throw apiError_('invalid_input', 'Food: unknown.');
      product.food = p.food;
    }
    if (p.aisle != null && p.aisle !== '') {
      if (AISLES.indexOf(p.aisle) === -1) throw apiError_('invalid_input', 'Aisle: unknown.');
      product.aisle = p.aisle;
    }
  }
  var out = { product: product, price: cleanMoney_(v.price, 'Price'), qty: 1 };
  if (v.qty != null) {
    var qty = typeof v.qty === 'number' ? v.qty : NaN;
    if (!isFinite(qty) || qty <= 0 || qty > 1000) throw apiError_('invalid_input', 'Quantity: invalid.');
    out.qty = Math.round(qty * 1000) / 1000;
  }
  if (v.regular != null && v.regular !== '') {
    out.regular = cleanMoney_(v.regular, 'Regular price');
    if (out.regular <= out.price) delete out.regular; // not an offer
  }
  var text = cleanText_(v.text == null ? '' : v.text, 'Receipt text', { max: 60 });
  if (text) out.text = normName_(text).slice(0, 60);
  return out;
}

/* ---------- matching ---------- */

/** Same chain and branch (address, else branch name) in the same city: an existing store. */
function findStore_(snap, s) {
  var place = normName_(s.address || s.branch || '');
  return snapRows_(snap, 'Stores').filter(function (r) {
    return !r.deleted && slugify_(r.chain) === slugify_(s.chain) && normName_(r.city) === normName_(s.city) &&
      r.country === s.country && normName_(r.address || r.branch || '') === place;
  })[0] || null;
}

function productKey_(p) {
  var n = p.name || {};
  return [normName_(p.brand), normName_(n.en || n.de), p.loose ? 'loose' : (p.size || '') + (p.unit || '')].join('|');
}

/** Same brand, pack (or loose) and name in either language: an existing product. */
function findProduct_(snap, p) {
  var n = p.name || {};
  var pack = p.loose ? 'loose' : (p.size || '') + (p.unit || '');
  return snapRows_(snap, 'Products').filter(function (r) {
    if (r.deleted || normName_(r.brand) !== normName_(p.brand)) return false;
    if ((r.loose ? 'loose' : (r.size || '') + (r.unit || '')) !== pack) return false;
    var rn = r.name || {};
    return (n.en && normName_(rn.en) === normName_(n.en)) || (n.de && normName_(rn.de) === normName_(n.de));
  })[0] || null;
}

function hasAlias_(p, chain, text) {
  return (p.aliases || []).some(function (a) { return a && a.c === chain && a.t === text; });
}

/** Price per kg / l / piece (per pack if the size is unknown). */
function unitPrice_(product, price) {
  var size = Number(product.size) || 0;
  var round = function (n) { return Math.round(n * 1000) / 1000; };
  if (product.loose) return { unitPrice: round(price), per: 'kg' };
  if (size > 0 && product.unit === 'g') return { unitPrice: round(price / size * 1000), per: 'kg' };
  if (size > 0 && product.unit === 'ml') return { unitPrice: round(price / size * 1000), per: 'l' };
  if (size > 0 && product.unit === 'piece') return { unitPrice: round(price / size), per: 'piece' };
  return { unitPrice: round(price), per: 'pack' };
}
