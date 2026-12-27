// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import { tokenUrl } from './setup.ts';

const scope = 'example/reading';
const url = new URL(tokenUrl(scope, ['summary', 'workflows', 'push']));
assert.equal(url.origin, 'https://github.com');
assert.equal(url.pathname, '/settings/personal-access-tokens/new');
assert.equal(url.searchParams.get('target_name'), 'example');
assert.equal(url.searchParams.get('actions'), 'read');
assert.equal(url.searchParams.get('contents'), 'write');
assert.equal(url.searchParams.has('issues'), false);
const minimal = new URL(tokenUrl(scope, ['summary']));
assert.equal(minimal.searchParams.has('contents'), false);
assert.equal(minimal.searchParams.has('actions'), false);
for (const invalid of ['example', 'example/..', 'example/name?contents=write', 'https://example.org/a'])
  assert.equal(tokenUrl(invalid, ['push']), undefined);
console.log('GitHub token link checks passed');
