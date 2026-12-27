// SPDX-License-Identifier: MIT
import { provider } from '../plugin.ts';
import { checkOrigin } from './network.ts';
import type { Input } from './types.ts';

type Request = Input & { branch?: string; commit?: string };
type Link = { label: string; href: string };
export type Result = { result: string; summary?: string; links?: Link[] };

// Derive destinations only from a validated binding, a checked request and typed IDs.
// Never follow a provider-supplied URL, use message text, or make another request.
function destinations(origin: string, scope: string, input: Request, rows: unknown[]): Link[] {
  const { operation, item, commit } = input;
  const service = provider.name;
  const link = (label: string, path: string) => ({ label, href: origin + path });
  const home = [link(`Open ${service}`, '/')];
  if (service === 'Nomad') {
    const [namespace, job] = scope.split('/');
    return [link('View job', `/ui/jobs/${job}@${namespace}`)];
  }
  if (service === 'Mattermost' && (operation === 'messages' || operation === 'pins')) {
    const posts = rows.flatMap((row, i) => {
      const id = row && typeof row === 'object' && 'id' in row && row.id;
      return typeof id === 'string' && /^[a-z0-9]{26}$/.test(id) ? [link(`Message ${i + 1}`, `/_redirect/pl/${id}`)] : [];
    });
    return posts.length ? posts : home;
  }
  // Numeric GitLab scopes don't identify a web path. Don't guess one from a response.
  const lab = service === 'GitLab';
  const hub = service === 'GitHub';
  if ((!lab && !hub && service !== 'Gitea') || !scope.includes('/')) return home;
  const root = `/${scope}`;
  const base = lab ? `${root}/-` : root;
  const issue = `${base}/issues`;
  const pulls = `${base}/${lab ? 'merge_requests' : 'pulls'}`;
  const pull = hub ? `${base}/pull` : pulls;
  switch (operation) {
    case 'push': return [link('View commit', `${base}/commit/${commit}`)];
    case 'issues': if (!item) return [link('View issues', issue)];
      return [link(`Issue #${item}`, `${issue}/${item}`)];
    case 'comment': case 'comments': case 'issue-comment': case 'issue-comments':
      return [link(`View discussion #${item}`, `${issue}/${item}`)];
    case 'merge-requests': case 'pull-requests': case 'reviews': case 'pull-files': case 'merge-comment': case 'merge-comments':
      return item ? [link(lab ? `Merge request !${item}` : `Pull request #${item}`, `${pull}/${item}`)]
        : [link(lab ? 'View merge requests' : 'View pull requests', pulls)];
    case 'workflows': return [link('View workflows', `${base}/actions`)];
    case 'pipelines': return [link('View pipelines', `${base}/pipelines`)];
    case 'pipeline-jobs': return [link(`Pipeline #${item}`, `${base}/pipelines/${item}`)];
    default: return [link(lab ? 'View project' : 'View repository', root)];
  }
}

// Preserve the exact wire result, even for old servers, pending reviews and unknown outcomes.
export function present({ origin, scope }: { origin: string; scope: string }, input: Request, result: string): Result {
  const { operation, item, commit, branch } = input;
  try {
    checkOrigin(provider, origin);
    if (!provider.valid(scope) || !Object.hasOwn(provider.operations, operation)) return { result };
    const op = provider.operations[operation];
    let summary: string;
    let rows: unknown[] = [];
    if (operation === 'push') {
      if (!commit || !/^[a-f0-9]{40}$/.test(commit) || !branch || result !== `Verified refs/heads/${branch} at ${commit}`) return { result };
      summary = `Push verified · ${commit.slice(0, 12)}`;
    } else {
      // Do not re-run request construction: e.g. LogChef queries are time-dependent.
      if (item !== undefined && !/^[1-9]\d{0,18}$/.test(item)) return { result };
      const data: unknown = JSON.parse(result);
      if (!data || typeof data !== 'object') return { result };
      if (op.write) {
        if (!item || !('posted' in data) || data.posted !== true) return { result };
        summary = `Comment posted · #${item}`;
      } else if (Array.isArray(data)) {
        rows = data.slice(0, 10);
        summary = `${operation.replaceAll('-', ' ')} · ${data.length} returned`;
      } else if (operation === 'count' && 'matches' in data && Number.isSafeInteger(data.matches)) {
        summary = `${data.matches} matching events · Last 15 minutes`;
      } else summary = item ? `${operation} · #${item}` : op.description;
    }
    const web = provider.name === 'GitHub' ? 'https://github.com' : origin;
    return { result, summary: `${scope} · ${summary}`, links: destinations(web, scope, input, rows) };
  } catch { return { result }; }
}
