/**
 * MolEats backend – ratings, comments, photos and "save for later".
 */

/* ---------- ratings: one per member and item ---------- */

/** {targetType, targetId, overall 1–5, details?: {food: 4, …}, diets?: {vegan: 5, …}, clientId} */
function actionRatingSet_(args, ctx) {
  var user = requireUser_(ctx);
  var type = args.targetType;
  var overall = intInRange_(args.overall, 1, 5, 'Overall rating');
  var details = cleanScores_(args.details, RATING_DETAILS[type] || [], 'Details');
  var diets = cleanScores_(args.diets, type === 'place' ? DIETS : [], 'Diets');
  var clientId = cleanClientId_(args.clientId);

  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    liveTarget_(snap, type, args.targetId, ['place', 'dish', 'recipe']);
    var mine = snapRows_(snap, 'Ratings').filter(function (r) {
      return !r.deleted && r.userId === user.id && r.targetType === type && r.targetId === args.targetId;
    })[0];
    var now = nowIso_();
    if (mine) {
      var patch = { id: mine.id, rev: rev, overall: overall, details: details || '', diets: diets || '', updatedAt: now, updatedBy: user.id };
      return { Ratings: updateRows_('Ratings', [patch]) };
    }
    var row = {
      id: 'r' + clientId, rev: rev, targetType: type, targetId: args.targetId, userId: user.id, overall: overall,
      createdAt: now, createdBy: user.id, updatedAt: now, updatedBy: user.id, deleted: false
    };
    if (details) row.details = details;
    if (diets) row.diets = diets;
    if (snapFind_(snap, 'Ratings', row.id)) throw apiError_('invalid_input', 'Duplicate request id.');
    appendRows_('Ratings', [row]);
    return { Ratings: [row] };
  });
  return writeResult_(res);
}

/** {targetType, targetId} removes the own rating. */
function actionRatingDelete_(args, ctx) {
  var user = requireUser_(ctx);
  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var mine = snapRows_(snap, 'Ratings').filter(function (r) {
      return !r.deleted && r.userId === user.id && r.targetType === args.targetType && r.targetId === args.targetId;
    })[0];
    if (!mine) return NO_WRITE_;
    return { Ratings: updateRows_('Ratings', [{ id: mine.id, rev: rev, deleted: true, updatedAt: nowIso_(), updatedBy: user.id }]) };
  });
  return writeResult_(res);
}

/** {key: 1–5} limited to the allowed keys; empty → undefined. */
function cleanScores_(value, allowed, field) {
  if (value == null) return undefined;
  if (typeof value !== 'object' || Array.isArray(value)) throw apiError_('invalid_input', field + ': invalid.');
  var out = {};
  Object.keys(value).forEach(function (k) {
    if (value[k] == null || value[k] === '') return;
    if (allowed.indexOf(k) === -1) throw apiError_('invalid_input', field + ': unknown key ' + k + '.');
    out[k] = intInRange_(value[k], 1, 5, field);
  });
  return Object.keys(out).length ? out : undefined;
}

/* ---------- comments: two levels (comment + replies) ---------- */

/** {targetType, targetId, parentId?, text, clientId} */
function actionCommentCreate_(args, ctx) {
  var user = requireUser_(ctx);
  var text = cleanText_(args.text, 'Comment', { min: 1, max: 2000, multiline: true });
  var id = 'c' + cleanClientId_(args.clientId);

  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var again = snapFind_(snap, 'Comments', id);
    if (again && again.createdBy === user.id) return NO_WRITE_;
    if (again) throw apiError_('invalid_input', 'Duplicate request id.');
    liveTarget_(snap, args.targetType, args.targetId, ['place', 'dish', 'recipe']);
    var parentId = '';
    if (args.parentId) {
      var parent = liveRow_(snap, 'Comments', args.parentId, 'Comment');
      if (parent.targetType !== args.targetType || parent.targetId !== args.targetId) throw apiError_('invalid_input', 'Reply to another item.');
      parentId = parent.parentId || parent.id; // replies to replies join the same thread
    }
    if (recentByUser_(snap, 'Comments', user.id, 3600e3) >= COMMENTS_PER_USER_PER_HOUR) {
      throw apiError_('rate_limited', 'Many comments in a short time. Please wait a little.');
    }
    var now = nowIso_();
    var row = {
      id: id, rev: rev, targetType: args.targetType, targetId: args.targetId, kind: 'comment', text: text,
      createdAt: now, createdBy: user.id, updatedAt: now, updatedBy: user.id, deleted: false
    };
    if (parentId) row.parentId = parentId;
    appendRows_('Comments', [row]);
    return { Comments: [row] };
  });
  if (res.noWrite) res.written = { Comments: [snapFind_(snapshotNow_(), 'Comments', id)] };
  return writeResult_(res, { id: id });
}

/** {id, text} – own comments only. */
function actionCommentUpdate_(args, ctx) {
  var user = requireUser_(ctx);
  var text = cleanText_(args.text, 'Comment', { min: 1, max: 2000, multiline: true });
  var res = transact_(function (rev) {
    var cur = liveRow_(snapshotNow_(), 'Comments', args.id, 'Comment');
    if (cur.createdBy !== user.id || cur.kind !== 'comment') throw apiError_('forbidden', 'You can only edit your own comments.');
    if (cur.text === text) return NO_WRITE_;
    return { Comments: updateRows_('Comments', [{ id: cur.id, rev: rev, text: text, updatedAt: nowIso_(), updatedBy: user.id }]) };
  });
  return writeResult_(res);
}

