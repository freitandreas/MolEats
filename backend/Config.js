/**
 * MolEats backend – configuration and table schema.
 *
 * SECURITY: this script must never serve HtmlService pages. Any HtmlService page would let
 * every visitor call every public (non-underscore) function via google.script.run with the
 * admin's rights. All server functions that are not entry points end with "_".
 * Public entry points: doGet, doPost, setup, onSheetEdit, onSheetChange, cleanupAuthTokens (daily maintenance).
 */

var API_VERSION = 1;
var MAX_BODY_CHARS = 2 * 1024 * 1024; // photo uploads; other actions validate their own field sizes
var CACHE_TTL_S = 21600; // CacheService maximum (6 h)

var SIGNIN_TTL_MIN = 15;           // sign-in link + code from the sign-in email
var WELCOME_TTL_H = 24;            // sign-in link + code in the welcome email after approval
var APPROVAL_TTL_D = 7;            // admin's review link
var SESSION_TTL_D = 90;            // extended on use (at most once a day)
var CODE_MAX_ATTEMPTS = 5;
var SIGNIN_EMAILS_PER_HOUR = 3;    // per address
var SIGNIN_EMAILS_PER_HOUR_TOTAL = 20; // all addresses together (protects the 100 emails/day quota)
var JOIN_REQUESTS_PER_DAY = 10;    // overall
var MAX_PHOTO_BYTES = 1500 * 1024;

/* Phase 3: contributions. Members are approved people; the limits only stop accidents and stolen sessions. */
var PHOTOS_PER_USER_PER_DAY = 40;
var COMMENTS_PER_USER_PER_HOUR = 40;
var PLACES_PER_USER_PER_DAY = 30;
var MAX_PHOTOS_PER_COMMENT = 4;
var MAX_SAVED = 1000;
var DUPLICATE_RADIUS_M = 150;
var RATING_DETAILS = { place: ['food', 'value', 'service', 'ambience'], recipe: ['taste', 'ease'] };
var DIETS = ['vegan', 'vegetarian', 'gluten_free', 'lactose_free', 'halal'];

/* Phase 6: devices, end-to-end encrypted sync of week plan / shopping list / pantry, feedback. */
var RELAY_CACHE_S = 21600;          // a sync message waits in CacheService (memory) at most 6 h
var RELAY_KEEP_D = 14;              // …or, if the member allowed it, in the private DeviceInbox tab
var RELAY_MAX_CHARS = 90000;        // CacheService values ≤ 100 KB
var RELAY_KEEP_MAX_CHARS = 45000;   // a sheet cell holds 50,000 characters
var RELAY_MAX_MESSAGES = 10;        // per request (one per other device)
var FEEDBACK_PER_USER_PER_DAY = 20;

/* Phase 7: grocery prices (see Prices.js). */
var PRICE_ITEMS_MAX = 100;               // lines per receipt
var PRICE_ROWS_PER_USER_PER_DAY = 600;
var PRICE_SUBMITS_PER_USER_PER_DAY = 40;
var PRICE_MAX_AGE_D = 400;               // oldest purchase day accepted

/**
 * Tables = sheet tabs. Rows are mapped by header name, so columns may be reordered in the sheet.
 * Columns listed here are created by setup(); missing ones are appended to existing tabs.
 *  - sync: included in the public sync (snapshot) sent to every device
 *  - publicCols: if set, only these columns leave the server
 *  - json: columns stored as JSON text
 */
var COMMON_COLS = ['createdAt', 'createdBy', 'updatedAt', 'updatedBy', 'deleted'];

