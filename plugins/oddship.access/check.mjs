// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { BACKGROUND_CONTEXT, until, withAbortSignal } from '@earendil-works/pi-roam/v1';
import { OneThing } from '@earendil-works/pi-roam/v1/server';
import {
  owner,
  person,
  Place,
  TEST_PLACES,
  testServer,
  thingsStore,
  within,
} from '@earendil-works/pi-roam/v1/testing';
import { Agent, Owner } from './plugin.ts';
import { Book } from './book.ts';

const offer = {
  service: 'Fixture',
  thing: 'resource',
  scope: 'demo',
  revision: 'one',
  reads: ['list'],
  writes: ['post'],
  direct: true,
  expires: 0,
};
const draft = {
  service: offer.service,
  scope: offer.scope,
  mode: 'write',
  reason: 'Test',
  operations: ['list', 'post'],
};
for (const mode of ['read', 'ask', 'write']) {
  const b = new Book(() => {});
  assert.throws(() => b.request({ ...offer, direct: false }, draft));
  assert.throws(() => b.request({ ...offer, writes: [] }, draft));
  assert.throws(() => b.request(offer, { ...draft, scope: 'other' }));
  assert.throws(() => b.request(offer, { ...draft, mode: 'read' }));
  assert.throws(() => b.request(offer, { ...draft, operations: ['constructor'] }));
  const { id } = b.request(offer, draft);
  assert.equal(b.tickets[0].mode, 'write');
  assert.equal(b.tickets[0].active, false);
  assert.throws(() => b.request(offer, draft));
  assert.throws(() => b.decide(id, 'allow', { ...offer, revision: 'two' }, mode, 15));
  b.decide(id, 'allow', offer, mode, 15);
  assert.deepEqual(b.tickets[0].operations, mode === 'read' ? ['list'] : draft.operations);
  assert.throws(() => b.decide(id, 'allow', offer, mode, 15));
  b.expire(Date.now() + 3600000);
  assert.deepEqual(b.tickets, []);
}
const changed = new Book(() => {});
const first = changed.request(offer, draft, '1');
changed.decide(first.id, 'allow', offer, 'write', 15);
assert.throws(() => changed.cancel(first.id, '1'));
const replacement = changed.request({ ...offer, revision: 'new' }, draft);
assert.notEqual(replacement.id, first.id);
assert.equal(changed.tickets.length, 1);
assert.equal(changed.tickets[0].active, false);
const readBook = new Book(() => {});
const read = readBook.request(offer, { ...draft, mode: undefined, operations: ['list'] });
assert.equal(readBook.tickets[0].mode, 'read');
assert.throws(() => readBook.decide(read.id, 'allow', offer, 'write', 5));
readBook.decide(read.id, 'deny');
assert.throws(() => readBook.request(offer, draft), /Do not repeat/);
assert.equal(readBook.history[0].action, 'Denied');
assert.equal(readBook.history[0].ticket, read.id);
assert.ok(!JSON.stringify(readBook.history).includes(draft.reason));
assert.throws(() => new Book(() => {}).request({ ...offer, expires: 1 }, draft), /renew/);
assert.throws(() => new Book(() => {}).request(offer, { ...draft, operations: ['bad'] }), /access_status/);
const github = { ...offer, service: 'GitHub', reads: ['summary'], writes: ['push', 'comment'],
  pushBranch: 'main', pushRepository: 'https://github.com/team/demo.git', pushFolder: '/fixture' };
