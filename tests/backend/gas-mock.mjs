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
            return { valueRanges: opts.ranges.map((r) => ({ values: trimmed(tabs[tabName(r)] || []) })) };
          },
          get(_id, range) {
            stats.headerReads = (stats.headerReads || 0) + 1;
            if (!/!1:1$/.test(range)) throw new Error('mock: only header reads supported, got ' + range);
            return { values: trimmed(tabs[tabName(range)] || []).slice(0, 1) };
          },
          append(body, _id, range, opts) {
            if (opts.valueInputOption !== 'RAW') throw new Error('append must be RAW');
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
  return { ctx, tabs, props, cache, mails, drive, stats, post, run, web, fetched };
}

export const assert = (cond, msg) => {
  if (!cond) throw new Error('FAIL: ' + msg);
  console.log('ok -', msg);
};
