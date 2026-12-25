// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto';
import { restrict, snapshot } from './policy.ts';
import type { Contribution } from './registry.ts';
import type { Provider } from './types.ts';

// Bind managed revisions to their exact policy. Removing the contributor or
// changing its ceiling suspends access while that policy is absent.
export function limits(source: Provider, table: readonly Contribution[]) {
  const managed = table.length > 0;
  try {
    if (table.length > 1) throw Error('Conflicting policies');
    if (!managed) return { provider: source, key: '', managed };
    const { plugin } = table[0];
    if (typeof plugin !== 'string' || !plugin.trim()) throw Error('Invalid contributor');
    const value = snapshot(table[0].value);
    const provider = restrict(source, value);
    const binding = JSON.stringify([plugin, value.origin, value.operations, value.scopes]);
    const key = createHash('sha256').update(binding).digest('hex') + ':';
    return { provider, key, managed, plugin };
  } catch {
    return { provider: null, key: '', managed };
  }
}
export function matches(current: ReturnType<typeof limits>, revision: string) {
  return !!current.provider && (current.managed ? revision.startsWith(current.key) : !revision.includes(':'));
}
