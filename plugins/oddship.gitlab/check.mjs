// SPDX-License-Identifier: MIT
// Run with Pi Roam's testing preload. Temporary vault, synthetic identities and mocked provider HTTP only.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BACKGROUND_CONTEXT, until, withAbortSignal } from '@earendil-works/pi-roam/v1';
import { OneThing } from '@earendil-works/pi-roam/v1/server';
import { owner, person, Place, TEST_PLACES, testServer, thingsStore, within } from '@earendil-works/pi-roam/v1/testing';
import { Kind, Manage } from './kit/contract.ts';
import { limits, matches } from './kit/limits.ts';
import { provider } from './plugin.ts';

const ctx = withAbortSignal(AbortSignal.timeout(45000), BACKGROUND_CONTEXT);
const channel = 'c'.repeat(26);
const vm = randomUUID();
const email = ['fixture', 'example.org'].join('@');
const [scope, identity, data] = {
  GitHub: ['team/project', { login: 'fixture' }, { full_name: 'team/project' }],
  Gitea: ['team/project', { login: 'fixture' }, { full_name: 'team/project' }],
  GitLab: ['team/project', { username: 'fixture' }, { path_with_namespace: 'team/project' }],
  Nomad: ['default/job', { AccessorID: 'test-key' }, { ID: 'job', Namespace: 'default' }],
  Dummie: [vm, { username: 'fixture' }, { id: vm, name: 'fixture' }],
  Mattermost: [channel, { username: 'fixture' }, { id: channel, name: 'fixture' }],
  LogChef: ['1/2', { data: { user: { email } } }, { data: { id: 2, team_id: 1 } }],
  BureauCat: ['EX', { username: 'fixture' }, { project_key: 'EX' }],
}[provider.name];
const origin = provider.fixedOrigin ?? 'https://api.example.org';
const token = (provider.name === 'Dummie' ? 'dpat_' : '') + randomUUID();
if (provider.name === 'Nomad') identity.SecretID = token;
const summary = provider.operations.summary.request(scope, { operation: 'summary' });
const writes = Object.keys(provider.operations).filter((key) => key !== 'push' && provider.operations[key].write);
const reviewInput = (operation) => ({ operation, item: '3', text: 'Reviewed message' });

// Policies cross a plugin boundary: type annotations cannot validate their runtime shape.
const policy = (changes) => ({
  plugin: 'example.policy',
  value: { operations: ['summary'], scopes: [scope], ...changes },
});
const managed = limits(provider, [policy({})]);
assert.ok(managed.provider.valid(scope));
assert.deepEqual(Object.keys(managed.provider.operations), ['summary']);
const revision = managed.key + randomUUID();
assert.ok(matches(managed, revision));
assert.ok(!matches(limits(provider, []), revision));
assert.equal(limits(provider, [policy({}), policy({})]).provider, null);
for (const scopes of [null, false, scope, {}, [null], [42], ['../invalid']]) {
  const invalid = limits(provider, [policy({ scopes })]);
  assert.equal(invalid.provider, null, 'malformed policy must block access');
  assert.ok(!matches(invalid, revision));
}
const empty = limits(provider, [policy({ scopes: [] })]);
assert.ok(!empty.provider?.valid(scope));
assert.ok(!matches(empty, revision));