/** {id} – author or admin. Hidden, not erased; its photos go too. Replies stay. */
function actionCommentDelete_(args, ctx) {
  var user = requireUser_(ctx);
  var trash = [];
  var res = transact_(function (rev) {
    var snap = snapshotNow_();
    var cur = liveRow_(snap, 'Comments', args.id, 'Comment');
    if (!canModerate_(user, cur)) throw apiError_('forbidden', 'You can only delete your own comments.');
    var now = nowIso_();
    var photos = snapRows_(snap, 'Photos').filter(function (p) { return !p.deleted && p.targetType === 'comment' && p.targetId === cur.id; });
    trash = photos.map(function (p) { return p.driveFileId; });
    var written = { Comments: updateRows_('Comments', [{ id: cur.id, rev: rev, deleted: true, updatedAt: now, updatedBy: user.id }]) };
    if (photos.length) {
      written.Photos = updateRows_('Photos', photos.map(function (p) { return { id: p.id, rev: rev, deleted: true, updatedAt: now, updatedBy: user.id }; }));
    }
    return written;
  });
  trash.forEach(trashPhotoFile_);
  return writeResult_(res);
}

/* ---------- photos of places and comments ---------- */

/** {targetType: 'place'|'dish'|'recipe'|'comment', targetId, image (base64 JPEG), clientId, source?: page the picture came from} */
function actionPhotoAdd_(args, ctx) {
  var user = requireUser_(ctx);
  var id = 'p' + cleanClientId_(args.clientId);
  var source = args.source ? cleanWebUrl_(args.source) : '';
  if (args.source && (!source || source.length > 300)) throw apiError_('invalid_input', 'Bad picture source.');
  var pre = snapshotNow_();
  var known = snapFind_(pre, 'Photos', id);
  if (known && known.createdBy === user.id) return writeResult_({ rev: getState_().rev, written: { Photos: [known] } });
  checkPhotoTarget_(pre, user, args);
  var photo = decodeJpeg_(args.image);
  var fileId = storePhotoFile_(photo, args.targetType + '-' + args.targetId + '-' + id + '.jpg');

  var res;
  try {
    res = transact_(function (rev) {
      var snap = snapshotNow_();
      if (snapFind_(snap, 'Photos', id)) throw apiError_('invalid_input', 'Duplicate request id.');
      checkPhotoTarget_(snap, user, args);
      if (recentByUser_(snap, 'Photos', user.id, 864e5) >= PHOTOS_PER_USER_PER_DAY) {
        throw apiError_('rate_limited', 'That’s a lot of photos for one day. Please continue tomorrow.');
      }
      var now = nowIso_();
      var row = {
        id: id, rev: rev, targetType: args.targetType, targetId: args.targetId, driveFileId: fileId,
        width: photo.width, height: photo.height, createdAt: now, createdBy: user.id, updatedAt: now, updatedBy: user.id, deleted: false
      };
      if (source) row.source = source;
      appendRows_('Photos', [row]);
      return { Photos: [row] };
    });
  } catch (e) {
    trashPhotoFile_(fileId);
    throw e;
  }
  return writeResult_(res, { id: id });
}

function checkPhotoTarget_(snap, user, args) {
  var target = liveTarget_(snap, args.targetType, args.targetId, ['place', 'dish', 'recipe', 'comment']);
  if (args.targetType === 'comment') {
    if (target.createdBy !== user.id) throw apiError_('forbidden', 'Photos can only be added to your own comments.');
    var count = snapRows_(snap, 'Photos').filter(function (p) { return !p.deleted && p.targetType === 'comment' && p.targetId === target.id; }).length;
    if (count >= MAX_PHOTOS_PER_COMMENT) throw apiError_('invalid_input', 'At most ' + MAX_PHOTOS_PER_COMMENT + ' photos per comment.');
  }
}

/** {id} – uploader or admin. Profile pictures are changed on the profile page instead. */
function actionPhotoDelete_(args, ctx) {
  var user = requireUser_(ctx);
  var fileId = '';
  var res = transact_(function (rev) {
    var cur = liveRow_(snapshotNow_(), 'Photos', args.id, 'Photo');
    if (cur.targetType === 'user') throw apiError_('forbidden', 'Change profile pictures on the profile page.');
    if (!canModerate_(user, cur)) throw apiError_('forbidden', 'You can only delete your own photos.');
    fileId = cur.driveFileId;
    return { Photos: updateRows_('Photos', [{ id: cur.id, rev: rev, deleted: true, updatedAt: nowIso_(), updatedBy: user.id }]) };
  });
  trashPhotoFile_(fileId);
  return writeResult_(res);
}

/* ---------- save for later (private: kept in the member's own Users row) ---------- */

var SAVE_TYPES = ['place', 'dish', 'recipe'];

/** {targetType, targetId, saved: bool} → {saved: ["place:id", …]} */
function actionSaveSet_(args, ctx) {
  var user = requireUser_(ctx);
  if (SAVE_TYPES.indexOf(args.targetType) === -1 || typeof args.targetId !== 'string' || !/^[a-z0-9-]{1,80}$/.test(args.targetId)) {
    throw apiError_('invalid_input', 'Unknown item.');
  }
  var key = args.targetType + ':' + args.targetId;
  return withScriptLock_(function () {
    var fresh = userById_(user.id, true);
    var list = Array.isArray(fresh.saved) ? fresh.saved.slice() : [];
    var at = list.indexOf(key);
    if (args.saved && at === -1) {
      if (list.length >= MAX_SAVED) throw apiError_('invalid_input', 'Your saved list is full.');
      list.unshift(key);
    } else if (!args.saved && at !== -1) {
      list.splice(at, 1);
    } else {
      return { saved: list };
    }
    updateRows_('Users', [{ id: user.id, saved: list.length ? list : '' }]); // private column: no new revision
    clearUsersCache_();
    return { saved: list };
  });
}
