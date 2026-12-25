// SPDX-License-Identifier: MIT
import type { Provider } from '../kit/types.ts';

const valid = (scope: string) => typeof scope === 'string' && /^[1-9]\d{0,14}\/[1-9]\d{0,14}$/.test(scope);
function record(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid source record');
  return raw as Record<string, unknown>;
}
function unwrap(raw: unknown) {
  const result = record(raw);
  if (!Object.hasOwn(result, 'data') || result.error || (result.status !== undefined && result.status !== 'success')) {
    throw Error('Source request failed');
  }
  return result.data;
}
function metadata(raw: unknown, fields: string[]) {
  const row = record(raw);
  const result: Record<string, string> = {};
  for (const key of fields) {
    const value = row[key];
    if (typeof value === 'string' && !/[\p{Cc}\p{Cf}]/u.test(value)) result[key] = value.slice(0, 160);
  }
  return result;
}
function count(raw: unknown) {
  const result = record(unwrap(raw));
  if (result.error) throw Error('Query failed');
  const rows = Array.isArray(result.logs) && result.logs.length ? result.logs : result.data;
  if (!Array.isArray(rows) || rows.length !== 1) throw Error('Expected one count');
  const { matches } = record(rows[0]);
  if (
    !(typeof matches === 'number' || (typeof matches === 'string' && /^\d{1,16}$/.test(matches))) ||
    !Number.isSafeInteger(Number(matches)) ||
    Number(matches) < 0
  )
    throw Error('Invalid count');
  return { matches: Number(matches) };
}
function read(operation: 'summary' | 'schema' | 'count', description: string): Provider['operations'][string] {
  return {
    description,
    sensitive: operation === 'count',
    request(scope, input) {
      const { page = 1, text } = input;
      if (
        !valid(scope) ||
        input.operation !== operation ||
        input.item !== undefined ||
        Object.keys(input).some((key) => !['operation', 'page', 'item', 'text'].includes(key)) ||
        !Number.isSafeInteger(page) ||
        page < 1 ||
        page > 1000 ||
        (operation !== 'schema' && input.page !== undefined) ||
        (text !== undefined &&
          (operation !== 'count' || typeof text !== 'string' || !text.trim() || !/^[\w .:@/+,-]{1,160}$/.test(text)))
      ) {
        throw Error('Invalid source request');
      }
      const [team, source] = scope.split('/');
      const base = `/api/v1/teams/${team}/sources/${source}`;
      if (operation === 'summary')
        return {
          path: base,
          project(raw) {
            const row = record(unwrap(raw));
            if (row.id !== Number(source) || (row.team_id !== undefined && row.team_id !== Number(team)))
              throw Error('Source mismatch');
            return {
              id: row.id,
              ...metadata(row, ['name', 'source_type', '_meta_ts_field']),
              ...(typeof row.is_connected === 'boolean' ? { is_connected: row.is_connected } : {}),
            };
          },
        };
      if (operation === 'schema')
        return {
          path: `${base}/schema`,
          project(raw) {
            const rows = unwrap(raw);
            if (!Array.isArray(rows)) throw Error('Invalid schema');
            return rows.slice((page - 1) * 10, page * 10).map((row) => metadata(row, ['name', 'type']));
          },
        };
      // Read-only POST. Do not accept raw queries or return individual log records.
      const end = Date.now();
      return {
        path: `${base}/logchefql/query`,
        project: count,
        body: {
          query: (text ? `msg~"${text}" ` : '') + '| count() as matches',
          start_time: new Date(end - 900000).toISOString(),
          end_time: new Date(end).toISOString(),
          limit: 1,
          query_timeout: 8,
        },
      };
    },
  };
}

export default {
  name: 'LogChef',
  resource: 'Team ID/source ID',
  valid,
  auth(token) {
    if (typeof token !== 'string' || !/^[!-~]{1,4096}$/.test(token)) throw Error('Invalid token');
    return { Authorization: `Bearer ${token}` };
  },
  identity: {
    path: '/api/v1/me',
    parse(raw) {
      const { email } = record(record(unwrap(raw)).user);
      if (typeof email !== 'string' || email.length > 128 || !/^[\w.+-]+@[\w.-]+$/.test(email))
        throw Error('Invalid email');
      // The identity label becomes grant metadata visible to delegates.
      return 'LogChef account';
    },
  },
  operations: {
    summary: read('summary', 'Source metadata and connection status'),
    schema: read('schema', 'Column names and types'),
    count: read('count', 'Count logs in the last 15 minutes, optionally matching text in msg'),
  },
} satisfies Provider;
