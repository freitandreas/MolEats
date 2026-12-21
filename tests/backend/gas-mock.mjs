// In-memory mocks of the Apps Script services the backend uses; loads all backend .js files into a VM context.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash, createHmac, randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import vm from 'node:vm';

const BACKEND = fileURLToPath(new URL('../../backend', import.meta.url));

export function createGas(dir = BACKEND) {
  const tabs = {};
  const props = new Map([['SHEET_ID', 'x'], ['ADMIN_EMAIL', 'admin@example.com'], ['APP_URL', 'https://example.github.io/MolEats/']]);
  const cache = new Map();
  const mails = [];
  const drive = new Map();
  const web = {}; // url → {code, headers, body, throws}
  const fetched = [];
  const stats = { sheetReads: 0, quota: 100 };
  const triggers = ['onSheetEdit', 'onSheetChange', 'cleanupAuthTokens', 'mailNotifications'];

  const tabName = (range) => range.replace(/^'([^']+)'.*$/, '$1').replace(/!.*$/, '');
  const writeAt = (range, values) => {
    const m = /^'([^']+)'!([A-Z]+)(\d+)$/.exec(range);
    const col = [...m[2]].reduce((n, c) => n * 26 + c.charCodeAt(0) - 64, 0) - 1;
    const row0 = Number(m[3]) - 1;
    const t = tabs[m[1]];
    values.forEach((vals, k) => {
      while (t.length <= row0 + k) t.push([]);
      vals.forEach((v, i) => (t[row0 + k][col + i] = v));
    });
  };
  const mustExist = (range) => {
    if (!tabs[tabName(range)]) throw new Error(`Unable to parse range: ${range}`);
  };
  // SpreadsheetApp, as far as ensureTabs_ and withTabs_ use it.
  const sheetOf = (name) => ({
    getName: () => name,
    getLastRow: () => trimmed(tabs[name]).length,
    getLastColumn: () => (trimmed(tabs[name].slice(0, 1))[0] || []).length,
    getMaxColumns: () => Math.max(26, (tabs[name][0] || []).length),
    insertColumnsAfter: () => {},
    setFrozenRows: () => {},
    getRange: (row, col, rows, cols) => ({
      getValues: () => Array.from({ length: rows }, (_, k) => Array.from({ length: cols }, (_, i) => tabs[name][row - 1 + k]?.[col - 1 + i] ?? '')),
      setValues: (values) =>
        values.forEach((vals, k) => {
          while (tabs[name].length < row + k) tabs[name].push([]);
          vals.forEach((v, i) => (tabs[name][row - 1 + k][col - 1 + i] = v));
        }),
      setFontWeight: () => {},
    }),
  });
  const spreadsheet = {
    getSheetByName: (name) => (tabs[name] ? sheetOf(name) : null),
    insertSheet: (name) => {
      if (tabs[name]) throw new Error(`A sheet with the name "${name}" already exists.`);
      tabs[name] = [];
      stats.tabsCreated = (stats.tabsCreated || 0) + 1;
      return sheetOf(name);
    },
    getSheets: () => Object.keys(tabs).map(sheetOf),
    deleteSheet: (sh) => delete tabs[sh.getName()],
  };
  // Sheets API drops trailing empty rows and trailing empty cells.
  const trimmed = (rows) => {
    const out = rows.map((r) => {
      const c = [...r];
      while (c.length && (c[c.length - 1] === '' || c[c.length - 1] === undefined)) c.pop();
      return c.map((v) => (v === undefined ? '' : v));
    });
    while (out.length && !out[out.length - 1].length) out.pop();
    return out;
  };

  const fetchOne = (url, opts) => {
    fetched.push({ url, opts });
    const r = web[url];
    if (!r) throw new Error('DNS error: ' + url);
    if (r.throws) throw new Error(r.throws);
    const bytes = typeof r.body === 'string' ? [...Buffer.from(r.body, 'utf8')] : r.body;
    return {
      getResponseCode: () => r.code ?? 200,
      getAllHeaders: () => r.headers ?? {},
      getContentText: () => Buffer.from(bytes.map((b) => b & 0xff)).toString('utf8'),
      getContent: () => bytes.map((b) => (b > 127 ? b - 256 : b)),
    };
  };

  const ctx = {
    console,
    Sheets: {
      Spreadsheets: {
        Values: {
          batchGet(_id, opts) {
            stats.sheetReads++;
            opts.ranges.forEach(mustExist); // like the API: one missing tab fails the whole read
            return { valueRanges: opts.ranges.map((r) => ({ values: trimmed(tabs[tabName(r)]) })) };
          },
          get(_id, range) {
            stats.headerReads = (stats.headerReads || 0) + 1;
            if (!/!1:1$/.test(range)) throw new Error('mock: only header reads supported, got ' + range);
            mustExist(range);
            return { values: trimmed(tabs[tabName(range)]).slice(0, 1) };
          },
          append(body, _id, range, opts) {
            if (opts.valueInputOption !== 'RAW') throw new Error('append must be RAW');
            mustExist(range);
            const t = tabs[tabName(range)];
            const last = trimmed(t).length;
            t.splice(last, 0, ...body.values.map((r) => [...r]));
          },
          batchUpdate(body) {
            if (body.valueInputOption !== 'RAW') throw new Error('update must be RAW');
            for (const d of body.data) writeAt(d.range, d.values);
          },
          update(body, _id, range, opts) {
            if (opts.valueInputOption !== 'RAW') throw new Error('update must be RAW');
            writeAt(range, body.values);
          },
        },
      },
    },
    PropertiesService: {
      getScriptProperties: () => ({
        getProperty: (k) => (props.has(k) ? props.get(k) : null),
        setProperty: (k, v) => props.set(k, String(v)),
        setProperties: (o) => Object.entries(o).forEach(([k, v]) => props.set(k, String(v))),
        getProperties: () => Object.fromEntries(props),
        deleteProperty: (k) => props.delete(k),
      }),
    },
    CacheService: {
      getScriptCache: () => ({
        get: (k) => cache.get(k) ?? null,
        getAll: (ks) => Object.fromEntries(ks.filter((k) => cache.has(k)).map((k) => [k, cache.get(k)])),
        put: (k, v) => cache.set(k, v),
        putAll: (o) => Object.entries(o).forEach(([k, v]) => cache.set(k, v)),
        remove: (k) => cache.delete(k),
        removeAll: (ks) => ks.forEach((k) => cache.delete(k)),
      }),
    },
    LockService: { getScriptLock: () => ({ tryLock: () => true, releaseLock() {} }) },
    Utilities: {
      getUuid: () => randomUUID(),
      computeHmacSha256Signature: (v, key) => [...createHmac('sha256', key).update(v).digest()].map((b) => (b > 127 ? b - 256 : b)),
      base64EncodeWebSafe: (bytes) => Buffer.from(bytes.map((b) => b & 0xff)).toString('base64url') + '=',
      base64Encode: (bytes) => Buffer.from(bytes.map((b) => b & 0xff)).toString('base64'),
      base64Decode: (s) => [...Buffer.from(s, 'base64')].map((b) => (b > 127 ? b - 256 : b)),
      newBlob: (bytes, type, name) => ({ bytes, type, name }),
      DigestAlgorithm: { MD5: 'md5' },
      // only the patterns the scripts use: H (hour 0–23), u (weekday 1 = Monday … 7 = Sunday)
      formatDate: (date, tz, pattern) => {
        const part = (o) => new Intl.DateTimeFormat('en-US', { timeZone: tz, ...o }).format(date);
        if (pattern === 'H') return String(Number(part({ hour: 'numeric', hourCycle: 'h23' })));
        if (pattern === 'u') return String(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'].indexOf(part({ weekday: 'short' })) + 1);
        throw new Error('formatDate pattern not mocked: ' + pattern);
      },
      computeDigest: (alg, bytes) => [...createHash(alg).update(Buffer.from(bytes.map((b) => b & 0xff))).digest()].map((b) => (b > 127 ? b - 256 : b)),
    },
    MailApp: {
      getRemainingDailyQuota: () => stats.quota,
      sendEmail: (m) => {
        if (stats.quota < 1) throw new Error('quota');
        stats.quota--;
        mails.push(m);
      },
    },
    Drive: {
      Files: {
        create: (res, blob) => {
          const id = 'f' + (drive.size + 1);
          drive.set(id, { ...res, blob, trashed: false, perms: [] });
          return { id };
        },
        get: (id) => {
          if (!drive.has(id)) throw new Error('not found');
          return { id, trashed: drive.get(id).trashed };
        },
        update: (res, id) => Object.assign(drive.get(id), res),
      },
      Permissions: { create: (res, id) => drive.get(id).perms.push(res) },
    },
    UrlFetchApp: {
      fetch: (url, opts) => fetchOne(url, opts),
      // Like Apps Script: one failing host fails the whole batch.
      fetchAll: (reqs) => {
        stats.fetchAll = (stats.fetchAll || 0) + 1;
        const out = reqs.map((r) => {
          try { return fetchOne(r.url, r); } catch (e) { return e; }
        });
        const err = out.find((r) => r instanceof Error);
        if (err) throw err;
        return out;
      },
    },
    SpreadsheetApp: { openById: () => spreadsheet },
    ScriptApp: {
      getProjectTriggers: () => triggers.map((h) => ({ getHandlerFunction: () => h, getEventType: () => (h === 'cleanupAuthTokens' || h === 'mailNotifications' ? 'CLOCK' : 'ON_EDIT') })),
    },
    ContentService: {
      MimeType: { JSON: 'json', TEXT: 'text' },
      createTextOutput: (s) => ({ setMimeType() { return this; }, content: s }),
    },
  };
  vm.createContext(ctx);
  for (const f of readdirSync(dir).filter((f) => f.endsWith('.js'))) vm.runInContext(readFileSync(`${dir}/${f}`, 'utf8'), ctx, { filename: f });

  for (const [t, def] of Object.entries(ctx.SCHEMA)) tabs[t] = [def.cols.slice()];
  props.set('TOKEN_PEPPER', 'pepper');
  props.set('REV', '0');
  props.set('EPOCH', 'ep1');
  props.set('PHOTO_FOLDER_ID', 'folder1');

  const post = (obj) => JSON.parse(ctx.doPost({ postData: { contents: typeof obj === 'string' ? obj : JSON.stringify(obj) } }).content);
  const run = (code) => vm.runInContext(code, ctx);
  return { ctx, tabs, props, cache, mails, drive, stats, post, run, web, fetched, triggers };
}

export const assert = (cond, msg) => {
  if (!cond) throw new Error('FAIL: ' + msg);
  console.log('ok -', msg);
};
