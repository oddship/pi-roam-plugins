// SPDX-License-Identifier: MIT
import type { Input, Provider } from '../kit/types.ts';

const valid = (scope: string) =>
  typeof scope === 'string' && scope.length <= 200 && /^[\w-]{1,128}\/[\w-][\w.-]{0,255}$/.test(scope);
function record(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid Nomad record');
  return raw as Record<string, unknown>;
}
function label(value: unknown) {
  if (typeof value !== 'string' || !/^[\w.-]{1,256}$/.test(value)) throw Error('Invalid Nomad identifier');
  return value;
}
function select(row: Record<string, unknown>, labels: string[], counts: string[]) {
  const result: Record<string, string | number | boolean> = {};
  for (const key of labels) if (typeof row[key] === 'string') result[key] = label(row[key]);
  for (const key of counts) {
    const n = row[key];
    if (typeof n === 'number' && Number.isInteger(n) && n >= 0) result[key] = n;
  }
  return result;
}
const suffix = { summary: '', 'task-groups': '/summary', deployments: '/deployments', allocations: '/allocations' };
function read(operation: keyof typeof suffix, description: string) {
  return {
    description,
    request(scope: string, input: Input) {
      const { page = 1 } = input;
      if (
        !valid(scope) ||
        input.operation !== operation ||
        input.item !== undefined ||
        input.text !== undefined ||
        Object.keys(input).some((key) => !['operation', 'page', 'item', 'text'].includes(key)) ||
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > 1000 ||
        (operation === 'summary' && input.page !== undefined)
      )
        throw Error('Invalid job request');
      const [namespace, job] = scope.split('/');
      const path = `/v1/job/${job}${suffix[operation]}?namespace=${namespace}`;
      function scoped(raw: unknown) {
        const row = record(raw);
        if (
          (row.Namespace !== undefined && row.Namespace !== namespace) ||
          (row.JobID !== undefined && row.JobID !== job)
        )
          throw Error('Job mismatch');
        return row;
      }
      const start = (page - 1) * 10;
      return {
        path,
        project(raw: unknown) {
          if (operation === 'summary') {
            const row = scoped(raw);
            if (row.ID !== job || row.Namespace !== namespace) throw Error('Job mismatch');
            const result = select(row, ['ID', 'Namespace', 'Type', 'Status'], ['Version']);
            if (typeof row.Stop === 'boolean') result.Stop = row.Stop;
            return result;
          }
          if (operation === 'task-groups') {
            const groups = record(scoped(raw).Summary);
            return Object.entries(groups)
              .slice(start, start + 10)
              .map(([name, group]) => ({
                TaskGroup: label(name),
                ...select(
                  record(group),
                  [],
                  ['Queued', 'Starting', 'Running', 'Failed', 'Complete', 'Lost', 'Unknown'],
                ),
              }));
          }
          if (!Array.isArray(raw)) throw Error('Invalid job list');
          const rows = raw.map(scoped);
          if (operation === 'allocations')
            return rows
              .slice(start, start + 10)
              .map((row) => select(row, ['ID', 'TaskGroup', 'ClientStatus', 'DesiredStatus'], ['JobVersion']));
          const index = (row: Record<string, unknown>) => (typeof row.CreateIndex === 'number' ? row.CreateIndex : 0);
          rows.sort((a, b) => index(b) - index(a));
          return rows
            .slice(start, start + 10)
            .map((row) =>
              select(row, ['ID', 'Status'], ['JobVersion', 'CreateIndex', 'ModifyIndex', 'CreateTime', 'ModifyTime']),
            );
        },
      };
    },
  };
}

export default {
  name: 'Nomad',
  resource: 'Namespace/job ID',
  valid,
  auth(token) {
    if (typeof token !== 'string' || !/^[!-~]{1,4096}$/.test(token)) throw Error('Invalid token');
    return { 'X-Nomad-Token': token };
  },
  identity: { path: '/v1/acl/token/self', parse: (raw) => label(record(raw).AccessorID) },
  operations: {
    summary: read('summary', 'Job status and version'),
    'task-groups': read('task-groups', 'Task group counts'),
    deployments: read('deployments', 'Deployments, newest first'),
    allocations: read('allocations', 'Allocation statuses'),
  },
} satisfies Provider;