const original = globalThis.fetch;
const calls = [];
let expectedWrite;
let rejectWrite = false;
let server;
try {
  server = await testServer({ plugins: [import.meta.dirname, TEST_PLACES] }, ctx);
  globalThis.fetch = async (url, init) => {
    calls.push(init.method);
    assert.equal(init.redirect, 'error');
    for (const [header, value] of Object.entries(provider.auth(token))) assert.equal(init.headers[header], value);
    if (init.method === 'POST') {
      assert.ok(expectedWrite);
      assert.equal(url, origin + expectedWrite.path);
      assert.deepEqual(JSON.parse(init.body), expectedWrite.body);
      expectedWrite = undefined;
      if (rejectWrite) throw Error('Simulated lost reply');
      return Response.json({});
    }
    assert.equal(init.method, 'GET');
    if (url === origin + provider.identity.path) return Response.json(identity);
    assert.equal(url, origin + summary.path);
    return Response.json({ ...data, extra: 'not-for-display' });
  };
  await server.host.root(async (root) => {
    const vault = await root.get(OneThing, { kind: 'pi.secrets.file' });
    await until(vault.thing, Boolean, within('test vault', root));
  }, ctx);
  const db = await thingsStore(server.host, ctx);
  const me = await owner(server, ctx);
  const by = { kind: 'person', person: me.person };
  const place = (name, workspace = db.pi) => db.makeWorkspace({ kind: Place.name, workspace, name, input: {}, by }, ctx);
  const destination = await place('Destination');
  const workspace = await place('Example', destination);
  const session = await place('Child', workspace);
  const thing = await db.make({ kind: Kind.name, workspace, name: provider.name, input: {}, by }, ctx);
  let moveRevision;
  const client = await server.client(me, ctx);
  const guest = await server.client(await person(server, { name: 'Guest', in: [workspace, destination] }, ctx), ctx);
  const viewer = await server.client(
    await person(server, { name: 'Viewer', in: [workspace], role: 'viewer' }, ctx),
    ctx,
  );
  const party = { kind: 'agent', session };
  await db.setRole({ workspace: session, party, role: 'editor', source: { kind: 'manual' }, by }, ctx);
  const worker = { kind: 'worker', session };
  const asAgent = (fn) =>
    server.host.root(async (root) => fn(await root.get(Kind.contract, { workspace: session, thing }), root), ctx, {
      principal: worker,
    });
  const asGuest = (where, fn) =>
    guest.root(async (root) => fn(await root.get(Kind.contract, { workspace: where, thing }), root), ctx);
  const read = (ref, revision, root) => ref.run({ revision, input: { operation: 'summary' } }, root);
  await client.root(async (root) => {
    const api = await root.get(Manage, {});
    const ref = await root.get(Kind.contract, { workspace, thing });
    const configure = async (changes) => {
      const revision = ref.grant.value.revision;
      const grant = {
        scope,
        origin,
        revision,
        identity: '',
        operations: ['summary'],
        shared: false,
        agents: false,
        expires: 0,
        ...changes,
      };
      await api.configure({ workspace, thing, token, grant }, root);
      return (await until(ref.grant, (row) => row.revision !== revision, within('new grant', root))).revision;
    };
    for (const invalid of [
      { scope: '../invalid' },
      { operations: ['constructor'] },
      { shared: true, requests: true, operations: ['summary', 'push'] }, // no transport installed
      { agents: true },
      { origin: 'http://api.example.org' },
      { expires: Date.now() - 1 },
    ]) {
      await assert.rejects(() => configure(invalid));
    }
    assert.deepEqual(calls, []);
    const personal = await configure({});
    await assert.rejects(() => ref.run({ revision: personal, input: { operation: 'other' } }, root));
    const result = await read(ref, personal, root);
    assert.deepEqual(JSON.parse(result), summary.project(data));
    assert.ok(!JSON.stringify([ref.grant.value, ref.audit.value, result]).includes(token));
    await asGuest(workspace, async (other, c) => {
      assert.equal(other.grant.value.scope, '');
      await assert.rejects(() => read(other, personal, c));
    });
    assert.deepEqual(calls, ['GET', 'GET']);
    const shared = await configure({ shared: true, operations: ['summary', ...writes] });
    await assert.rejects(() => read(ref, personal, root));
    await viewer.root(async (c) => {
      const other = await c.get(Kind.contract, { workspace, thing });
      assert.equal(other.run, undefined);
      assert.equal(other.decide, undefined);
    }, ctx);
    await asAgent(async (other, c) => {
      assert.equal(other.grant.value.scope, '');
      await assert.rejects(() => read(other, shared, c));
    });
    assert.equal(calls.length, 3);
    await asGuest(workspace, async (other, c) => {
      assert.equal(other.decide, undefined);
      await until(other.grant, (g) => g.revision === shared, within('shared grant', c));
      assert.equal(other.grant.value.scope, scope);
      assert.ok(!JSON.stringify(other.grant.value).includes(email));
      if (provider.name === 'LogChef') assert.equal(other.grant.value.identity, 'LogChef account');
      assert.equal(await read(other, shared, c), result);
      for (const operation of writes) {
        for (const fail of [false, true]) {
          const input = reviewInput(operation);
          const before = calls.length;
          await other.run({ revision: shared, input }, c);
          const [ticket] = await until(ref.pending, (list) => list.length === 1, within('approval request', root));
          assert.deepEqual(ticket.input, input);
          assert.equal(calls.length, before);
          const decide = () => ref.decide({ id: ticket.id, approve: true }, root);
          expectedWrite = provider.operations[operation].request(scope, input);
          rejectWrite = fail;
          if (fail) await assert.rejects(decide);
          else await decide();
          await assert.rejects(decide);
          assert.equal(expectedWrite, undefined);
          assert.deepEqual(calls.slice(before), ['POST']);
          await until(ref.pending, (list) => !list.length, within('consumed approval', root));
        }
      }
    });
    const enabled = await configure({ shared: true, agents: true, expires: Date.now() + 1500 });
    await asAgent(async (other, c) => {
      await until(other.grant, (g) => g.revision === enabled, within('agent opt-in', c));
      assert.equal(await read(other, enabled, c), result);
      await until(other.grant, (g) => !g.revision, within('expired agent grant', c));
      const before = calls.length;
      await assert.rejects(() => read(other, enabled, c));
      assert.equal(calls.length, before);
    });
    const active = await configure({});
    await api.revoke({ workspace, thing, revision: active }, root);
    await until(ref.grant, (row) => !row.scope, within('revocation', root));
    await assert.rejects(() => read(ref, active, root));
    moveRevision = await configure({ shared: true, agents: true });
  }, ctx);
  const beforeMove = calls.length;
  // Moving up the tree leaves the inherited role in place, but cannot carry a grant with it.
  await asAgent(async (other, c) => {
    await until(other.grant, (g) => g.revision === moveRevision, within('inherited grant', c));
    await db.move({ from: workspace, workspace: destination, thing }, ctx);
    await until(other.grant, (g) => !g.revision, within('suspended after move', c));
    assert.equal(other.grant.value.identity, '');
    await assert.rejects(() => read(other, moveRevision, c));
  });
  await client.root(async (root) => {
    const moved = await root.get(Kind.contract, { workspace: destination, thing });
    await until(moved.grant, (g) => g.revision === moveRevision, within('moved grant', root));
    assert.deepEqual(moved.grant.value.operations, []);
    await assert.rejects(() => read(moved, moveRevision, root));
  }, ctx);
  await asGuest(destination, async (other, c) => {
    assert.equal(other.grant.value.scope, '');
    assert.equal(other.grant.value.identity, '');
    assert.deepEqual(other.grant.value.operations, []);
    await assert.rejects(() => read(other, moveRevision, c));
  });
  assert.equal(calls.length, beforeMove);
  assert.deepEqual(server.errors, []);
  console.log(provider.name, 'passed');
} finally {
  globalThis.fetch = original;
  await server?.stop(ctx);
}
