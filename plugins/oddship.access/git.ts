// SPDX-License-Identifier: MIT
// Server only. No caller-provided Git arguments, config, credentials in URLs or shell expansion.
import { execFile } from 'node:child_process';
import { access, constants, lstat, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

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
  validate(change);
  const { branch, commit } = change;
  const ref = `refs/heads/${branch}`;
  requireValid(approved === undefined || typeof approved === 'string' || (!!approved && typeof approved === 'object'));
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
  requireValid(!/[:\x00-\x1f\x7f]/.test(folder) && (await realpath(folder)) === folder);
  const source = join(folder, '.git');
  const objects = join(source, 'objects');
  requireValid((await realpath(objects)) === objects && (await lstat(objects)).isDirectory());
  // Never silently skip an existing release gate. Custom hook configurations require manual publication.
  await absent(join(source, 'hooks', 'pre-push'));
  await absent(join(source, 'objects', 'info', 'alternates'));
  await absent(join(source, 'shallow'));
  const dir = await mkdtemp(join(tmpdir(), 'review-git-'));
  try {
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
    const checkHead = async () => {
      await absent(join(source, 'hooks', 'pre-push'));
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
    await guard();
    const before = await tip();
    requireValid(commit !== before);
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
    if (typeof approved === 'string') requireValid(approved === preview);
    // Compare Git's actual advertisement, not just the earlier ls-remote. No force options.
    const expected = before || '0'.repeat(40);
    await writeFile(
      join(dir, 'pre-push'),
      `#!/bin/sh\nread -r src new dst old || exit 1\n[ "$new" = '${commit}' ] && [ "$dst" = '${ref}' ] && [ "$old" = '${expected}' ] || exit 1\nif read -r more; then exit 1; fi\nexit 0\n`,
      { mode: 0o700 },
    );
    await access(join(dir, 'pre-push'), constants.X_OK);
    await checkHead();
    await guard();
    await run(
      ['-c', `core.hooksPath=${dir}`, 'push', '--porcelain', '--no-follow-tags', target.url, `${commit}:${ref}`],
      true,
    );
    requireValid((await tip()) === commit);
    return `Verified ${ref} at ${commit}`;
  } catch {
    throw Error('Push not confirmed. Check the remote branch before any retry.');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
