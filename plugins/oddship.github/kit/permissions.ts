// SPDX-License-Identifier: MIT
import { createHash } from 'node:crypto';
import type { Provider } from './types.ts';
import type { Grant } from './contract.ts';
import { limits, matches } from './limits.ts';
import type { Reason } from './problems.ts';
import { legacy } from './legacy.ts';

// Fingerprint declared authority, not a JS function's build-dependent source.
// Bump authorityVersion for changed routes, input semantics, projections or
// transport powers not expressed by the other fields. Never update legacy.ts.
function hash(value: unknown) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex');
}
function definitions(source: Provider, keys: readonly string[]) {
  if (!keys.length || new Set(keys).size !== keys.length) return;
  const result: string[] = [];
  for (const id of [...keys].sort()) {
    if (!Object.hasOwn(source.operations, id)) return;
    const op = source.operations[id];
    result.push(hash([source.name, source.resource, source.fixedOrigin, id, op.description,
      !!op.write, !!op.sensitive, op.authorityVersion ?? 1]));
  }
  return result;
}
export function fingerprint(source: Provider, keys: readonly string[]) {
  const values = definitions(source, keys);
  if (!values) throw Error('Select valid connector operations.');
  return hash(values);
}
// Preserve old revisions (including trusted broker tickets) only for the
// exact shipped operations. New revisions bind all selected operations together.
export function fresh(source: Provider, grant: Pick<Grant, 'revision' | 'operations'>) {
  const match = /^(?:[a-f0-9]{64}:)?[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}(?:~([a-f0-9]{64}))?$/.exec(grant.revision);
  if (!match) return false;
  const values = definitions(source, grant.operations);
  if (!values) return false;
  return match[1] ? match[1] === hash(values) : values.every(value => legacy.has(value));
}

type Policy = ReturnType<typeof limits>;
type Session = { id: string; mode: string; operations: string[]; expires: number };
type Call = {
  operation: string; owner: boolean; personal: boolean; agent: boolean;
  session?: Session | undefined; review?: { lease?: string | undefined } | undefined;
};
type Decision = { allowed: false; reason: Reason } | { allowed: true; direct: boolean };
const refuse = (reason: Reason): Decision => ({ allowed: false, reason });

// Both broker offers and dispatch pass through the same grant gate. Offer
// visibility and live workspace permissions remain server-side responsibilities.
export function decide(source: Provider, policy: Policy, grant: Grant, now: number, call?: Call): Decision {
  const provider = policy.provider;
  if (!provider || !matches(policy, grant.revision) || !provider.valid(grant.scope)) return refuse('policy');
  if (!fresh(source, grant)) return refuse('changed');
  if (grant.expires !== 0 && (!Number.isSafeInteger(grant.expires) || grant.expires <= now)) return refuse('expired');
  if (!call) return { allowed: true, direct: false };
  const { operation, session, review } = call;
  if (!grant.operations.includes(operation) || !Object.hasOwn(provider.operations, operation)) return refuse('operation');
  const op = provider.operations[operation];
  if (call.personal && (!call.owner || grant.shared || grant.agents || op.write || !policy.plugin)) return refuse('personal');
  if ((call.agent && !grant.agents && !session) || (review?.lease && review.lease !== session?.id)) return refuse('session');
  if (session && (!grant.requests || !grant.shared || grant.agents || !session.id ||
    (session.expires !== 0 && (!Number.isSafeInteger(session.expires) || session.expires <= now)) ||
    !session.operations.includes(operation) || !['read', 'ask', 'write'].includes(session.mode) ||
    (op.write && session.mode === 'read'))) return refuse('session');
  if (review && !op.write) return refuse('review');
  return { allowed: true, direct: !!op.write && !review && session?.mode === 'write' && !!grant.direct &&
    !policy.managed && !op.sensitive && operation !== 'push' };
}
