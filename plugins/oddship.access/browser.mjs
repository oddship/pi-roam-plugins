// SPDX-License-Identifier: MIT
// Run in the multi-plugin checkout, using the testing preload and an isolated browser.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import { BACKGROUND_CONTEXT as ctx } from '@earendil-works/pi-roam/v1';
import { SessionWorkspace } from '@earendil-works/pi-roam/v1/sessions';
import {
  callAnswer,
  TEST_MODEL_PROVIDER,
  testModelProvider,
  targetPath,
  thingsStore,
  openPage,
  owner,
  DESKTOP,
  PHONE,
} from '@earendil-works/pi-roam/v1/testing';
import { Kind, Manage } from '../oddship.github/kit/contract.ts';
import { Owner } from './plugin.ts';

const project = process.argv.includes('--project');
const forever = project || process.argv.includes('--forever');
const immediate = forever || process.argv.includes('--direct');
const push = immediate || process.argv.includes('--push');
const page = await openPage(
  { plugins: ['.', '../oddship.github', TEST_MODEL_PROVIDER], viewport: DESKTOP, as: owner },
  ctx,
);
const { server, browser: b, as } = page;
const wait = async (expr) => {
  for (let i = 0; i < 150; i++) {
    if (await b.evaluate(`Boolean(${expr})`)) return;
    await sleep(100);
  }
  assert.fail(`${expr}: ${await b.evaluate('document.body.innerText')}`);
};
async function click(label) {
  const button = `[...document.querySelectorAll('button:enabled')].find(el=>el.getClientRects().length && (el.innerText.trim()===${JSON.stringify(label)} || el.ariaLabel===${JSON.stringify(label)}))`;
  await wait(button);
  await b.evaluate(`(${button}).click()`);
}
const original = globalThis.fetch;
try {
  const client = await server.client(as, ctx);
  const db = await thingsStore(server.host, ctx);
  const by = { kind: 'person', person: as.person };
  const scope = 'team/project';
  const input = {
    service: 'GitHub',
    scope,
    mode: push && !immediate ? 'ask' : 'write',
    operations: ['summary', push ? 'push' : 'comment'],
    reason: immediate ? 'Push updates to main during this session' : push ? 'Publish the main branch' : 'Post a review on the requested issue',
  };
  const provider = await testModelProvider(
    server,
    {
      workspace: db.pi,
      by: as,
      script: [
        callAnswer('codemode', {
          code: `return await tools.oddship__access__connectors__request_access(${JSON.stringify(input)})`,
        }),
        'Please review the request.',
        ...(push ? [callAnswer('codemode', {
          code: `return await tools.oddship__github__access__push({branch:'main',commit:'1'.repeat(40)})`,
        })] : []),
        'Approval received.',
      ],
    },
    ctx,
  );
  const parent = project ? await db.makeWorkspace({ workspace: db.pi, kind: 'pi.coding.project',
    name: 'Test project', by, input: { folder: process.cwd() } }, ctx) : db.pi;
  const workspace = await db.makeWorkspace(
    {
      workspace: parent,
      kind: SessionWorkspace.name,
      by,
      name: 'Access test',
      input: { model: { provider, model: 'faux-1', thinking: 'off' }, ...(project ? {} : { location: null }) },
    },
    ctx,
  );
  const home = project ? parent : workspace;
  const thing = await db.make({ kind: Kind.name, workspace: home, name: 'GitHub', input: {}, by }, ctx);
  let calls = 0;
  const comment = 'Full proposal\n' + 'LongText'.repeat(60) + ' · end';
  let posts = 0;
  globalThis.fetch = async (url, ...args) => {
    if (!String(url).startsWith('https://api.github.com/')) return original(url, ...args);
    calls++;
    if (!push && args[0]?.method === 'POST') {
      assert.equal(url, 'https://api.github.com/repos/team/project/issues/3/comments');
      assert.deepEqual(JSON.parse(args[0].body), { body: comment });
      posts++;
      return Response.json({});
    }
    if (push && url === 'https://api.github.com/repos/team/project') return Response.json({id:42,full_name:'team/project',archived:!immediate || calls > 2});
    assert.equal(url, 'https://api.github.com/user');
    return Response.json({ login: 'fixture' });
  };
  await client.root(async (root) => {
    const manager = await root.get(Manage, {});
    await manager.configure(
      {
        workspace: home,
        thing,
        token: randomUUID(),
        grant: {
          revision: '',
          scope,
          identity: '',
          origin: 'https://api.github.com',
          shared: true,
          agents: false,
          requests: true,
          direct: !push,
          ...(immediate && {pushBranch:'main'}),
          expires: 0,
          operations: input.operations,
        },
      },
      root,
    );
  }, ctx);
  await page.open(
    targetPath(project ? [db.pi, parent, workspace] : [db.pi, workspace], { kind: 'workspace', workspace }, { kind: 'app', app: 'pi.coding.app' }),
  );
  await wait(`document.querySelector('[contenteditable=true]')`);
  await b.click('[contenteditable=true]');
  await b.call('Input.insertText', { text: immediate ? 'Request direct pushes to main' : push ? 'Request reviewed push access' : 'Request direct comment access' });
  await click('Send');
  let action = immediate ? 'Allow direct pushes' : push ? 'Allow with review' : 'Allow direct writes';
  await wait(`document.body.innerText.includes('${action}')`);
  if (immediate) await wait(`document.body.innerText.includes('Allow repeated pushes to main')`);
  else if (push) await wait(`document.body.innerText.includes('Each push needs separate review')`);
  const ticket = () => client.root(async root => {
    const review = await root.get(Owner, { workspace });
    return review.tickets.value[0] ?? review.projectTickets.value[0];
  }, ctx);
  assert.equal((await ticket()).active, false);
  for (const [size, theme] of [
    [DESKTOP, 'light'],
    [PHONE, 'dark'],
  ]) {
    await b.size(size);
    await b.colorScheme(theme);
    await sleep(300);
    if (forever && size === PHONE) {
      const duration = `[...document.querySelectorAll('[data-access-review] button')].find(el=>el.innerText.includes('15 minutes'))`;
      await wait(duration);
      await b.evaluate(`(${duration}).click()`);
      await click('Trust indefinitely');
      action = 'Trust indefinitely and allow pushes';
      if (project) {
        const scopeRow = duration.replace('15 minutes', 'This session');
        await wait(scopeRow);
        await b.evaluate(`(${scopeRow}).focus()`);
        await b.enter();
        await wait(`document.body.innerText.includes("This project")`);
        await b.escape();
        await wait(`!document.body.innerText.includes("This project")`);
        await b.evaluate(`(${scopeRow}).click()`);
        await click('This project');
        assert.equal((await ticket()).active, false);
        action = 'Trust project and allow pushes';
      }
      await wait(`document.body.innerText.includes('${action}')`);
    }

    await b.evaluate(`document.querySelector('[data-access-review]').scrollIntoView({block:'center'})`);
    assert.ok(
      await b.evaluate(
        `(() => {const el=document.querySelector('[data-access-review]'); return el.scrollWidth<=el.clientWidth+1;})()`,
      ),
    );
    if (process.env.PI_ROAM_SHOTS) await b.screenshot(`${process.env.PI_ROAM_SHOTS}/broker-${immediate ? 'direct-' : push ? 'push-' : ''}${theme}.png`);
  }
  const disclosure = `document.querySelector('[data-access-review] summary')`;
  await b.evaluate(`${disclosure}.focus()`);
  await b.enter();
  await wait(`document.body.innerText.includes('Request ID:')`);
  assert.equal((await ticket()).active, false);
  await click(action);
  const revoke = project ? 'Revoke project access' : 'Revoke session access';
  await wait(`document.body.innerText.includes('${revoke}')`);
  assert.equal((await ticket()).mode, input.mode);
  assert.equal((await ticket()).active, true);
  if (forever) assert.equal((await ticket()).expires, 0);
  await wait(`document.body.innerText.includes('Approval received.')`);
  await click(revoke);
  await wait(`document.body.innerText.includes('Request closed')`);
  assert.equal(await ticket(), undefined);
  // The live worker tool reached the mock metadata check and stopped on an archived repository.
  assert.equal(calls, immediate ? 3 : push ? 2 : 1, await b.evaluate("document.body.innerText"));
  if (!push) {
    const propose = () => client.root(async root => {
      const ref = await root.get(Kind.contract, { workspace, thing });
      return ref.run({ revision: ref.grant.value.revision, input: { operation: 'comment', item: '3', text: comment } }, root);
    }, ctx);
    assert.match(await propose(), /Pending/);
    await page.open(targetPath([db.pi, workspace], { kind: 'thing', workspace, thing }));
    const card = `document.querySelector('[aria-label="Review proposed write"]')`;
    await wait(card);
    assert.equal(await b.evaluate(`${card}.querySelector('pre').textContent`), comment);
    await b.evaluate(`${card}.querySelector('summary').click()`);
    for (const [size, theme] of [[PHONE, 'dark'], [DESKTOP, 'light']]) {
      await b.size(size);
      await b.colorScheme(theme);
      await sleep(250);
      assert.ok(await b.evaluate(`${card}.scrollWidth <= ${card}.clientWidth + 1`));
    }
    await click('Deny');
    await wait(`!${card}`);
    assert.equal(posts, 0);
    assert.match(await propose(), /Pending/);
    await click('Approve and post');
    await wait(`document.body.innerText.includes('Comment posted')`);
    assert.equal(posts, 1);
    assert.ok(await b.evaluate(`!!document.querySelector('a[href="https://github.com/team/project/issues/3"]')`));
    await b.evaluate(`[...document.querySelectorAll('summary')].find(el => el.innerText.startsWith('Activity (')).click()`);
    await wait(`document.body.innerText.includes('succeeded') && document.body.innerText.includes('denied')`);
  }
  assert.deepEqual(b.errors, []);
  assert.deepEqual(server.errors, []);
  console.log('Connector request, prefill, confirmation and revocation passed');
} catch (e) {
  console.error(b.errors, server.errors);
  throw e;
} finally {
  globalThis.fetch = original;
  await page.close(ctx);
}
