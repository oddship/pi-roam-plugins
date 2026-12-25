// SPDX-License-Identifier: MIT
import { checkOrigin } from './network.ts';
import type { Provider } from './types.ts';

// An absent policy allows standalone use. A present policy can only narrow access.
export interface Policy {
  origin?: string;
  operations: readonly string[];
  scopes?: readonly string[];
}

function strings(value: unknown, label: string): string[] {
  if (!Array.isArray(value)) throw Error(`Invalid ${label}`);
  const result: string[] = [];
  for (const item of value) {
    if (typeof item !== 'string' || !item.trim()) throw Error(`Invalid ${label}`);
    result.push(item);
  }
  return result;
}

// Contributions cross plugin boundaries. Validate at runtime and bind the
// revision and the enforced limits to the same snapshot, not a mutable array.
export function snapshot(policy: Policy): Policy {
  if (
    !policy || typeof policy !== 'object' || Array.isArray(policy) ||
    ![Object.prototype, null].includes(Object.getPrototypeOf(policy)) ||
    !Object.hasOwn(policy, 'operations') ||
    Object.keys(policy).some((key) => !['operations', 'origin', 'scopes'].includes(key))
  ) throw Error('Invalid policy');
  const { origin, operations, scopes } = policy;
  if (origin !== undefined && typeof origin !== 'string') throw Error('Invalid origin');
  return {
    operations: strings(operations, 'operations'),
    ...(origin === undefined ? {} : { origin }),
    ...(scopes === undefined ? {} : { scopes: strings(scopes, 'scopes') }),
  };
}

export function restrict(source: Provider, policy: Policy): Provider {
  const { origin, operations, scopes } = snapshot(policy);
  if (origin !== undefined) checkOrigin(source, origin);
  if (operations.some((key) => !Object.hasOwn(source.operations, key))) throw Error('Unknown operation');
  if (scopes?.some((scope) => !source.valid(scope))) throw Error('Invalid scope');
  return {
    ...source,
    fixedOrigin: source.fixedOrigin ?? origin,
    valid: (scope) => source.valid(scope) && (scopes === undefined || scopes.includes(scope)),
    operations: Object.fromEntries(operations.map((key) => [key, source.operations[key]])),
  };
}