var SCHEMA = {
  Places: {
    sync: true,
    cols: ['id', 'rev', 'name', 'cuisines', 'cuisineDetail', 'address', 'postcode', 'city', 'country', 'lat', 'lng',
      'osmId', 'website', 'phone', 'tags', 'note', 'priceLevel', 'priceSource', 'priceUpdatedAt',
      'dietEstimate', 'currentMenuId', 'hours', 'wiki'].concat(COMMON_COLS),
    json: ['cuisines', 'tags', 'note', 'dietEstimate', 'hours']
  },
  Users: {
    sync: true,
    publicCols: ['id', 'rev', 'name', 'avatarPhotoId', 'avatar', 'role', 'deleted'],
    cols: ['id', 'rev', 'email', 'name', 'avatarPhotoId', 'avatar', 'lang', 'role', 'status', 'requestNote',
      'notify', 'saved', 'approvedAt', 'lastSeenAt'].concat(COMMON_COLS),
    json: ['notify', 'saved', 'avatar']
  },
  AuthTokens: {
    sync: false,
    cols: ['id', 'rev', 'type', 'tokenHash', 'codeHash', 'userId', 'email', 'expiresAt', 'attempts', 'createdAt', 'usedAt',
      'deviceName', 'deviceKey'],
    json: []
  },
  /** Encrypted sync messages kept for a device that is offline (only if the sender allowed it). */
  DeviceInbox: {
    sync: false,
    cols: ['id', 'rev', 'userId', 'toDevice', 'fromDevice', 'data', 'at', 'expiresAt'],
    json: []
  },
  Feedback: {
    sync: false,
    cols: ['id', 'rev', 'userId', 'area', 'kind', 'rating', 'text', 'lang', 'status', 'createdAt', 'updatedAt', 'mailedAt'],
    json: []
  },
  Menus: {
    sync: true,
    cols: ['id', 'rev', 'placeId', 'method', 'sources', 'menuDate', 'currency'].concat(COMMON_COLS),
    json: ['sources']
  },
  Dishes: {
    sync: true,
    cols: ['id', 'rev', 'placeId', 'menuId', 'key', 'section', 'course', 'nameOrig', 'name', 'description', 'price',
      'ingredients', 'diet', 'conceptKey', 'image'].concat(COMMON_COLS),
    json: ['section', 'name', 'description', 'ingredients', 'diet']
  },
  Recipes: {
    sync: true,
    cols: ['id', 'rev', 'title', 'lang', 'description', 'conceptKey', 'cuisines', 'tags', 'course', 'servings', 'prepMin',
      'cookMin', 'diet', 'parentId', 'parentVersion', 'version', 'sourceUrl', 'image'].concat(COMMON_COLS),
    json: ['title', 'description', 'cuisines', 'tags', 'diet']
  },
  RecipeVersions: {
    sync: true,
    cols: ['id', 'rev', 'recipeId', 'version', 'data', 'changeNote'].concat(COMMON_COLS),
    json: ['data', 'changeNote']
  },
  Glossary: {
    sync: true,
    cols: ['id', 'rev', 'type', 'name', 'wiki', 'foodId'].concat(COMMON_COLS),
    json: ['name', 'wiki']
  },
  CustomFoods: {
    sync: true,
    cols: ['id', 'rev', 'name', 'nutrients', 'portions', 'gml', 'diet'].concat(COMMON_COLS),
    json: ['name', 'nutrients', 'portions']
  },
  Photos: {
    sync: true,
    cols: ['id', 'rev', 'targetType', 'targetId', 'conceptKey', 'driveFileId', 'width', 'height', 'caption', 'source', 'hash'].concat(COMMON_COLS),
    json: ['caption']
  },
  Ratings: {
    sync: true,
    cols: ['id', 'rev', 'targetType', 'targetId', 'userId', 'overall', 'details', 'diets'].concat(COMMON_COLS),
    json: ['details', 'diets']
  },
  Comments: {
    sync: true,
    cols: ['id', 'rev', 'targetType', 'targetId', 'parentId', 'kind', 'text', 'data'].concat(COMMON_COLS),
    json: ['data']
  },
  /*
   * Grocery prices: shared with the group without names (the author sits in private columns, needed for
   * limits and for deleting one's own receipt). Scope "prices": own revision counter and snapshot, members
   * only, loaded by the price pages, so the public sync doesn't grow with them.
   */
  Stores: {
    sync: true,
    scope: 'prices',
    publicCols: ['id', 'rev', 'chain', 'branch', 'address', 'postcode', 'city', 'country', 'currency', 'deleted'],
    cols: ['id', 'rev', 'chain', 'branch', 'address', 'postcode', 'city', 'country', 'currency'].concat(COMMON_COLS),
    json: []
  },
  Products: {
    sync: true,
    scope: 'prices',
    publicCols: ['id', 'rev', 'name', 'brand', 'size', 'unit', 'loose', 'food', 'aisle', 'aliases', 'deleted'],
    cols: ['id', 'rev', 'name', 'brand', 'size', 'unit', 'loose', 'food', 'aisle', 'aliases'].concat(COMMON_COLS),
    json: ['name', 'aliases']
  },
  Prices: {
    sync: true,
    scope: 'prices',
    publicCols: ['id', 'rev', 'storeId', 'productId', 'date', 'price', 'qty', 'unitPrice', 'per', 'regular', 'currency', 'source', 'deleted'],
    cols: ['id', 'rev', 'storeId', 'productId', 'date', 'price', 'qty', 'unitPrice', 'per', 'regular', 'currency', 'source'].concat(COMMON_COLS),
    json: []
  },
  Notifications: {
    sync: false,
    cols: ['id', 'rev', 'userId', 'type', 'targetType', 'targetId', 'actorId', 'priority', 'data', 'readAt', 'emailedAt', 'createdAt'],
    json: ['data']
  },
  History: {
    sync: true,
    cols: ['id', 'rev', 'targetType', 'targetId', 'field', 'oldValue', 'newValue', 'createdAt', 'createdBy'],
    json: ['oldValue', 'newValue']
  }
};

/** Tables of the public sync (the price tables have their own scope, see Db.js). */
function syncTables_() {
  return scopeTables_('main');
}

/** Script Properties: SHEET_ID, ADMIN_EMAIL, APP_URL (set by hand); TOKEN_PEPPER, REV, EPOCH (set by setup). */
function prop_(key) {
  return PropertiesService.getScriptProperties().getProperty(key);
}

function requireProp_(key) {
  var value = prop_(key);
  if (!value) throw new Error('Script property ' + key + ' is not set. Run setup() first.');
  return value;
}