for (const [source, operations, mode] of [
  [github, ['summary', 'push'], 'ask'],
  [github, ['summary', 'push', 'comment'], 'write'],
  [{ ...github, expires: Date.now() + 300000 }, ['summary', 'push'], 'write'],
  [{ ...github, service: 'GitLab' }, ['summary', 'push'], 'write'],
]) {
  const b = new Book(() => {});
  const { id } = b.request(source, { ...draft, service: source.service, operations, mode });
  assert.throws(() => b.decide(id, 'allow', source, mode, 0));
  assert.throws(() => b.decide(id, 'allow', source, 'write', 0));
  assert.equal(b.tickets[0].active, false);
}
const trusted = new Book(() => {});
const proposal = trusted.request(github, { ...draft, service: 'GitHub', operations: ['summary', 'push'] });
assert.throws(() => trusted.decide(proposal.id, 'allow', github, 'read', 0));
trusted.decide(proposal.id, 'allow', github, 'write', 0);
trusted.expire(Number.MAX_SAFE_INTEGER);
assert.equal(trusted.tickets[0].expires, 0);
trusted.reconcile([{ ...github, revision: 'replacement' }]);
assert.equal(trusted.tickets.length, 0);
console.log('Broker state passed');
if (process.argv.includes('--integration')) {
  const { Kind, Manage } = await import('../oddship.github/kit/contract.ts');
  const ctx = withAbortSignal(AbortSignal.timeout(45000), BACKGROUND_CONTEXT);
  let server;
  const original = globalThis.fetch;
  let posts = 0;
  try {
    server = await testServer(
      { plugins: [import.meta.dirname, import.meta.dirname + '/../oddship.github', TEST_PLACES] },
      ctx,
    );
    globalThis.fetch = async (url, init) => {
      if (init.method === 'POST') {
        assert.equal(url, 'https://api.github.com/repos/team/project/issues/3/comments');
        posts++;
        return Response.json({});
      }
      return Response.json({ login: 'fixture', full_name: 'team/project' });
    };
    await server.host.root(async (root) => {
      const vault = await root.get(OneThing, { kind: 'pi.secrets.file' });
      await until(vault.thing, Boolean, within('test vault', root));
    }, ctx);
    const db = await thingsStore(server.host, ctx);
    const me = await owner(server, ctx);
    const by = { kind: 'person', person: me.person };
    const place = (name, workspace = db.pi) =>
      db.makeWorkspace({ kind: Place.name, workspace, name, input: {}, by }, ctx);
    const workspace = await place('Project');
    const session = await place('Session', workspace);
    const thing = await db.make({ kind: Kind.name, workspace, name: 'Fixture', input: {}, by }, ctx);
    await db.setRole(
      { workspace: session, party: { kind: 'agent', session }, role: 'editor', source: { kind: 'manual' }, by },
      ctx,
    );
    const client = await server.client(me, ctx);
    const guest = await server.client(await person(server, { name: 'Guest', in: [workspace] }, ctx), ctx);
    const principal = { kind: 'worker', session };
    const input = {
      service: 'GitHub',
      scope: 'team/project',
      operations: ['summary', 'comment'],
      mode: 'write',
      reason: 'Review',
    };
    const write = { operation: 'comment', item: '3', text: 'Test' };
    const target = { workspace: session };
    await guest.root(async (root) => {
      await assert.rejects(() => root.get(Owner, target));
    }, ctx);
    await client.root(async (root) => {
      const manager = await root.get(Manage, {});
      const owner = await root.get(Owner, target);
      const ref = await root.get(Kind.contract, { workspace, thing });
      const configure = async (changes) => {
        const revision = ref.grant.value.revision;
        await manager.configure(
          {
            workspace,
            thing,
            token: randomUUID(),
            grant: {
              revision,
              scope: input.scope,
              identity: '',
              origin: 'https://api.github.com',
              shared: true,
              agents: false,
              expires: 0,
              operations: input.operations,
              ...changes,
            },
          },
          root,
        );
        await until(ref.grant, (g) => g.revision !== revision, within('configure', root));
      };
      await server.host.root(
        async (c) => {
          const worker = await c.get(Agent, target);
          const agent = await c.get(Kind.contract, { ...target, thing });
          await assert.rejects(() => c.get(Agent, { workspace }));
          await assert.rejects(() => configure({ requests: true, agents: true }));
          await assert.rejects(() => configure({ requests: true, shared: false }));
          await assert.rejects(() => configure({ direct: true }));
          await configure({});
          assert.deepEqual((await worker.list({}, c)).services, []);
          await configure({ requests: true });
          assert.equal((await worker.list({}, c)).services.length, 1);
          await assert.rejects(() => worker.request({ input }, c));
          await configure({ requests: true, direct: true });
          for (const mode of ['ask', 'read']) {
            const other = await place('Restricted', workspace);
            await db.setRole(
              {
                workspace: other,
                party: { kind: 'agent', session: other },
                role: 'editor',
                source: { kind: 'manual' },
                by,
              },
              ctx,
            );
            const review = await root.get(Owner, { workspace: other });
            const account = await root.get(Kind.contract, { workspace: other, thing });
            await server.host.root(
              async (child) => {
                const broker = await child.get(Agent, { workspace: other });
                const api = await child.get(Kind.contract, { workspace: other, thing });
                const { id } = await broker.request({ input }, child);
                await review.decide({ id, action: 'allow', mode, minutes: 5 }, root);
                await until(api.grant, (g) => g.revision === id, within('restricted grant', child));
                assert.equal(agent.grant.value.revision, '');
                await api.run({ revision: id, input: { operation: 'summary' } }, child);
                if (mode === 'ask') {
                  assert.match(await api.run({ revision: id, input: write }, child), /Pending/);
                  const [proposal] = await until(
                    account.pending,
                    (rows) => rows.length > 0,
                    within('review proposal', root),
                  );
                  await review.decide({ id, action: 'revoke' }, root);
                  await assert.rejects(() => account.decide({ id: proposal.id, approve: true }, root));
                } else {
                  assert.deepEqual(api.grant.value.operations, ['summary']);
                  await assert.rejects(() => api.run({ revision: id, input: write }, child));
                  await review.decide({ id, action: 'revoke' }, root);
                }
                assert.equal(posts, 0);
              },
              ctx,
              { principal: { kind: 'worker', session: other } },
            );
          }
          const pending = await worker.request({ input, conversation: '1' }, c);
          const cancel = (id, conversation = '1') => worker.cancel({ id, conversation }, c);
          await assert.rejects(cancel(pending.id, '2'));
          assert.deepEqual(await cancel(pending.id), { cancelled: true });
          await assert.rejects(cancel(pending.id));
          await assert.rejects(owner.decide({ id: pending.id, action: 'allow', mode: 'write', minutes: 5 }, root));
          const { id } = await worker.request({ input }, c);
          await assert.rejects(cancel(pending.id));
          await until(owner.tickets, (ts) => ts[0]?.id === id, within('owner review', root));
          assert.equal(agent.grant.value.revision, '');
          await assert.rejects(() => agent.run({ revision: id, input: write }, c));
          await owner.decide({ id, action: 'allow', mode: 'write', minutes: 5 }, root);
          await assert.rejects(cancel(id));
          await until(agent.grant, (g) => g.revision === id, within('session approval', c));
          await agent.run({ revision: id, input: write }, c);
          assert.equal(posts, 1);
          await owner.decide({ id, action: 'revoke' }, root);
          await assert.rejects(() => agent.run({ revision: id, input: write }, c));
          await until(agent.grant, (g) => !g.revision, within('session revoke', c));
          assert.equal(posts, 1);
        },
        ctx,
        { principal },
      );
    }, ctx);
    assert.deepEqual(server.errors, []);
    console.log('Session broker integration passed');
  } finally {
    globalThis.fetch = original;
    await server?.stop(ctx);
  }
}
