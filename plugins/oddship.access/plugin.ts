// SPDX-License-Identifier: MIT
import {
  plugin,
  obj,
  str,
  arr,
  int,
  bool,
  lit,
  union,
  method,
  Server,
  WorkspaceId,
  ThingId,
  opt,
  type Static,
} from '@earendil-works/pi-roam/v1';

import { ConversationKey } from '@earendil-works/pi-roam/v1/harness';

export const app = plugin("oddship.access");
export const name = app.id('connectors');
const Mode = union([lit('read'), lit('ask'), lit('write')]);
export type Mode = Static<typeof Mode>;
const id = str({ min: 1, max: 64 });
const operations = arr(id, { min: 1, max: 64 });
const offerFields = {
  service: id,
  thing: ThingId,
  revision: str(),
  scope: str(),
  identity: str(),
  origin: str(),
  reads: arr(id),
  writes: arr(id),
  direct: bool(),
  pushBranch: opt(str()),
  pushRepository: opt(str()),
  pushFolder: opt(str()),
  expires: int(),
};
export const Offer = obj({ ...offerFields, project: opt(WorkspaceId) });
export type Offer = Static<typeof Offer>;
export const Request = obj({
  service: id,
  scope: str({ min: 1, max: 200 }),
  mode: opt(Mode),
  operations,
  reason: str({ min: 1, max: 500 }),
});
export type Request = Static<typeof Request>;
const ticketFields = {
  id,
  conversation: opt(ConversationKey),
  offer: Offer,
  reason: str(),
  mode: Mode,
  operations,
  expires: int(),
  active: bool(),
};
export const Ticket = obj(ticketFields);
// The v1 table stores the scope in its workspace key, never in the offer.
export const StoredTicket = obj({ ...ticketFields, offer: obj(offerFields) });
export type Ticket = Static<typeof Ticket>;
const base = { version: 2, params: { workspace: WorkspaceId }, admission: obj({}), hostAddress: () => Server() };
export const Status = obj({
  services: arr(
    obj({
      service: id,
      scope: str(),
      reads: arr(id),
      writes: arr(id),
      direct: bool(),
      pushBranch: opt(str()),
      expires: int(),
      blocked: bool(),
      pending: bool(),
      active: opt(obj({ mode: Mode, operations, expires: int(), project: opt(bool()) })),
    }),
  ),
});
export const Reply = obj({ id, expires: int() });
export const Cancel = obj({ id });
export const Cancelled = obj({ cancelled: bool() });
export const Agent = app.remote('agent', {
  ...base, version: 3,
  methods: {
    cancel: method(obj({ id, conversation: ConversationKey }), Cancelled),
    list: method(obj({}), Status),
    request: method(obj({ input: Request, conversation: opt(ConversationKey) }), Reply),
  },
});
// Owner-only metadata. Do not copy the reason, identity or any remote payload.
export const AccessEvent = obj({
  at: int(), action: str(), ticket: opt(str()), service: opt(str()), scope: opt(str()),
  mode: opt(Mode), operations: opt(operations), project: opt(bool()),
});
export type AccessEvent = Static<typeof AccessEvent>;
export const Owner = app.remote('owner', {
  ...base, version: 5,
  state: { tickets: arr(Ticket), projectTickets: arr(Ticket), history: arr(AccessEvent) },
  methods: {
    decide: method(
      obj({
        id,
        action: union([lit('deny'), lit('allow'), lit('revoke')]),
        mode: opt(Mode),
        project: opt(WorkspaceId),
        minutes: opt(int({ min: 0, max: 60 })),
      }),
    ),
  },
});

// Only the owner decision can opt in. Never persist mixed or general write grants.
export function canTrust({ offer, operations, mode }: Ticket) {
  return mode === 'write' && offer.service === 'GitHub' && offer.expires === 0 &&
    !!offer.pushBranch && !!offer.pushRepository && !!offer.pushFolder &&
    operations.length === 2 && operations.includes('summary') && operations.includes('push');
}
