// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import mattermost from './providers/mattermost.ts';

const scope = 'c'.repeat(26);
const request = (operation) => mattermost.operations[operation].request(scope, { operation });

test('identity and channel requests use distinct Mattermost v4 resources', () => {
  assert.deepEqual(mattermost.identity.path.split('/'), ['', 'api', 'v4', 'users', 'me']);
  const base = `/api/v4/channels/${scope}`;
  assert.equal(request('summary').path, base);
  assert.equal(request('messages').path, `${base}/posts?page=0&per_page=10`);
  assert.equal(request('pins').path, `${base}/pinned`);
});

test('channel projections reject mismatched channels even in off-page context', () => {
  const id = 'p'.repeat(26);
  const other = 'x'.repeat(26);
  assert.throws(() => request('summary').project({ id: other }), /Channel mismatch/);
  for (const op of ['messages', 'pins']) {
    assert.throws(() => request(op).project({ order: [], posts: { [id]: { id, channel_id: other } } }), /Post mismatch/);
  }
});
