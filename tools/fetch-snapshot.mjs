// Fetches the public data from the Apps Script API and writes it as the first-visit snapshot.
// Usage: node tools/fetch-snapshot.mjs <output file>   (reads VITE_API_URL from the env or frontend/.env)
// Exits non-zero without touching the file if anything looks wrong, so the build keeps the old snapshot.
import { readFile, writeFile } from 'node:fs/promises';

const out = process.argv[2];
if (!out) throw new Error('Usage: node tools/fetch-snapshot.mjs <output file>');

let apiUrl = process.env.VITE_API_URL || '';
if (!apiUrl) {
  const env = await readFile(new URL('../frontend/.env', import.meta.url), 'utf8').catch(() => '');
  apiUrl = /^VITE_API_URL=(.*)$/m.exec(env)?.[1]?.trim() ?? '';
}
if (!/^https:\/\/script\.google\.com\/macros\/s\/[\w-]+\/exec$/.test(apiUrl)) {
  console.error('No valid VITE_API_URL; keeping the existing snapshot.');
  process.exit(1);
}

const res = await fetch(apiUrl, {
  method: 'POST',
  headers: { 'Content-Type': 'text/plain;charset=utf-8' },
  body: JSON.stringify({ action: 'sync', args: { since: 0, epoch: '' } }),
  redirect: 'follow',
});
const body = await res.json().catch(() => null);
const data = body?.ok ? body.data : null;
if (!data || typeof data.rev !== 'number' || !data.tables || !Array.isArray(data.tables.Places)) {
  console.error('Unexpected API answer; keeping the existing snapshot.', res.status, JSON.stringify(body)?.slice(0, 300));
  process.exit(1);
}
await writeFile(out, JSON.stringify(data) + '\n');
console.log(`Snapshot rev ${data.rev}: ${data.tables.Places.length} places, server ${body.ms} ms`);
