// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto';
import { canTrust, type Mode, type Offer, type Request, type Ticket } from './plugin.ts';

function reject(): never {
  throw Error('Invalid, stale or unavailable request');
}
export function selection(offer: Offer, requested: string[], mode: Mode) {
  const reads = requested.filter((key) => offer.reads.includes(key));
  const writes = requested.filter((key) => offer.writes.includes(key));
  if (
    !requested.length ||
    (writes.includes('push') && !reads.includes('summary')) ||
    new Set(requested).size !== requested.length ||
    reads.length + writes.length !== requested.length ||
    (mode === 'read' ? writes.length : !writes.length) ||
    (mode === 'write' && writes.some(key => key === 'push'
      ? !offer.pushBranch || !offer.pushRepository || !offer.pushFolder : !offer.direct))
  )
    reject();
  return [...requested];
}

// Only explicitly trusted GitHub push approvals are restored by the server.
export class Book {
  tickets: Ticket[] = [];
  history: string[] = [];
  private cooldown = new Map<string, number>();
  readonly changed: () => void;
  constructor(changed: () => void) {
    this.changed = changed;
  }
  private record(action: string, t: Ticket) {
    this.history = [
      `${new Date().toISOString()} · ${action} · ${t.offer.service} · ${t.offer.scope} · ${t.mode} · ${t.operations.join(', ')}`,
      ...this.history.slice(0, 49),
    ];
  }
  restore(t: Ticket) {
    if (!canTrust(t) || !t.active || t.expires !== 0 || this.tickets.some(x => x.offer.service === t.offer.service)) reject();
    selection(t.offer, t.operations, t.mode);
    this.tickets = [...this.tickets, t];
    this.record('Restored trust', t);
    this.changed();
  }
  expire(now = Date.now()) {
    const old = this.tickets.filter((t) => t.expires !== 0 && t.expires <= now);
    if (!old.length) return;
    this.tickets = this.tickets.filter((t) => !t.expires || t.expires > now);
    for (const t of old) this.record('Expired', t);
    this.changed();
  }
  // A replacement binding must not inherit authority or wait behind the old approval.
  reconcile(offers: Offer[]) {
    this.expire();
    const replaced = this.tickets.filter((t) =>
      offers.some((o) => o.service === t.offer.service && (o.thing !== t.offer.thing || o.revision !== t.offer.revision)),
    );
    if (!replaced.length) return;
    this.tickets = this.tickets.filter((t) => !replaced.includes(t));
    for (const t of replaced) this.record('Binding replaced', t);
    this.changed();
  }
  blocked(service: string) {
    return (this.cooldown.get(service) ?? 0) > Date.now();
  }
  request(offer: Offer, input: Request, conversation?: Ticket['conversation']) {
    this.reconcile([offer]);
    const now = Date.now();
    if (
      !input.reason.trim() ||
      input.service !== offer.service ||
      input.scope !== offer.scope ||
      (offer.expires && offer.expires <= now) ||
      this.tickets.length >= 16 ||
      this.blocked(offer.service) ||
      this.tickets.some((t) => t.offer.service === offer.service)
    )
      reject();
    const mode = input.mode ?? 'read';
    const ticket = {
      id: randomUUID(),
      ...(conversation && { conversation }),
      offer,
      mode,
      reason: input.reason.trim(),
      active: false,
      operations: selection(offer, input.operations, mode),
      expires: Math.min(offer.expires || Infinity, now + 300000),
    };
    this.tickets = [...this.tickets, ticket];
    this.record('Requested', ticket);
    this.changed();
    return { id: ticket.id, expires: ticket.expires };
  }
  cancel(id: string, conversation: NonNullable<Ticket['conversation']>) {
    this.expire();
    const t = this.tickets.find(row => row.id === id);
    if (!t || t.active || !conversation || t.conversation !== conversation) reject();
    this.tickets = this.tickets.filter(row => row !== t);
    this.record('Cancelled by requester', t);
    this.changed();
    return { cancelled: true };
  }
  decide(id: string, action: 'allow' | 'deny' | 'revoke', offer?: Offer, mode?: Mode, minutes?: number) {
    this.expire();
    const t = this.tickets.find((row) => row.id === id);
    if (!t || t.active !== (action === 'revoke')) reject();
    if (action === 'allow') {
      if (
        !offer ||
        JSON.stringify(offer) !== JSON.stringify(t.offer) ||
        !mode ||
        minutes === undefined ||
        (minutes === 0 ? mode !== 'write' || !canTrust(t) : ![5, 15, 60].includes(minutes)) ||
        (mode === 'write' && t.mode !== 'write') ||
        (mode === 'ask' && t.mode === 'read')
      )
        reject();
      const operations = selection(
        offer,
        mode === 'read' ? t.operations.filter((k) => offer.reads.includes(k)) : t.operations,
        mode,
      );
      const next = {
        ...t,
        active: true,
        mode,
        operations,
        expires: minutes === 0 ? 0 : Math.min(offer.expires || Infinity, Date.now() + minutes * 60000),
      };
      this.tickets = this.tickets.map((row) => (row === t ? next : row));
      this.record(minutes === 0 ? 'Trusted indefinitely' : 'Allowed', next);
    } else {
      this.tickets = this.tickets.filter((row) => row !== t);
      this.cooldown.set(t.offer.service, Date.now() + 300000);
      this.record(action === 'deny' ? 'Denied' : 'Revoked', t);
    }
    this.changed();
  }
}
