/** MolEats backend – the signed-in user's own profile. */

/** Parts of a drawn avatar (see the app's avatar maker): small numbers that pick from the app's own drawings. */
var AVATAR_PARTS = ['char', 'tint', 'face', 'acc', 'bg'];

/** {name?, lang?, avatar?: {char, tint, face, acc, bg} | null} → me. A drawn avatar replaces the profile photo. */
function actionProfileUpdate_(args, ctx) {
  var user = requireUser_(ctx);
  var patch = {};
  if (args.name !== undefined) patch.name = cleanText_(args.name, 'Name', { min: 2, max: 40 });
  if (args.lang !== undefined) patch.lang = cleanLang_(args.lang);
  if (args.avatar !== undefined) patch.avatar = cleanAvatar_(args.avatar);
  if (patch.name === user.name) delete patch.name;
  if (patch.lang === user.lang) delete patch.lang;
  if (patch.avatar !== undefined && JSON.stringify(patch.avatar) === JSON.stringify(user.avatar || '') && !(patch.avatar && user.avatarPhotoId)) delete patch.avatar;
  if (!Object.keys(patch).length) return { me: meView_(user) };

  var oldFileId = '';
  var res = transact_(function (rev) {
    if (patch.name && isNameTaken_(patch.name, user.id)) throw apiError_('name_taken', 'This name is already taken.');
    var now = nowIso_();
    var written = {};
    if (patch.avatar && user.avatarPhotoId) {
      var old = retireAvatarPhoto_(user.avatarPhotoId, rev, user, now);
      if (old) {
        oldFileId = old.driveFileId || '';
        written.Photos = [old];
      }
      patch.avatarPhotoId = '';
    }
    patch.id = user.id;
    patch.rev = rev;
    patch.updatedAt = now;
    patch.updatedBy = user.id;
    written.Users = updateRows_('Users', [patch]);
    return written;
  });
  trashPhotoFile_(oldFileId);
  var out = { me: meView_(res.written.Users[0]), rev: res.rev };
  if (res.written.Photos) out.photos = res.written.Photos.map(function (p) { return publicRow_('Photos', p); });
  return out;
}

/** {char, tint, face, acc, bg}: each a whole number 0–31; null or '' clears it. */
function cleanAvatar_(v) {
  if (v === null || v === '') return '';
  if (!v || typeof v !== 'object' || Array.isArray(v)) throw apiError_('invalid_input', 'Avatar: invalid.');
  var out = {};
  AVATAR_PARTS.forEach(function (k) { out[k] = intInRange_(v[k], 0, 31, 'Avatar'); });
  return out;
}

/** Marks the old profile photo deleted → its row, or null if it was removed by hand. */
function retireAvatarPhoto_(photoId, rev, user, now) {
  try {
    return updateRows_('Photos', [{ id: photoId, rev: rev, deleted: true, updatedAt: now, updatedBy: user.id }])[0];
  } catch (e) {
    if (!(e instanceof ApiError_) || e.code !== 'not_found') throw e;
    return null;
  }
}

/** {image: base64 JPEG} sets the profile picture, {remove: true} removes it. → me */
function actionProfileAvatar_(args, ctx) {
  var user = requireUser_(ctx);
  var photo = args.remove ? null : decodeJpeg_(args.image);
  var fileId = photo ? storePhotoFile_(photo, 'avatar-' + user.id + '-' + Date.now() + '.jpg') : '';
  var oldPhotoId = user.avatarPhotoId || '';
  var oldFileId = '';

  var res;
  try {
    res = transact_(function (rev) {
      var now = nowIso_();
      var written = { Users: [], Photos: [] };
      var newPhotoId = '';
      if (photo) {
        var row = {
          id: newPhotoId_(), rev: rev, targetType: 'user', targetId: user.id, driveFileId: fileId,
          width: photo.width, height: photo.height, createdAt: now, createdBy: user.id, updatedAt: now,
          updatedBy: user.id, deleted: false
        };
        appendRows_('Photos', [row]);
        written.Photos.push(row);
        newPhotoId = row.id;
      }
      if (oldPhotoId) {
        var old = retireAvatarPhoto_(oldPhotoId, rev, user, now);
        if (old) {
          oldFileId = old.driveFileId || '';
          written.Photos.push(old);
        }
      }
      var userPatch = { id: user.id, rev: rev, avatarPhotoId: newPhotoId, updatedAt: now, updatedBy: user.id };
      if (photo) userPatch.avatar = ''; // a photo replaces a drawn avatar
      written.Users = updateRows_('Users', [userPatch]);
      return written;
    });
  } catch (e) {
    trashPhotoFile_(fileId);
    throw e;
  }
  trashPhotoFile_(oldFileId);
  return { me: meView_(res.written.Users[0]), photos: res.written.Photos.map(function (p) { return publicRow_('Photos', p); }), rev: res.rev };
}
