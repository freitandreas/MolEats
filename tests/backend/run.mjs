// Runs every backend check against the Apps Script files in ../../backend (mocked services, no network).
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('.', import.meta.url));
let failed = 0;
for (const name of ['core', 'auth', 'contrib', 'menu', 'pictures', 'recipes', 'devices', 'prices', 'status', 'notify']) {
  const r = spawnSync(process.execPath, [`${dir}${name}.mjs`], { encoding: 'utf8' });
  const checks = (r.stdout.match(/^ok - /gm) || []).length;
  if (r.status === 0) console.log(`pass  ${name} (${checks} checks)`);
  else {
    failed++;
    console.log(`FAIL  ${name} after ${checks} checks\n${(r.stdout + r.stderr).split('\n').slice(-12).join('\n')}`);
  }
}
process.exit(failed ? 1 : 0);
