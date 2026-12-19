/** MolEats backend – the signed-in user's own profile. */

/** {name?, lang?} → me */
function actionProfileUpdate_(args, ctx) {
  var user = requireUser_(ctx);
  var patch = {};
  if (args.name !== undefined) patch.name = cleanText_(args.name, 'Name', { min: 2, max: 40 });
  if (args.lang !== undefined) patch.lang = cleanLang_(args.lang);
  if (patch.name === user.name) delete patch.name;
  if (patch.lang === user.lang) delete patch.lang;
  if (!Object.keys(patch).length) return { me: meView_(user) };

  var res = transact_(function (rev) {
    if (patch.name && isNameTaken_(patch.name, user.id)) throw apiError_('name_taken', 'This name is already taken.');
    patch.id = user.id;
    patch.rev = rev;
    patch.updatedAt = nowIso_();
    patch.updatedBy = user.id;
    return { Users: updateRows_('Users', [patch]) };
  });
  return { me: meView_(res.written.Users[0]), rev: res.rev };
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
        try {
          var old = updateRows_('Photos', [{ id: oldPhotoId, rev: rev, deleted: true, updatedAt: now, updatedBy: user.id }])[0];
          oldFileId = old.driveFileId || '';
          written.Photos.push(old);
        } catch (e) {
          if (!(e instanceof ApiError_) || e.code !== 'not_found') throw e; // row removed by hand: nothing to retire
        }
      }
      written.Users = updateRows_('Users', [{ id: user.id, rev: rev, avatarPhotoId: newPhotoId, updatedAt: now, updatedBy: user.id }]);
      return written;
    });
  } catch (e) {
    trashPhotoFile_(fileId);
    throw e;
  }
  trashPhotoFile_(oldFileId);
  return { me: meView_(res.written.Users[0]), photos: res.written.Photos.map(function (p) { return publicRow_('Photos', p); }), rev: res.rev };
}
