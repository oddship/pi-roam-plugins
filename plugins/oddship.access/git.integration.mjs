// SPDX-License-Identifier: MIT
// Run in a separate test process. Redirect authenticated Git subprocesses to a disposable bare repository.
import assert from 'node:assert/strict';
import child, { execFileSync } from 'node:child_process';
import { syncBuiltinESMExports } from 'node:module';
import { promisify } from 'node:util';
import { randomUUID } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BACKGROUND_CONTEXT, until, withAbortSignal } from '@earendil-works/pi-roam/v1';
import { ThisDevice } from '@earendil-works/pi-roam/v1/environments';
import { OneThing } from '@earendil-works/pi-roam/v1/server';
import { SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import {
  owner,
  testServer,
  thingsStore,
  within,
  TEST_MODEL_PROVIDER,
  testModelProvider,
} from '@earendil-works/pi-roam/v1/testing';
import { Agent, Owner } from './plugin.ts';
const project = process.argv.includes('--project');
const forever = project || process.argv.includes('--forever');
const direct = forever || process.argv.includes('--direct');
const service = process.argv[2] ?? 'Gitea';
assert.ok(['GitHub', 'GitLab', 'Gitea'].includes(service));
const connector = `../oddship.${service.toLowerCase()}`;
const { Kind, Manage } = await import(`${connector}/kit/contract.ts`);

const ctx = withAbortSignal(AbortSignal.timeout(45000), BACKGROUND_CONTEXT);
const temp = mkdtempSync(join(tmpdir(), 'git-session-'));
const folder = join(temp, 'checkout');
const remote = join(temp, 'remote.git');
const origin = service === 'GitHub' ? 'https://api.github.com' : 'https://git.example.org';
const scope = service === 'GitLab' ? '42' : 'team/project';
const prefix = service === 'GitHub' ? '' : service === 'GitLab' ? '/api/v4' : '/api/v1';
const url =
  service === 'GitHub'
    ? 'https://github.com/team/project.git'
    : service === 'GitLab'
      ? `${origin}/team/sub/project.git`
      : `${origin}/${scope}.git`;
const git = (...args) =>
  execFileSync('git', args, {
    cwd: temp,
    encoding: 'utf8',
    env: {
      PATH: '/usr/bin:/bin',
      HOME: temp,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_ALLOW_PROTOCOL: 'file',
    },
  }).trim();
const original = child.execFile;
const fetchBefore = globalThis.fetch;
let server;
let pushes = 0;
let failRead = false;
try {
  git('init', '-q', '--template=', '-b', 'main', folder);
  git('init', '-q', '--bare', '--template=', '-b', 'main', remote);
  git(
    '-C',
    folder,
    '-c',
    'user.name=Fixture',
    '-c',
    'user.email=' + ['test', 'example.org'].join('@'),
    'commit',
    '-q',
    '--allow-empty',
    '-m',
    'example',
  );
  const commit = git('-C', folder, 'rev-parse', 'HEAD');
  const token = randomUUID();
  child.execFile = function (...args) {
    return original(...args);
  };
  child.execFile[promisify.custom] = async (cmd, args, opts) => {
    if (cmd !== 'git' || !opts?.env?.GIT_CONFIG_VALUE_0) return promisify(original)(cmd, args, opts);

    assert.ok(args.includes(url));
    assert.ok(!args.join(' ').includes(token));
    if (failRead && args.includes('ls-remote')) {
      throw Object.assign(Error(token), { stderr: `fatal: Authentication failed for ${url} ${token}` });
    }
    if (args.includes('push')) pushes++;
    const env = { ...opts.env, GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_COUNT: '0' };
    delete env.GIT_CONFIG_VALUE_0;
    return promisify(original)(
      cmd,
      args.map((arg) => (arg === url ? remote : arg)),
      { ...opts, env },
    );
  };
  syncBuiltinESMExports();
  server = await testServer(
    { plugins: [import.meta.dirname, join(import.meta.dirname, connector), TEST_MODEL_PROVIDER] },
    ctx,
  );
  await server.host.root(async (root) => {
    const vault = await root.get(OneThing, { kind: 'pi.secrets.file' });
    await until(vault.thing, Boolean, within('test vault', root));
  }, ctx);
  const db = await thingsStore(server.host, ctx);
  const me = await owner(server, ctx);
  const by = { kind: 'person', person: me.person };
  const machine = await server.host.root(
    async (root) => (await root.get(OneThing, { kind: ThisDevice.name })).thing.value,
    ctx,
  );
  const provider = await testModelProvider(server, { workspace: db.pi, by: me, script: ['Ready'] }, ctx);
  const parent = project ? await db.makeWorkspace({ workspace: db.pi, kind: 'pi.coding.project',
    name: 'Test project', by, input: { folder: folder } }, ctx) : db.pi;
  const makeSession = (base = parent, path = folder) => db.makeWorkspace(
    {
      workspace: base,
      kind: SessionWorkspace.name,
      by,
      name: 'Push test',
      input: {
        model: { provider, model: 'faux-1', thinking: 'off' },
        location: { kind: 'folder', location: { machine, folder: path } },
      },
    },
    ctx,
  );
  const workspace = await makeSession();
  const home = project ? parent : workspace;
  const thing = await db.make({ kind: Kind.name, workspace: home, name: service, input: {}, by }, ctx);
  let repoId = 42;
  globalThis.fetch = async (url) => {
    if (url === `${origin}${prefix}/user`) return Response.json({ login: 'fixture', username: 'fixture' });
    assert.equal(
      url,
      service === 'GitLab' ? `${origin}${prefix}/projects/42` : `${origin}${prefix}/repos/${scope}`,
    );
    return Response.json({ id: repoId, full_name: scope, path_with_namespace: 'team/sub/project' });
  };
  const sibling = project ? await makeSession() : workspace;
  let trustedId;
  const client = await server.client(me, ctx);
  await client.root(async (root) => {
    const manager = await root.get(Manage, {});
    const account = await root.get(Kind.contract, { workspace, thing });
    const review = await root.get(Owner, { workspace });
    const operations = ['summary', 'push'];
    const grant = {
      ...(direct && { pushBranch: 'main' }),
      revision: '',
      identity: '',
      scope,
      origin,
      operations,
      shared: true,
      requests: true,
      agents: false,
      expires: 0,
    };
    await assert.rejects(
      manager.configure({ workspace: home, thing, token, grant: { ...grant, requests: false, agents: true } }, root),
    );
    await manager.configure({ workspace: home, thing, token, grant }, root);
    await until(account.grant, (g) => !!g.revision, within('configured', root));
    await server.host.root(
      async (worker) => {
        const broker = await worker.get(Agent, { workspace });
        const api = await worker.get(Kind.contract, { workspace, thing });
        const mode = direct ? 'write' : 'ask';
        const input = { service, scope, operations, mode, reason: 'Publish the test branch' };
        if (!direct) await assert.rejects(broker.request({ input: { ...input, mode: 'write' } }, worker));
        const { id } = await broker.request({ input }, worker);
        if (project) {
          await until(review.tickets, ts => ts.some(t => t.id === id), within('pending request', root));
          assert.equal(review.tickets.value[0].offer.project, parent);
          await assert.rejects(review.decide({ id, action: 'allow', mode, minutes: 5, project: parent }, root));
          await assert.rejects(review.decide({ id, action: 'allow', mode, minutes: 0, project: db.pi }, root));
        }
        await review.decide({ id, action: 'allow', mode, minutes: forever ? 0 : 5, ...(project && { project: parent }) }, root);
        await until(api.grant, (g) => g.operations.includes('push'), within('session access', worker));
        if (!direct) assert.ok(!Object.hasOwn(api.grant.value, 'pushBranch'));
        const change = { operation: 'push', branch: 'main', commit };
        const propose = () => api.run({ revision: id, input: change }, worker);
        await assert.rejects(account.run({ revision: account.grant.value.revision, input: change }, root));
        failRead = true;
        await assert.rejects(propose(), error => {
          assert.match(error.message, /Could not read the remote branch before pushing. Git authentication failed/);
          assert.ok(!error.message.includes(token) && !error.message.includes(url));
          return true;
        });
        failRead = false;
        if (direct) {
          if (forever) assert.equal(api.grant.value.expires, 0);
          assert.equal(api.grant.value.pushBranch, 'main');
          await assert.rejects(api.run({ revision: id, input: { ...change, branch: 'other' } }, worker));
          repoId = 43;
          await assert.rejects(propose());
          repoId = 42;
          assert.equal(pushes, 0);
          assert.match(await propose(), /Verified/);
          await assert.rejects(propose(), /already points to the requested commit/);
          assert.equal(git('-C', remote, 'rev-parse', 'refs/heads/main'), commit);
          git(
            '-C',
            folder,
            '-c',
            'user.name=Fixture',
            '-c',
            'user.email=' + ['test', 'example.org'].join('@'),
            'commit',
            '-q',
            '--allow-empty',
            '-m',
            'next',
          );
          change.commit = git('-C', folder, 'rev-parse', 'HEAD');
          if (project) {
            await server.host.root(async other => {
              const broker = await other.get(Agent, { workspace: sibling });
              const inherited = await other.get(Kind.contract, { workspace: sibling, thing });
              const status = await broker.list({}, other);
              assert.equal(status.services.find(s => s.service === service).active.project, true);
              await until(inherited.grant, g => g.pushBranch === 'main', within('inherited grant', other));
              assert.match(await inherited.run({ revision: id, input: change }, other), /Verified/);
            }, ctx, { principal: { kind: 'worker', session: sibling } });
          } else assert.match(await propose(), /Verified/);
          assert.equal(pushes, 2);
          assert.equal(git('-C', remote, 'rev-parse', 'refs/heads/main'), change.commit);
          assert.equal(account.pending.value.length, 0);
          if (forever) { trustedId = id; return; }
          await review.decide({ id, action: 'revoke' }, root);
          await assert.rejects(propose());
          return;
        }
        assert.match(await propose(), /Not pushed/);
        const pending = async () =>
          (await until(account.pending, (q) => q.length === 1, within('proposal', root)))[0];
        const ticket = await pending();
        assert.equal(JSON.parse(ticket.preview).commit, commit);
        assert.ok(!ticket.preview.includes(token));
        await account.decide({ id: ticket.id, approve: false }, root);
        await until(account.pending, (q) => !q.length, within('denied', root));
        await propose();
        const approved = await pending();
        assert.equal(pushes, 0);
        const confirm = () => account.decide({ id: approved.id, approve: true }, root);
        assert.match(await confirm(), /Verified/);
        await assert.rejects(confirm());
        assert.equal(pushes, 1);
        assert.equal(git('-C', remote, 'rev-parse', 'refs/heads/main'), commit);
        await review.decide({ id, action: 'revoke' }, root);
        await assert.rejects(propose());
      },
      ctx,
      { principal: { kind: 'worker', session: workspace } },
    );
  }, ctx);
  if (forever) {
    const status = (workspace = sibling) => server.host.root(async worker => {
      const broker = await worker.get(Agent, { workspace });
      return (await broker.list({}, worker)).services.find(s => s.service === service)?.active;
    }, ctx, { principal: { kind: 'worker', session: workspace } });
    if (project) {
      assert.equal((await status()).expires, 0);
      assert.equal((await status(await makeSession())).expires, 0);
      assert.equal(await status(await makeSession(parent, temp)), undefined);
      assert.equal(await status(await makeSession(db.pi)), undefined);
    }
    server = await server.restart(ctx);
    assert.deepEqual(await status(), { ...(project && { project: true }), mode: 'write', operations: ['summary', 'push'], expires: 0 });
    const ownerClient = await server.client(me, ctx);
    await ownerClient.root(async root => {
      const review = await root.get(Owner, { workspace: sibling });
      if (project) await until(review.projectTickets, ts => ts.some(t => t.id === trustedId), within('project trust', root));
      await review.decide({ id: trustedId, action: 'revoke', ...(project && { project: parent }) }, root);
    }, ctx);
    assert.equal(await status(), undefined);
    server = await server.restart(ctx);
    assert.equal(await status(), undefined);
    console.log('Trust survived restart; revocation survived second restart');
  }
  assert.deepEqual(server.errors, []);
  console.log(
    service,
    direct
      ? 'Two direct pushes, wrong branch refusal and revoke passed'
      : 'session push approval, denial, verification, replay and revoke passed',
  );
} finally {
  child.execFile = original;
  syncBuiltinESMExports();
  globalThis.fetch = fetchBefore;
  await server?.stop(ctx);
  rmSync(temp, { recursive: true, force: true });
}
