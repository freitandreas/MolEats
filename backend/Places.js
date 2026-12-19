/**
 * MolEats backend – restaurants: add, edit (every change logged in History), delete.
 * Any member may add and edit; deleting is for the admin, or the creator while nobody else contributed.
 */

/** Editable fields → cleaner. Each returns the stored value, or undefined to clear the field. */
var PLACE_FIELDS = {
  name: function (v) { return cleanText_(v, 'Name', { min: 1, max: 100 }); },
  cuisines: function (v) { return cleanKeys_(v, 'Cuisines', 6); },
  cuisineDetail: function (v) { return optText_(v, 'Cuisine detail', 80); },
  address: function (v) { return optText_(v, 'Address', 150); },
  postcode: function (v) { return optText_(v, 'Postcode', 12); },
  city: function (v) { return optText_(v, 'City', 80); },
  country: function (v) {
    var s = String(v || '').trim().toUpperCase();
    if (s && !/^[A-Z]{2}$/.test(s)) throw apiError_('invalid_input', 'Country must be a two-letter code.');
    return s || undefined;
  },
  website: function (v) {
    var s = optText_(v, 'Website', 300);
    if (s && !/^https?:\/\/[^\s<>"'`]+$/i.test(s)) throw apiError_('invalid_input', 'Website must start with https://');
    return s;
  },
  phone: function (v) {
    var s = optText_(v, 'Phone', 40);
    if (s && !/^[+0-9 ()\/.\-]{3,40}$/.test(s)) throw apiError_('invalid_input', 'Phone number contains invalid characters.');
    return s;
  },
  tags: function (v) { return cleanKeys_(v, 'Tags', 12); },
  priceLevel: function (v) { return v === null || v === '' || v === undefined ? undefined : intInRange_(v, 1, 4, 'Price level'); },
  osmId: function (v) {
    var s = String(v || '').trim();
    if (s && !/^[NWR]\d{1,15}$/.test(s)) throw apiError_('invalid_input', 'Bad map reference.');
    return s || undefined;
  }
};

function optText_(v, field, max) {
  var s = cleanText_(v == null ? '' : v, field, { max: max });
  return s || undefined;
}

/** List of data keys like "vietnamese" or "cash_only". */
function cleanKeys_(v, field, max) {
  if (v == null || v === '') return undefined;
  if (!Array.isArray(v) || v.length > max) throw apiError_('invalid_input', field + ': at most ' + max + '.');
  var out = [];
  v.forEach(function (k) {
    if (typeof k !== 'string' || !/^[a-z][a-z0-9_]{1,30}$/.test(k)) throw apiError_('invalid_input', field + ': invalid value.');
    if (out.indexOf(k) === -1) out.push(k);
  });
  return out.length ? out : undefined;
}

function cleanLatLng_(lat, lng) {
  var a = Number(lat);
  var b = Number(lng);
  if (!isFinite(a) || !isFinite(b) || a < -90 || a > 90 || b < -180 || b > 180 || (a === 0 && b === 0)) {
    throw apiError_('invalid_input', 'Please set the location on the map.');
  }
  return { lat: Math.round(a * 1e6) / 1e6, lng: Math.round(b * 1e6) / 1e6 };
}

/** Note in the language it was written in: {de: "…"} or {en: "…"}. */
function cleanNote_(v, lang) {
  var s = cleanText_(v == null ? '' : v, 'Note', { max: 500, multiline: true });
  if (!s) return undefined;
  var note = {};
  note[cleanLang_(lang)] = s;
  return note;
}

/** Another live place that is the same OSM object, or has the same name within DUPLICATE_RADIUS_M. */
function findDuplicate_(snap, p, exceptId) {
  var name = normName_(p.name);
  return snapRows_(snap, 'Places').filter(function (o) {
    if (o.deleted || o.id === exceptId) return false;
    if (p.osmId && o.osmId === p.osmId) return true;
    return normName_(o.name) === name && typeof o.lat === 'number' &&
      distanceM_({ lat: o.lat, lng: o.lng }, p) < DUPLICATE_RADIUS_M;
  })[0] || null;
}

/** {clientId, place: {name, lat, lng, …}, lang} → the new place. */
function actionPlaceCreate_(args, ctx) {
  var user = requireUser_(ctx);
  var src = args.place && typeof args.place === 'object' ? args.place : {};
  var clientId = cleanClientId_(args.clientId);
  var p = {};
  Object.keys(PLACE_FIELDS).forEach(function (k) {
    var v = PLACE_FIELDS[k](src[k]);
    if (v !== undefined) p[k] = v;
  });
  if (!p.name) throw apiError_('invalid_input', 'Name is required.');
  var ll = cleanLatLng_(src.lat, src.lng);
  p.lat = ll.lat;
  p.lng = ll.lng;
  var note = cleanNote_(src.note, args.lang);
  if (note) p.note = note;
  var id = slugify_(p.name).slice(0, 30).replace(/-+$/, '') + '-' + clientId.slice(0, 6);

  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var again = snapFind_(snap, 'Places', id);
    if (again && again.createdBy === user.id) return NO_WRITE_; // retried request: already done
    var dup = findDuplicate_(snap, p);
    if (dup) throw apiError_('duplicate', 'This restaurant is already in MolEats.', { id: dup.id, name: dup.name });
    if (recentByUser_(snap, 'Places', user.id, 864e5) >= PLACES_PER_USER_PER_DAY) {
      throw apiError_('rate_limited', 'That’s a lot of new places for one day. Please continue tomorrow.');
    }
    var now = nowIso_();
    var row = { id: id, rev: rev };
    Object.keys(p).forEach(function (k) { row[k] = p[k]; });
    if (row.priceLevel) {
      row.priceSource = 'estimate';
      row.priceUpdatedAt = now;
    }
    row.createdAt = now;
    row.createdBy = user.id;
    row.updatedAt = now;
    row.updatedBy = user.id;
    row.deleted = false;
    appendRows_('Places', [row]);
    return { Places: [row] };
  });
  if (res.noWrite) res.written = { Places: [snapFind_(snapshotNow_(), 'Places', id)] };
  return writeResult_(res, { id: id });
}

