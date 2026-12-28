// SPDX-License-Identifier: MIT
// Server only. No caller-provided Git arguments, config, credentials in URLs or shell expansion.
import { execFile } from 'node:child_process';
import { access, constants, lstat, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { pushError, type PushStage } from './push-errors.ts';

const exec = promisify(execFile);
const sha = /^[0-9a-f]{40}$/;
export type Change = { branch: string; commit: string };
export type Destination = { url: string; id: string; user: string };
function requireValid(ok: unknown): asserts ok {
  if (!ok) throw Error('Push unavailable');
}
export function validate({ branch, commit }: Change) {
  requireValid(sha.test(commit) && !/^0+$/.test(commit));
  validateBranch(branch);
}
export function validateBranch(branch: string) {
  requireValid(
    branch.length <= 200 &&
      !branch.includes('..') &&
      branch !== 'HEAD' &&
      branch
        .split('/')
        .every(
          (part) => /^[A-Za-z0-9_][A-Za-z0-9_.-]*$/.test(part) && !part.endsWith('.') && !part.endsWith('.lock'),
        ) &&
      !branch.startsWith('refs/'),
  );
}

// Verify identity against the authenticated API, never follow a clone URL from its response.
export function destination(
  service: string,
  origin: string,
  scope: string,
  account: string,
  data: unknown,
): Destination {
  const row = data as Record<string, unknown>;
  const lab = service === 'GitLab';
  const path = lab ? row.path_with_namespace : row.full_name;
  requireValid(
    ['GitHub', 'GitLab', 'Gitea'].includes(service) &&
      new URL(origin).origin === origin &&
      origin.startsWith('https://'),
  );
  requireValid(service !== 'GitHub' || origin === 'https://api.github.com');
  requireValid(
    Number.isSafeInteger(row.id) &&
      Number(row.id) > 0 &&
      row.archived !== true &&
      (row.permissions as { push?: boolean } | undefined)?.push !== false,
  );
  requireValid(
    typeof path === 'string' && /^[\w-][\w.-]*(?:\/[\w-][\w.-]*)+$/.test(path) && !path.endsWith('.git'),
  );
  requireValid(lab && /^\d+$/.test(scope) ? scope === String(row.id) : path === scope);
  const user = service === 'GitHub' ? 'x-access-token' : lab ? 'oauth2' : account;
  requireValid(/^[\w.@-]+$/.test(user));
  const host = service === 'GitHub' ? 'https://github.com' : origin;
  return { url: `${host}/${path}.git`, id: String(row.id), user };
}

async function absent(path: string) {
  try {
    await lstat(path);
  } catch (e) {
    if ((e as NodeJS.ErrnoException).code === 'ENOENT') return;
    throw e;
  }
  throw Error('Unsupported checkout');
}

// An operator may arm this exact, single-update pre-push gate after release review.
// Reconstruct it from validated values; never execute checkout-supplied code with Git credentials.
export function releaseGate(url: string, change: Change, before: string) {
  validate(change);
  requireValid(sha.test(before) && !/['\x00-\x1f\x7f]/.test(url));
  return `#!/bin/sh
# Single update from ${before}
[ "$2" = '${url}' ] || exit 1
${updateCheck(change, before)}`;
}

function updateCheck(change: Change, before: string) {
  return `read -r src new dst old || exit 1
[ "$new" = '${change.commit}' ] && [ "$dst" = 'refs/heads/${change.branch}' ] && [ "$old" = '${before}' ] || exit 1
if read -r more; then exit 1; fi
exit 0
`;
}

async function gateAt(path: string, url: string, change: Change) {
  const stat = await lstat(path).catch((e: NodeJS.ErrnoException) => {
    if (e.code !== 'ENOENT') throw e;
  });
  if (!stat) return;
  requireValid(stat.isFile() && stat.size <= 8192 && (await realpath(path)) === path);
  await access(path, constants.X_OK);
  const data = await readFile(path);
  const before = /^#!\/bin\/sh\n# Single update from ([0-9a-f]{40})\n/.exec(data.toString())?.[1];
  requireValid(before && data.equals(Buffer.from(releaseGate(url, change, before))));
  return before;
}

// The caller supplies a server-resolved checkout and authenticated destination. Tests use a local bare remote without auth.
export async function transfer(
  folder: string,
  target: Destination,
  change: Change,
  credential: string | null,
  guard: () => Promise<void>,
  signal?: AbortSignal,
  approved?: string | { branch: string; repository: string; id: string; folder: string },
) {
  let stage: PushStage = 'approval';
  let dir: string | undefined;
  try {
    validate(change);
    const { branch, commit } = change;
    const ref = `refs/heads/${branch}`;
    requireValid(
      approved === undefined || typeof approved === 'string' || (!!approved && typeof approved === 'object'),
    );
    if (typeof approved === 'object')
      requireValid(
        approved.folder === folder &&
          approved.branch === branch &&
          approved.repository === target.url &&
          approved.id === target.id,
      );
    requireValid(
      credential === null
        ? target.url.startsWith('/')
        : target.url.startsWith('https://') && /^[!-~]+$/.test(credential),
    );
    stage = 'checkout';
    requireValid(!/[:\x00-\x1f\x7f]/.test(folder) && (await realpath(folder)) === folder);
    const source = join(folder, '.git');
    const objects = join(source, 'objects');
    requireValid((await realpath(objects)) === objects && (await lstat(objects)).isDirectory());
    const hook = join(source, 'hooks', 'pre-push');
    const gate = await gateAt(hook, target.url, change);
    await absent(join(source, 'objects', 'info', 'alternates'));
    await absent(join(source, 'shallow'));
    dir = await mkdtemp(join(tmpdir(), 'review-git-'));
    const env = {
      PATH: '/usr/bin:/bin',
      HOME: dir,
      GIT_CONFIG_NOSYSTEM: '1',
      GIT_CONFIG_GLOBAL: '/dev/null',
      GIT_TERMINAL_PROMPT: '0',
      GIT_NO_REPLACE_OBJECTS: '1',
      GIT_ALLOW_PROTOCOL: credential === null ? 'file' : 'https',
      GIT_ALTERNATE_OBJECT_DIRECTORIES: objects,
      LC_ALL: 'C',
    };
    const timeout = AbortSignal.timeout(60000);
    const options = {
      cwd: dir,
      timeout: 60000,
      maxBuffer: 256000,
      signal: signal ? AbortSignal.any([timeout, signal]) : timeout,
    };
    const run = async (args: string[], auth = false) => {
      const extra =
        auth && credential !== null
          ? {
              GIT_CONFIG_COUNT: '1',
              GIT_CONFIG_KEY_0: 'http.extraHeader',
              GIT_CONFIG_VALUE_0: `Authorization: Basic ${Buffer.from(`${target.user}:${credential}`).toString('base64')}`,
            }
          : {};
      return (
        await exec('git', ['-c', 'http.followRedirects=false', ...args], { ...options, env: { ...env, ...extra } })
      ).stdout.trim();
    };
    const checkHead = async () => {
      stage = 'checkout';
      const config = await run([
        'config',
        '--no-includes',
        '--file',
        join(source, 'config'),
        '--name-only',
        '--list',
      ]);
      requireValid(!/^(core\.hookspath|include(if)?\.|extensions\.)/im.test(config));
      // Inspect effective hook configuration without passing credentials or running repository commands.
      const keys = (
        await exec('git', ['config', '--name-only', '--list'], {
          ...options,
          cwd: folder,
          env: { PATH: env.PATH, HOME: process.env.HOME, XDG_CONFIG_HOME: process.env.XDG_CONFIG_HOME },
        })
      ).stdout;
      requireValid(!/^core\.hookspath$/im.test(keys));
      requireValid((await gateAt(hook, target.url, change)) === gate);
      stage = 'head';
      requireValid((await run([`--git-dir=${source}`, 'rev-parse', '--verify', 'HEAD'])) === commit);
    };
    await checkHead();
    await run(['init', '--bare', '--template=']);
    requireValid((await run(['cat-file', '-t', commit])) === 'commit');
    const tip = async () => {
      const line = await run(['ls-remote', '--refs', target.url, ref], true);
      if (!line) return '';
      const [id, name] = line.split('\t');
      requireValid(sha.test(id) && name === ref);
      return id;
    };
    stage = 'guard';
    await guard();
    stage = 'read';
    const before = await tip();
    const expected = before || '0'.repeat(40);
    stage = 'current';
    requireValid(commit !== before);
    stage = 'approval';
    requireValid(!gate || gate === expected);
    stage = 'ancestry';
    if (before) await run(['merge-base', '--is-ancestor', before, commit]);
    const count = await run(['rev-list', '--count', before ? `${before}..${commit}` : commit]);
    const preview = JSON.stringify({
      folder,
      repository: target.url,
      repositoryId: target.id,
      branch,
      before: before || 'new branch',
      commit,
      commits: count,
    });
    if (approved === undefined) return preview;
    stage = 'approval';
    if (typeof approved === 'string') requireValid(approved === preview);
    // Compare Git's actual advertisement, not just the earlier ls-remote. No force options.
    // Recheck the checkout lock against the trusted snapshot at Git's dispatch boundary.
    stage = 'checkout';
    const quoted = "'" + hook.replaceAll("'", "'\\''") + "'";
    const lock = gate
      ? `[ -x ${quoted} ] && [ ! -L ${quoted} ] && cmp -s ${quoted} "$GIT_DIR/release" || exit 1`
      : `[ ! -e ${quoted} ] && [ ! -L ${quoted} ] || exit 1`;
    const script = gate
      ? releaseGate(target.url, change, expected)
      : `#!/bin/sh\n${updateCheck(change, expected)}`;
    await writeFile(join(dir, 'release'), script, { mode: 0o700 });
    await writeFile(join(dir, 'pre-push'), `#!/bin/sh\n${lock}\nexec "$GIT_DIR/release" "$@"\n`, { mode: 0o700 });
    await access(join(dir, 'pre-push'), constants.X_OK);
    await checkHead();
    stage = 'guard';
    await guard();
    stage = 'send';
    await run(
      ['-c', `core.hooksPath=${dir}`, 'push', '--porcelain', '--no-follow-tags', target.url, `${commit}:${ref}`],
      true,
    );
    stage = 'verify';
    requireValid((await tip()) === commit);
    return `Verified ${ref} at ${commit}`;
  } catch (error) {
    throw pushError(stage, error);
  } finally {
    if (dir) await rm(dir, { recursive: true, force: true }).catch(() => { throw pushError('cleanup'); });
  }
}
