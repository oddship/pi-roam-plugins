// SPDX-License-Identifier: MIT
// The GitHub package is the authoring source for the common Git connector shell.
// Standalone plugin installations must never need imports from a sibling checkout.
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import assert from 'node:assert/strict';

const common = ['server.ts', 'worker.ts', 'web.tsx', 'kit/contract.ts', 'kit/result.ts', 'check.mjs', 'plugin.ts'];
const targets = ['gitea', 'gitlab'];
function render(service, file) {
  assert.ok(targets.includes(service) && common.includes(file));
  const source = readFileSync(join(import.meta.dirname, file), 'utf8');
  if (file !== 'plugin.ts') return source
    .replace('Point to Approve and push in chat and wait for the owner.', 'Wait for the owner to approve the exact push separately.')
    .replace(/^\/\/ GitHub only\n[\s\S]*?^\/\/ End GitHub only\n/gm, '')
    .replace(/^    \{\/\* GitHub only \*\/\}\n[\s\S]*?^    \{\/\* End GitHub only \*\/\}\n/gm, '');
  return source
    .replace('./providers/github.ts', `./providers/${service}.ts`)
    .replace('oddship.github', `oddship.${service}`);
}
const args = process.argv.slice(2);
if (args.length) {
  assert.equal(args.length, 2);
  process.stdout.write(render(args[0], args[1]));
} else {
  for (const service of targets)
    for (const file of common) {
      const artifact = join(import.meta.dirname, '..', `oddship.${service}`, file);
      assert.ok(readFileSync(artifact, 'utf8') === render(service, file), `Package drift: ${service}/${file}`);
    }
  console.log('Git connector packages match the shared source');
}
