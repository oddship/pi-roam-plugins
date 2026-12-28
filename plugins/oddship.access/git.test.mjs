// SPDX-License-Identifier: MIT
// No network, inherited Git configuration, personal identities or installed plugins.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { destination, releaseGate, transfer, validate } from './git.ts';
import { selection } from './book.ts';

const offer = { reads: ['summary'], writes: ['push'], direct: true };
assert.throws(() => selection(offer, ['push'], 'ask'));
assert.throws(() => selection(offer, ['summary', 'push'], 'write'));
assert.deepEqual(selection(offer, ['summary', 'push'], 'ask'), ['summary', 'push']);
const pinned = {
  ...offer,
  direct: false,
  writes: ['push', 'comment'],
  pushBranch: 'main',
  pushRepository: 'project',
  pushFolder: 'checkout',
};
assert.deepEqual(selection(pinned, ['summary', 'push'], 'write'), ['summary', 'push']);
assert.throws(() => selection(pinned, ['summary', 'comment', 'push'], 'write'));
assert.throws(() => selection({ ...pinned, pushFolder: undefined }, ['summary', 'push'], 'write'));
const metadata = { id: 42, full_name: 'team/project', path_with_namespace: 'team/sub/project' };
const origin = 'https://git.example.org';
for (const [service, host, scope, url] of [
  ['GitHub', 'https://api.github.com', metadata.full_name, 'https://github.com/team/project.git'],
  ['Gitea', origin, metadata.full_name, `${origin}/team/project.git`],
  ['GitLab', origin, '42', `${origin}/team/sub/project.git`],
  ['GitLab', origin, metadata.path_with_namespace, `${origin}/team/sub/project.git`],
]) {
  const target = (data, name = scope) => destination(service, host, name, 'fixture', data);
  assert.equal(target(metadata).url, url);
  assert.throws(() => target(metadata, 'other/project'));
  assert.throws(() => target({ ...metadata, archived: true }));
  assert.throws(() => target({ ...metadata, permissions: { push: false } }));
}
const root = mkdtempSync(join(tmpdir(), 'push-test-'));
try {
  const git = (...args) =>
    execFileSync('git', args, {
      cwd: root,
      encoding: 'utf8',
      env: {
        PATH: '/usr/bin:/bin',
        HOME: root,
        GIT_CONFIG_NOSYSTEM: '1',
        GIT_ALLOW_PROTOCOL: 'file',
      },
    }).trim();
  const folder = join(root, 'checkout');
  const url = join(root, 'remote.git');
  git('init', '-q', '--template=', '-b', 'main', folder);
  git('init', '-q', '--bare', '--template=', '-b', 'main', url);
  const commit = () => {
    git(
      '-C',
      folder,
      '-c',
      'user.name=Fixture',
      '-c',
      'user.email=' + ['fixture', 'example.org'].join('@'),
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'example',
    );
    return git('-C', folder, 'rev-parse', 'HEAD');
  };
  const first = commit();
  const target = { url, id: '42', user: 'fixture' };
  const change = { branch: 'main', commit: first };
  for (const branch of [
    '+main',
    'refs/tags/x',
    'HEAD',
    '--all',
    'x:y',
    'a..b',
    'a.lock',
    'a//b',
    'a\nb',
    'a;echo',
  ])
    assert.throws(() => validate({ ...change, branch }));
  assert.throws(() => validate({ ...change, commit: 'HEAD' }));
  const submit = (preview, guard = async () => {}) =>
    transfer(folder, target, change, null, guard, undefined, preview);
  const tip = () => git('-C', url, 'rev-parse', 'refs/heads/main');
  const preview = await submit();
  assert.equal(git('-C', url, 'branch'), '');
  assert.equal(JSON.parse(preview).before, 'new branch');
  await assert.rejects(submit(preview + ' '));
  await assert.rejects(
    submit(preview, async () => {
      throw Error('revoked');
    }),
  );
  assert.match(await submit(preview), /Verified/);
  assert.equal(tip(), first);
  await assert.rejects(submit(preview), /already points/);
  change.commit = commit();
  const next = await submit();
  assert.equal(JSON.parse(next).before, first);
  let checks = 0;
  await assert.rejects(
    submit(next, async () => {
      if (++checks === 2) throw Error('expired');
    }),
  );
  assert.equal(tip(), first);
  const hooks = join(folder, '.git', 'hooks');
  mkdirSync(hooks, { recursive: true });
  const hook = join(hooks, 'pre-push');
  const arm = (script) => writeFileSync(hook, script, { mode: 0o700 });
  const gate = releaseGate(url, change, first);
  for (const invalid of [
    '#!/bin/sh\nexit 1\n',
    gate + 'exit 0\n',
    releaseGate(url + '-other', change, first),
    releaseGate(url, { ...change, branch: 'other' }, first),
    releaseGate(url, { ...change, commit: first }, first),
    releaseGate(url, change, '0'.repeat(40)),
  ]) {
    arm(invalid);
    await assert.rejects(submit(next));
  }
  rmSync(hook);
  writeFileSync(join(root, 'copy'), gate, { mode: 0o700 });
  symlinkSync(join(root, 'copy'), hook);
  await assert.rejects(submit(next));
  rmSync(hook);
  arm(gate);
  let guards = 0;
  await assert.rejects(
    submit(next, async () => {
      if (++guards === 2) arm('#!/bin/sh\nexit 1\n');
    }),
  );
  assert.equal(guards, 2);
  assert.equal(tip(), first);
  arm(gate);
  assert.equal(await submit(), next);
  await submit(next);
  rmSync(hook);
  const side = { ...change, branch: 'release' };
  arm(releaseGate(url, side, '0'.repeat(40)));
  await transfer(folder, target, side, null, async () => {}, undefined, {
    branch: side.branch,
    repository: url,
    id: target.id,
    folder,
  });
  assert.equal(git('-C', url, 'rev-parse', 'refs/heads/release'), side.commit);
  rmSync(hook);
  assert.equal(tip(), change.commit);
  const second = change.commit;
  change.commit = commit();
  const stale = await submit();
  let calls = 0;
  // The older tip is also an ancestor, so ordinary fast-forward protection alone would allow the stale proposal.
  await assert.rejects(
    submit(stale, async () => {
      if (++calls === 2) git('-C', url, 'update-ref', 'refs/heads/main', first, second);
    }),
  );
  assert.equal(calls, 2);
  assert.equal(tip(), first);
  git('-C', url, 'update-ref', 'refs/heads/main', second, first);
  git('-C', folder, 'checkout', '-q', '--detach', first);
  await assert.rejects(submit(), /Local HEAD/);
  change.commit = first;
  await assert.rejects(submit(), /Fast-forward check/);
  git('-C', folder, 'config', 'core.hooksPath', 'gates');
  change.branch = 'new';
  await assert.rejects(submit());
  git('-C', folder, 'config', '--unset', 'core.hooksPath');
  writeFileSync(join(folder, '.git', 'config'), '[include]\npath = gates\n', { flag: 'a' });
  await assert.rejects(submit());
  console.log(
    'Destination, approval, local creation, scoped release gates, fast-forward and refusal tests passed',
  );
} finally {
  rmSync(root, { recursive: true, force: true });
}
