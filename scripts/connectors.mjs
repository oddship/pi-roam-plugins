// SPDX-License-Identifier: MIT
// Author once; ship source copies so a single folder is still installable.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const service = ['nomad', 'bureaucat', 'dummie', 'logchef', 'mattermost'];
const git = ['github', 'gitlab', 'gitea'];
const shared = ['ui.tsx', 'ui.module.css', ...['limits', 'network', 'permissions', 'problems', 'policy', 'registry', 'result', 'saved', 'types'].map(name => `kit/${name}.ts`)];
const shell = ['server.ts', 'worker.ts', 'web.tsx', 'kit/contract.ts', 'check.mjs', 'plugin.ts'];
const path = (id, file) => join(import.meta.dirname, '..', 'plugins', `oddship.${id}`, file);
const read = (id, file) => readFileSync(path(id, file), 'utf8');
const write = process.argv[2] === '--write';
if (process.argv.length !== (write ? 3 : 2)) throw Error('Usage: node scripts/connectors.mjs [--write]');
let drift = 0;
function sync(id, file, expected) {
  const target = path(id, file);
  try { if (read(id, file) === expected) return; }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (write) writeFileSync(target, expected);
  console.log(`${write ? 'Updated' : 'Drift'}: ${id}/${file}`);
  drift++;
}
for (const id of [...service, ...git.slice(1)]) {
  for (const file of shared) sync(id, file, read('github', file));
}
for (const id of service.slice(1)) {
  for (const file of shell) {
    const source = read('nomad', file);
    sync(id, file, file === 'plugin.ts' ? source.replaceAll('nomad', id) : source);
  }
}
for (const id of git) sync(id, 'kit/push-errors.ts', read('access', 'push-errors.ts'));
for (const id of git.slice(1)) {
  for (const file of shell) {
    const source = execFileSync(process.execPath, [path('github', 'family.mjs'), id, file], { encoding: 'utf8' });
    sync(id, file, source);
  }
  sync(id, 'kit/git.ts', read('github', 'kit/git.ts'));
}
sync('gitea', 'kit/repository.ts', read('github', 'kit/repository.ts'));
if (drift && !write) process.exitCode = 1;
else console.log('Eight standalone connector packages match the shared kit.');