/** {id, changes: {field: value, lat, lng, note}, lang} → updated place + History rows. */
function actionPlaceUpdate_(args, ctx) {
  var user = requireUser_(ctx);
  var src = args.changes && typeof args.changes === 'object' ? args.changes : {};
  var clean = {};
  Object.keys(src).forEach(function (k) {
    if (Object.prototype.hasOwnProperty.call(PLACE_FIELDS, k)) clean[k] = PLACE_FIELDS[k](src[k]);
  });
  var hasLoc = src.lat !== undefined || src.lng !== undefined;
  var loc = hasLoc ? cleanLatLng_(src.lat, src.lng) : null;
  var hasNote = Object.prototype.hasOwnProperty.call(src, 'note');
  var note = hasNote ? cleanNote_(src.note, args.lang) : undefined;

  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var cur = liveRow_(snap, 'Places', args.id, 'Restaurant');
    var now = nowIso_();
    var patch = { id: cur.id };
    var history = [];
    var same = function (a, b) { return JSON.stringify(a === undefined ? null : a) === JSON.stringify(b === undefined ? null : b); };
    Object.keys(clean).forEach(function (k) {
      if (same(cur[k], clean[k])) return;
      patch[k] = clean[k] === undefined ? '' : clean[k];
      history.push(historyRow_(rev, 'place', cur.id, k, cur[k], clean[k], user, now));
    });
    if (loc && (cur.lat !== loc.lat || cur.lng !== loc.lng)) {
      patch.lat = loc.lat;
      patch.lng = loc.lng;
      history.push(historyRow_(rev, 'place', cur.id, 'location', [cur.lat, cur.lng], [loc.lat, loc.lng], user, now));
    }
    if (hasNote && !same(cur.note, note)) {
      patch.note = note === undefined ? '' : note;
      history.push(historyRow_(rev, 'place', cur.id, 'note', cur.note, note, user, now));
    }
    if (!history.length) return NO_WRITE_;
    var check = { name: patch.name || cur.name, osmId: patch.osmId !== undefined ? patch.osmId : cur.osmId, lat: patch.lat || cur.lat, lng: patch.lng || cur.lng };
    var dup = findDuplicate_(snap, check, cur.id);
    if (dup) throw apiError_('duplicate', 'This restaurant is already in MolEats.', { id: dup.id, name: dup.name });
    if (Object.prototype.hasOwnProperty.call(patch, 'priceLevel')) {
      patch.priceSource = patch.priceLevel === '' ? '' : 'estimate';
      patch.priceUpdatedAt = now;
    }
    patch.rev = rev;
    patch.updatedAt = now;
    patch.updatedBy = user.id;
    var rows = updateRows_('Places', [patch]);
    appendRows_('History', history);
    return { Places: rows, History: history };
  });
  return writeResult_(res, { changed: (res.written.History || []).length });
}

/** {id} – admin, or the creator while nobody else rated, commented or added photos. */
function actionPlaceDelete_(args, ctx) {
  var user = requireUser_(ctx);
  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var cur = liveRow_(snap, 'Places', args.id, 'Restaurant');
    if (user.role !== 'admin') {
      if (cur.createdBy !== user.id) throw apiError_('forbidden', 'Only the admin can delete this restaurant.');
      var others = ['Ratings', 'Comments', 'Photos'].some(function (t) {
        return snapRows_(snap, t).some(function (r) { return !r.deleted && r.targetId === cur.id && r.createdBy !== user.id; });
      });
      if (others) throw apiError_('forbidden', 'Others have already contributed here. Ask the admin to delete it.');
    }
    var now = nowIso_();
    var rows = updateRows_('Places', [{ id: cur.id, rev: rev, deleted: true, updatedAt: now, updatedBy: user.id }]);
    var history = [historyRow_(rev, 'place', cur.id, 'deleted', false, true, user, now)];
    appendRows_('History', history);
    return { Places: rows, History: history };
  });
  return writeResult_(res);
}
