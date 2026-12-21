/**
 * MolEats backend – web app entry points.
 *
 * Request:  POST, body = JSON text {action, args, token}. The frontend sends Content-Type
 *           text/plain, which is a "simple" CORS request (no preflight).
 * Response: {ok: true, v, data, serverTime, ms} | {ok: false, v, error: {code, message}}
 */

/** Every action the API accepts. Each checks its own permissions (requireUser_ / requireAdmin_). */
function actions_() {
  return {
    ping: { fn: function () { return { pong: true }; } },
    sync: { fn: actionSync_ },
    'auth.request': { fn: actionAuthRequest_ },
    'auth.join': { fn: actionAuthJoin_ },
    'auth.verifyLink': { fn: actionAuthVerifyLink_ },
    'auth.verifyCode': { fn: actionAuthVerifyCode_ },
    'auth.signOut': { fn: actionAuthSignOut_ },
    'auth.signOutAll': { fn: actionAuthSignOutAll_ },
    'review.info': { fn: actionReviewInfo_ },
    'review.decide': { fn: actionReviewDecide_ },
    'admin.users': { fn: actionAdminUsers_ },
    'admin.setStatus': { fn: actionAdminSetStatus_ },
    'profile.update': { fn: actionProfileUpdate_ },
    'profile.avatar': { fn: actionProfileAvatar_ },
    'place.create': { fn: actionPlaceCreate_ },
    'place.update': { fn: actionPlaceUpdate_ },
    'place.delete': { fn: actionPlaceDelete_ },
    'rating.set': { fn: actionRatingSet_ },
    'rating.delete': { fn: actionRatingDelete_ },
    'comment.create': { fn: actionCommentCreate_ },
    'comment.update': { fn: actionCommentUpdate_ },
    'comment.delete': { fn: actionCommentDelete_ },
    'photo.add': { fn: actionPhotoAdd_ },
    'photo.delete': { fn: actionPhotoDelete_ },
    'save.set': { fn: actionSaveSet_ },
    'place.importPictures': { fn: actionPlaceImportPictures_ },
    'menu.import': { fn: actionMenuImport_ },
    'recipe.create': { fn: actionRecipeCreate_ },
    'recipe.update': { fn: actionRecipeUpdate_ },
    'recipe.delete': { fn: actionRecipeDelete_ },
    'food.create': { fn: actionFoodCreate_ },
    'food.update': { fn: actionFoodUpdate_ },
    'food.delete': { fn: actionFoodDelete_ },
    'device.list': { fn: actionDeviceList_ },
    'device.update': { fn: actionDeviceUpdate_ },
    'device.signOut': { fn: actionDeviceSignOut_ },
    'relay.sync': { fn: actionRelaySync_ },
    'feedback.send': { fn: actionFeedbackSend_ },
    'admin.feedback': { fn: actionAdminFeedback_ },
    'admin.feedbackStatus': { fn: actionAdminFeedbackStatus_ },
    'prices.sync': { fn: actionPricesSync_ },
    'price.submit': { fn: actionPriceSubmit_ },
    'price.delete': { fn: actionPriceDelete_ },
    'log.client': { fn: actionLogClient_ },
    'admin.status': { fn: actionAdminStatus_ },
    'admin.clearErrors': { fn: actionAdminClearErrors_ },
    'notify.seen': { fn: actionNotifySeen_ },
    'notify.settings': { fn: actionNotifySettings_ }
  };
}

function doGet() {
  // Deliberately plain text, never HtmlService (see Config.js).
  return ContentService.createTextOutput('MolEats API v' + API_VERSION).setMimeType(ContentService.MimeType.TEXT);
}

function doPost(e) {
  var started = Date.now();
  var req;
  try {
    var body = (e && e.postData && e.postData.contents) || '';
    if (body.length > MAX_BODY_CHARS) return jsonOut_(errorBody_('too_large', 'Request too large.'));
    req = JSON.parse(body);
    if (!req || typeof req !== 'object' || typeof req.action !== 'string') throw new Error('shape');
  } catch (err) {
    return jsonOut_(errorBody_('bad_request', 'Malformed request.'));
  }

  var actions = actions_();
  if (!Object.prototype.hasOwnProperty.call(actions, req.action)) {
    return jsonOut_(errorBody_('unknown_action', 'Unknown action.'));
  }
  var args = req.args && typeof req.args === 'object' && !Array.isArray(req.args) ? req.args : {};
  var ctx = { token: typeof req.token === 'string' && req.token.length <= 200 ? req.token : '' };

  try {
    var data = actions[req.action].fn(args, ctx);
    return jsonOut_({ ok: true, v: API_VERSION, data: data, serverTime: nowIso_(), ms: Date.now() - started });
  } catch (err) {
    if (err instanceof ApiError_) {
      if (err.code === 'busy') logError_('server', req.action, 'Busy: the script lock was taken for 20 s.', '');
      return jsonOut_(errorBody_(err.code, err.message, err.data));
    }
    console.error('Action ' + req.action + ' failed: ' + (err && err.stack ? err.stack : err));
    logError_('server', req.action, (err && err.message) || String(err), errorWhere_(err));
    return jsonOut_(errorBody_('server_error', 'Something went wrong on the server.'));
  }
}

function errorBody_(code, message, data) {
  var error = { code: code, message: message };
  if (data) error.data = data;
  return { ok: false, v: API_VERSION, error: error };
}
