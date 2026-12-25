// SPDX-License-Identifier: MIT
import type { Input, Provider } from '../kit/types.ts';

function valid(scope: string) {
  return typeof scope === 'string' && /^[a-z0-9]{2,10}$/i.test(scope);
}
function record(data: unknown, scope?: string) {
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw Error('Invalid response');
  const row = data as Record<string, unknown>;
  if (scope && row.project_key !== undefined && row.project_key !== scope) throw Error('Unexpected project');
  return row;
}
function select(data: unknown, scope: string, fields: string[]) {
  const row = record(data, scope);
  const result: Record<string, unknown> = {};
  for (const field of fields) {
    const value = row[field];
    if (typeof value === 'string') result[field] = value.slice(0, 4000);
    else if (typeof value === 'boolean' || Number.isFinite(value)) result[field] = value;
  }
  return result;
}
function list(data: unknown, scope: string, fields: string[], page = 1) {
  if (!Array.isArray(data)) throw Error('Expected records');
  return data.slice((page - 1) * 10, page * 10).map((row) => select(row, scope, fields));
}
function projectPath(scope: string, input: Input, operation: string, options: string[] = []) {
  if (!valid(scope) || input.operation !== operation) throw Error('Invalid project or operation');
  for (const [key, value] of Object.entries(input)) {
    if (key === 'operation' || options.includes(key)) continue;
    if (value !== undefined || !['item', 'text', 'page'].includes(key)) throw Error('Unexpected parameter');
  }
  if (input.page !== undefined && (!Number.isInteger(input.page) || input.page < 1 || input.page > 1000))
    throw Error('Invalid page');
  if (
    input.item !== undefined &&
    (typeof input.item !== 'string' || !/^[1-9]\d{0,9}$/.test(input.item) || Number(input.item) > 2147483647)
  ) {
    throw Error('Invalid task number');
  }
  return `/api/v1/projects/${scope}`;
}
const taskFields = [
  'task_number',
  'title',
  'state_name',
  'state_type',
  'priority',
  'start_date',
  'due_date',
  'estimate',
  'created_at',
  'updated_at',
  'creator_username',
  'comment_count',
  'parent_task_number',
  'subtask_count',
  'cycle_title',
];
function children(
  operation: 'comments' | 'subtasks',
  description: string,
  fields: string[],
): Provider['operations'][string] {
  return {
    description,
    request(scope, input) {
      const base = projectPath(scope, input, operation, ['item', 'page']);
      if (!input.item) throw Error('Task number required');
      return {
        path: `${base}/tasks/${input.item}/${operation}`,
        project: (data) => list(data, scope, fields, input.page),
      };
    },
  };
}

export default {
  name: 'BureauCat',
  resource: 'Project key',
  valid,
  auth(token) {
    if (typeof token !== 'string' || !/^[!-~]{1,4096}$/.test(token) || token.startsWith('dpat_'))
      throw Error('Invalid project token');
    return { Authorization: `Bearer ${token}` };
  },
  identity: {
    path: '/api/v1/me',
    parse(data) {
      const { username } = record(data);
      if (typeof username !== 'string' || !/^[\w.@-]{1,128}$/.test(username)) throw Error('Invalid username');
      return username;
    },
  },
  operations: {
    summary: {
      description: 'Project name, role and status',
      request(scope, input) {
        return {
          path: projectPath(scope, input, 'summary'),
          project: (data) => {
            if (record(data).project_key !== scope) throw Error('Unexpected project');
            return select(data, scope, ['project_key', 'name', 'role', 'disabled']);
          },
        };
      },
    },
    tasks: {
      description: 'List tasks by page or supply a task number as item for details',
      request(scope, input) {
        const path = projectPath(scope, input, 'tasks', ['item', 'page']) + '/tasks';
        const { item, page } = input;
        if (item !== undefined) {
          if (page !== undefined) throw Error('Cannot page a single task');
          return {
            path: `${path}/${item}`,
            project(data: unknown) {
              if (record(data).task_number !== Number(item)) throw Error('Unexpected task');
              return select(data, scope, [...taskFields, 'description']);
            },
          };
        }
        return {
          path: `${path}?page=${page ?? 1}&per_page=10`,
          project: (data) => list(record(data, scope).tasks, scope, taskFields),
        };
      },
    },
    subtasks: children('subtasks', 'Subtasks by parent task number (item) and page', taskFields),
    comments: children('comments', 'Comments by task number (item) and page', ['username', 'content', 'created_at']),
    comment: {
      description: 'Post text as a comment on task number (item)',
      write: true,
      request(scope, input) {
        const path = projectPath(scope, input, 'comment', ['item', 'text']);
        const { item, text } = input;
        if (
          !item ||
          typeof text !== 'string' ||
          !text.trim() ||
          text.length > 4000 ||
          /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u202a-\u202e\u2066-\u2069]/.test(text)
        ) {
          throw Error('Expected task number and comment text');
        }
        return { path: `${path}/tasks/${item}/comments`, body: { content: text }, project: () => ({ posted: true }) };
      },
    },
  },
} satisfies Provider;
