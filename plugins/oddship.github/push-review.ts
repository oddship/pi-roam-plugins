// SPDX-License-Identifier: MIT
export const pendingPush = (id: string) => `Not pushed. Pending owner review in chat for up to five minutes. Request: ${id}`;

export function pushSubject(result: unknown) {
  const id = typeof result === 'string' && /[a-f0-9-]{36}$/.exec(result)?.[0];
  return id && result === pendingPush(id) ? { id } : { id: '' };
}

type Request = { id: string; input: { operation: string }; preview?: string; expires: number };
export function livePush<T extends Request>(pending: readonly T[], id: string, now: number) {
  return pending.find(t => t.id === id && t.input.operation === 'push' && t.preview && t.expires > now);
}
