// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import logchef from './providers/logchef.ts';

const identity = (email) => logchef.identity.parse({ data: { user: { email } } });

test('validated account addresses never become grant labels', () => {
  for (const name of ['first', 'second']) {
    assert.equal(identity(`${name}@example.org`), 'LogChef account');
  }
});

test('invalid identity responses still fail closed', () => {
  for (const email of [undefined, null, 42, 'invalid', 'bad address']) assert.throws(() => identity(email));
  assert.throws(() => logchef.identity.parse({ error: true }));
});
