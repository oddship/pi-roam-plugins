// SPDX-License-Identifier: MIT
import type { Provider } from '../kit/types.ts';

type Row = Record<string, unknown>;
function row(value: unknown): Row {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw Error('Invalid VM response');
  return value as Row;
}
function rows(value: unknown) {
  if (value === null) return [];
  if (!Array.isArray(value)) throw Error('Expected VM records');
  return value.slice(0, 50).map(row);
}
function select(record: Row, fields: string[]) {
  const result: Row = {};
  for (const field of fields) {
    const value = record[field];
    if (typeof value === 'string') result[field] = value.slice(0, 512);
    else if (typeof value === 'boolean' || Number.isFinite(value)) result[field] = value;
  }
  return result;
}
function valid(scope: string) {
  return typeof scope === 'string' && /^[a-f\d]{8}-(?:[a-f\d]{4}-){3}[a-f\d]{12}$/i.test(scope);
}
function read(
  operation: string,
  description: string,
  suffix: string,
  project: (data: unknown, scope: string) => unknown,
): Provider['operations'][string] {
  return {
    description,
    sensitive: !!suffix,
    request(scope, input) {
      if (
        !valid(scope) ||
        input.operation !== operation ||
        input.item !== undefined ||
        input.text !== undefined ||
        input.page !== undefined ||
        Object.keys(input).some((k) => !['operation', 'item', 'text', 'page'].includes(k))
      ) {
        throw Error('Expected a VM UUID and no parameters');
      }
      return { path: `/api/v1/vms/${scope}${suffix}`, project: (data) => project(data, scope) };
    },
  };
}

export default {
  name: 'Dummie',
  resource: 'VM UUID',
  valid,
  auth(token) {
    if (typeof token !== 'string' || !/^dpat_[!-~]{1,4091}$/.test(token)) throw Error('Invalid VM token');
    return { Authorization: `Bearer ${token}` };
  },
  identity: {
    path: '/api/v1/me',
    parse(data) {
      const { username } = row(data);
      if (typeof username !== 'string' || !/^[\w.@-]{1,128}$/.test(username)) throw Error('Invalid username');
      return username;
    },
  },
  operations: {
    summary: read('summary', 'VM status and capacity', '', (data, scope) => {
      const vm = row(data);
      if (vm.id !== scope) throw Error('Unexpected VM');
      return select(vm, ['id', 'name', 'status', 'cpus', 'memory_mib', 'shared', 'host_online']);
    }),
    integrations: read('integrations', 'Attached integration names and status', '/integrations', (data) => {
      const list = Array.isArray(data) ? data : (row(data).items ?? row(data).integrations);
      return rows(list).map((entry) =>
        select(row(entry.integration ?? entry), ['name', 'kind', 'type', 'slug', 'enabled']),
      );
    }),
    targets: read('targets', 'Allowed network destinations', '/targets', (data) => {
      const result = row(data);
      const fields = ['destination', 'ports', 'transport', 'expires_at'];
      const targets = rows(result.items).map((item) => select(item, fields));
      for (const group of rows(result.groups ?? null)) {
        for (const item of rows(group.items ?? group.entries ?? null)) {
          if (targets.length >= 50) return targets;
          targets.push(select({ ...item, group: group.name }, [...fields, 'group']));
        }
      }
      return targets;
    }),
    denied: read('denied', 'Denied traffic in the last 15 minutes', '/denied?seconds=900', (data) => {
      const result = row(data);
      if (result.available !== true) return [{ available: false }];
      const recording = row(result.recording);
      const info = {
        available: true,
        lookups: recording.lookups === true,
        packets: recording.packets === true,
        ...select(result, ['window_seconds']),
      };
      const items = rows(result.items);
      return items.length
        ? items.map((item) => ({
            ...info,
            ...select(item, ['kind', 'address', 'domain', 'port', 'proto', 'attempts', 'last_seen']),
          }))
        : [info];
    }),
  },
} satisfies Provider;
