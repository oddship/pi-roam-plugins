// SPDX-License-Identifier: MIT
import type { Provider } from '../kit/types.ts';

type Row = Record<string, unknown>;
function record(raw: unknown) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) throw Error('Invalid channel record');
  return raw as Row;
}
const valid = (id: unknown): id is string => typeof id === 'string' && /^[a-z0-9]{26}$/.test(id);
function apiPath(resource: 'channels' | 'users', id: string) {
  return `/api/v4/${resource}/${id}`;
}
function select(row: Row, fields: string[]) {
  const result: Row = {};
  for (const key of fields) {
    const value = row[key];
    if (typeof value === 'string') {
      result[key] = /authorization|bearer|password|secret|token|cookie|api[-_ ]?key|private key|\beyJ[\w-]+\./i.test(
        value,
      )
        ? '[redacted]'
        : value.slice(0, key === 'message' ? 1600 : 160);
    } else if (typeof value === 'boolean' || Number.isSafeInteger(value)) result[key] = value;
  }
  return result;
}
function read(operation: 'summary' | 'messages' | 'pins', description: string): Provider['operations'][string] {
  return {
    description,
    sensitive: operation !== 'summary',
    request(scope, input) {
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
      ) {
        throw Error('Invalid channel request');
      }
      const base = apiPath('channels', scope);
      if (operation === 'summary')
        return {
          path: base,
          project(raw) {
            const channel = record(raw);
            if (channel.id !== scope) throw Error('Channel mismatch');
            return select(channel, ['name', 'display_name', 'type', 'total_msg_count', 'last_post_at']);
          },
        };
      const pinned = operation === 'pins';
      const path = base + (pinned ? '/pinned' : `/posts?page=${page - 1}&per_page=10`);
      return {
        path,
        project(raw) {
          const { order, posts } = record(raw);
          const map = record(posts);
          if (!Array.isArray(order)) throw Error('Missing post order');
          // Even context entries outside the visible page must belong to this channel.
          for (const [id, value] of Object.entries(map)) {
            const post = record(value);
            if (!valid(id) || post.id !== id || post.channel_id !== scope) throw Error('Post mismatch');
          }
          if (!order.every((id) => valid(id) && Object.hasOwn(map, id))) throw Error('Invalid post order');
          const start = pinned ? (page - 1) * 10 : 0;
          return order
            .slice(start, start + 10)
            .map((id) =>
              select(record(map[id]), [
                'id',
                'root_id',
                'user_id',
                'message',
                'create_at',
                'reply_count',
                'edit_at',
                'is_pinned',
              ]),
            );
        },
      };
    },
  };
}

export default {
  name: 'Mattermost',
  resource: 'Channel ID (26 characters)',
  valid,
  auth(token) {
    if (typeof token !== 'string' || !/^[!-~]{1,4096}$/.test(token)) throw Error('Invalid token');
    return { Authorization: `Bearer ${token}` };
  },
  identity: {
    path: apiPath('users', 'me'),
    parse(raw) {
      const { username } = record(raw);
      if (typeof username !== 'string' || !/^[\w.-]{1,64}$/.test(username)) throw Error('Invalid username');
      return username;
    },
  },
  operations: {
    summary: read('summary', 'Channel metadata'),
    messages: read('messages', 'Channel messages and replies, newest first'),
    pins: read('pins', 'Pinned channel messages'),
  },
} satisfies Provider;
