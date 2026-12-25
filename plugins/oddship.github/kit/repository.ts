// SPDX-License-Identifier: MIT
import { number, fields, list, comment, paging as pageQuery } from './git.ts';
import type { Input, Provider } from './types.ts';

function valid(scope: string) {
  return typeof scope === 'string' && scope.length <= 200 && /^[\w-][\w.-]*\/[\w-][\w.-]*$/.test(scope);
}

// Only these two hosts use the same repository, issue and PR URL structure.
export function repository(options: {
  name: 'GitHub' | 'Gitea';
  prefix: '' | '/api/v1';
  pageSize: 'per_page' | 'limit';
  auth: Provider['auth'];
}) {
  const paging = (page?: number) => pageQuery(page, options.pageSize);
  function base(scope: string) {
    if (!valid(scope)) throw Error('Expected owner/name');
    return `${options.prefix}/repos/${scope}`;
  }

  function items(route: 'issues' | 'pulls', description: string) {
    const keys = ['number', 'title', 'state', 'updated_at', 'comments', 'merged', 'draft'];
    return {
      description,
      request(scope: string, { operation, item, text, page }: Input) {
        if (operation !== (route === 'issues' ? 'issues' : 'pull-requests')) throw Error('Invalid operation');
        if (text !== undefined) throw Error('Unexpected text');
        const path = `${base(scope)}/${route}`;
        if (item === undefined) return { path: `${path}?state=all&${paging(page)}`, project: list(keys) };
        if (page !== undefined) throw Error('Single items have no pages');
        return { path: `${path}/${number(item)}`, project: (data: unknown) => fields(data, [...keys, 'body']) };
      },
    };
  }

  // Pull requests share the issue number space for conversation comments.
  function thread(scope: string, item: Input['item']) {
    return `${base(scope)}/issues/${number(item)}/comments`;
  }

  function pullList(operation: 'pull-files' | 'reviews', description: string, keys: string[]) {
    return {
      description,
      request(scope: string, input: Input) {
        if (input.operation !== operation || input.text !== undefined) throw Error('Expected a pull request number');
        const route = operation === 'pull-files' ? 'files' : 'reviews';
        return {
          path: `${base(scope)}/pulls/${number(input.item)}/${route}?${paging(input.page)}`,
          project: list(keys),
        };
      },
    };
  }
  return {
    name: options.name,
    resource: 'Repository (owner/name)',
    valid,
    auth: options.auth,
    identity: {
      path: `${options.prefix}/user`,
      parse(data) {
        const { login } = fields(data, ['login']);
        if (typeof login !== 'string' || !/^[\w.@+-]{1,200}$/.test(login)) throw Error('Invalid account');
        return login;
      },
    },
    operations: {
      summary: {
        description: 'Repository metadata',
        request(scope, { operation, item, text, page }) {
          if (operation !== 'summary' || item !== undefined || text !== undefined || page !== undefined)
            throw Error('Unexpected summary arguments');
          return {
            path: base(scope),
            project: (data) =>
              fields(data, ['full_name', 'private', 'default_branch', 'archived', 'open_issues_count']),
          };
        },
      },
      issues: items('issues', 'List issues including pull requests, or read one by number'),
      'pull-requests': items('pulls', 'List pull requests or read one by number'),
      'pull-files': pullList('pull-files', 'Changed filenames and counts by pull request number (no patches)', [
        'filename',
        'status',
        'additions',
        'deletions',
        'changes',
      ]),
      reviews: pullList('reviews', 'Review states by pull request number', [
        'id',
        'state',
        'submitted_at',
        'comments_count',
      ]),
      comments: {
        description: 'List conversation comments by issue or pull request number',
        request(scope, { operation, item, text, page }) {
          if (operation !== 'comments') throw Error('Invalid operation');
          if (text !== undefined) throw Error('Unexpected text');
          return { path: `${thread(scope, item)}?${paging(page)}`, project: list(['id', 'body', 'created_at']) };
        },
      },
      comment: {
        description: 'Post a conversation comment by issue or pull request number',
        write: true,
        request(scope, { operation, item, text, page }) {
          if (operation !== 'comment') throw Error('Invalid operation');
          if (page !== undefined) throw Error('No page for a comment');
          text = comment(text);
          return { path: thread(scope, item), body: { body: text }, project: () => ({ posted: true }) };
        },
      },
    },
  } satisfies Provider;
}
