/**
 * MolEats backend – photo files in Google Drive.
 *
 * The app resizes and re-encodes every picture to JPEG on the device (which also strips EXIF/GPS),
 * the server checks that it really is a JPEG of sane size and stores it in the app's photo folder.
 * The drive.file scope only reaches files this script created. Each file is readable by anyone with
 * its id (needed to show it in the app); the folder itself is not shared.
 */

var MAX_PHOTO_SIDE = 4096;

/** base64 JPEG from the client → {bytes, width, height}. Throws photo_invalid / photo_too_large. */
function decodeJpeg_(b64) {
  if (typeof b64 !== 'string' || !b64) throw apiError_('photo_invalid', 'No picture received.');
  b64 = b64.replace(/^data:image\/jpeg;base64,/, '');
  if (b64.length > Math.ceil(MAX_PHOTO_BYTES / 3) * 4 + 4) throw apiError_('photo_too_large', 'The picture is too large.');
  var bytes;
  try {
    bytes = Utilities.base64Decode(b64);
  } catch (e) {
    throw apiError_('photo_invalid', 'The picture could not be read.');
  }
  var n = bytes.length;
  var b = function (i) { return bytes[i] & 0xff; }; // Apps Script bytes are signed
  if (n < 128 || n > MAX_PHOTO_BYTES) throw apiError_(n > MAX_PHOTO_BYTES ? 'photo_too_large' : 'photo_invalid', 'Bad picture size.');
  if (b(0) !== 0xff || b(1) !== 0xd8 || b(n - 2) !== 0xff || b(n - 1) !== 0xd9) {
    throw apiError_('photo_invalid', 'Only JPEG pictures are accepted.');
  }
  var size = jpegSize_(bytes);
  var width = size ? size.width : 0;
  var height = size ? size.height : 0;
  if (!width || !height || width > MAX_PHOTO_SIDE || height > MAX_PHOTO_SIDE) {
    throw apiError_('photo_invalid', 'The picture could not be read.');
  }
  return { bytes: bytes, width: width, height: height };
}

/** {width, height} from a JPEG's frame header (SOFn), or null. */
function jpegSize_(bytes) {
  var n = bytes.length;
  var b = function (i) { return bytes[i] & 0xff; }; // Apps Script bytes are signed
  var i = 2;
  while (i + 9 < n) {
    if (b(i) !== 0xff) return null;
    var m = b(i + 1);
    if (m === 0xff) { i++; continue; }
    if (m === 0x01 || (m >= 0xd0 && m <= 0xd8)) { i += 2; continue; }
    var len = (b(i + 2) << 8) | b(i + 3);
    if (len < 2) return null;
    if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
      var height = (b(i + 5) << 8) | b(i + 6);
      var width = (b(i + 7) << 8) | b(i + 8);
      return width && height ? { width: width, height: height } : null;
    }
    if (m === 0xda) return null; // image data before a frame header: not a valid JPEG
    i += 2 + len;
  }
  return null;
}

/** Stores the picture (JPEG unless `mime` says otherwise) in the photo folder, readable by link. → Drive file id. */
function storePhotoFile_(photo, name, mime) {
  var type = mime || 'image/jpeg';
  var blob = Utilities.newBlob(photo.bytes, type, name);
  var file = Drive.Files.create({ name: name, parents: [requireProp_('PHOTO_FOLDER_ID')], mimeType: type }, blob);
  try {
    Drive.Permissions.create({ role: 'reader', type: 'anyone' }, file.id);
  } catch (e) {
    trashPhotoFile_(file.id);
    throw e;
  }
  return file.id;
}

/** Best effort: a file that can't be trashed only costs storage. */
function trashPhotoFile_(driveFileId) {
  if (!driveFileId) return;
  try {
    Drive.Files.update({ trashed: true }, driveFileId);
  } catch (e) {
    console.warn('Could not trash photo ' + driveFileId + ': ' + e.message);
  }
}

function newPhotoId_() {
  return 'p' + Utilities.getUuid().replace(/-/g, '').slice(0, 11);
}

/** Creates the app's photo folder once (setup). */
function ensurePhotoFolder_() {
  var props = PropertiesService.getScriptProperties();
  var id = props.getProperty('PHOTO_FOLDER_ID');
  if (id) {
    try {
      var f = Drive.Files.get(id, { fields: 'id,trashed' });
      if (f && !f.trashed) return id;
    } catch (e) { /* gone: create a new one */ }
  }
  var folder = Drive.Files.create({ name: 'MolEats photos', mimeType: 'application/vnd.google-apps.folder' });
  props.setProperty('PHOTO_FOLDER_ID', folder.id);
  return folder.id;
}
