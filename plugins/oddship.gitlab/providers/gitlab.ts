// SPDX-License-Identifier: MIT
import { number, fields, list, comment, paging } from '../kit/git.ts';
import type { Input, Provider } from '../kit/types.ts';

function valid(scope: string) {
  return (
    typeof scope === 'string' &&
    scope.length <= 200 &&
    /^(?:[1-9]\d{0,18}|[\w-][\w.-]*(?:\/[\w-][\w.-]*)+)$/.test(scope)
  );
}

function base(scope: string) {
  if (!valid(scope)) throw Error('Expected a project path or numeric ID');
  return `/api/v4/projects/${encodeURIComponent(scope)}`;
}

// A pipeline ID is a database ID, not a project-local issue or merge request IID.
// Keep the decimal string intact rather than rounding it through Number.
function pipelineId(item: Input['item']) {
  if (typeof item !== 'string' || !/^[1-9]\d{0,18}$/.test(item) || BigInt(item) > 9223372036854775807n)
    throw Error('Expected a positive pipeline ID');
  return item;
}

function items(route: 'issues' | 'merge_requests', description: string) {
  const keys = ['iid', 'title', 'state', 'updated_at', 'source_branch', 'target_branch', 'draft', 'user_notes_count'];
  return {
    description,
    request(scope: string, { operation, item, text, page }: Input) {
      if (operation !== (route === 'issues' ? 'issues' : 'merge-requests')) throw Error('Invalid operation');
      if (text !== undefined) throw Error('Unexpected text');
      const path = `${base(scope)}/${route}`;
      if (item === undefined) return { path: `${path}?scope=all&${paging(page)}`, project: list(keys) };
      if (page !== undefined) throw Error('Single items have no pages');
      return { path: `${path}/${number(item)}`, project: (data: unknown) => fields(data, [...keys, 'description']) };
    },
  };
}

function discussion(route: 'issues' | 'merge_requests', label: string) {
  const prefix = route === 'issues' ? 'issue' : 'merge';
  function path(scope: string, item: Input['item']) {
    return `${base(scope)}/${route}/${number(item)}/notes`;
  }
  return {
    read: {
      description: `List notes by ${label} IID`,
      request(scope: string, { operation, item, page, text }: Input) {
        if (operation !== `${prefix}-comments`) throw Error('Invalid operation');
        if (text !== undefined) throw Error('Unexpected text');
        return { path: `${path(scope, item)}?${paging(page)}`, project: list(['id', 'body', 'created_at', 'system']) };
      },
    },
    post: {
      description: `Post a note by ${label} IID (no quick actions)`,
      write: true,
      request(scope: string, { operation, item, page, text }: Input) {
        if (operation !== `${prefix}-comment`) throw Error('Invalid operation');
        if (page !== undefined) throw Error('No page for a comment');
        text = comment(text);
        // A note can also execute commands such as /merge. Reject slash-led lines.
        if (/^\s*\//m.test(text)) throw Error('Quick actions are not allowed');
        return { path: path(scope, item), body: { body: text }, project: () => ({ posted: true }) };
      },
    },
  };
}

const issues = discussion('issues', 'issue');
const merges = discussion('merge_requests', 'merge request');

export default {
  name: 'GitLab',
  resource: 'Project (group/path or numeric ID)',
  valid,
  auth: (token) => ({ 'PRIVATE-TOKEN': token }),
  identity: {
    path: '/api/v4/user',
    parse(data) {
      const { username } = fields(data, ['username']);
      if (typeof username !== 'string' || !/^[\w.@+-]{1,200}$/.test(username)) throw Error('Invalid account');
      return username;
    },
  },
  operations: {
    summary: {
      description: 'Project metadata',
      request(scope, { operation, item, text, page }) {
        if (operation !== 'summary' || item !== undefined || text !== undefined || page !== undefined)
          throw Error('Unexpected summary arguments');
        return {
          path: base(scope),
          project: (data) =>
            fields(data, ['path_with_namespace', 'visibility', 'default_branch', 'archived', 'open_issues_count']),
        };
      },
    },
    pipelines: {
      description: 'Project pipeline status by page',
      request(scope, { operation, page, item, text }) {
        if (operation !== 'pipelines' || item !== undefined || text !== undefined) throw Error('Expected only a page');
        return {
          path: `${base(scope)}/pipelines?${paging(page)}`,
          project: list(['id', 'ref', 'sha', 'status', 'updated_at']),
        };
      },
    },
    'pipeline-jobs': {
      description: 'Job statuses for a pipeline ID (item), without traces or artifacts',
      request(scope, { operation, page, item, text }) {
        if (operation !== 'pipeline-jobs' || text !== undefined) throw Error('Expected a pipeline ID');
        return {
          path: `${base(scope)}/pipelines/${pipelineId(item)}/jobs?${paging(page)}`,
          project: list(['id', 'name', 'stage', 'status', 'duration', 'allow_failure', 'started_at', 'finished_at']),
        };
      },
    },
    issues: items('issues', 'List issues or read one by IID'),
    'merge-requests': items('merge_requests', 'List merge requests or read one by IID'),
    'issue-comments': issues.read,
    'issue-comment': issues.post,
    'merge-comments': merges.read,
    'merge-comment': merges.post,
  },
} satisfies Provider;
