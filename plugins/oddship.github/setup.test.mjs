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

import { pendingPush, pushSubject, livePush } from './push-review.ts';
const id = '12345678-1234-4234-8234-123456789abc';
const push = { id, input: { operation: 'push' }, expires: 500, preview: '{}' };
assert.equal(pushSubject(pendingPush(id)).id, id);
assert.equal(pushSubject('Verified refs/heads/example at ' + id).id, '');
assert.equal(pushSubject(undefined).id, '');
assert.equal(livePush([{ ...push, id: 'other' }, push], id, 100), push);
assert.equal(livePush([push], id, 500), undefined);
assert.equal(livePush([push], 'another', 100), undefined);
assert.equal(livePush([{ ...push, preview: undefined }], id, 100), undefined);
assert.equal(livePush([{ ...push, input: { operation: 'comment' } }], id, 100), undefined);
console.log('Inline push request isolation and expiry checks passed');
