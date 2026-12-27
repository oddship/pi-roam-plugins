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
export const Offer = obj({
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
});
export type Offer = Static<typeof Offer>;
export const Request = obj({
  service: id,
  scope: str({ min: 1, max: 200 }),
  mode: opt(Mode),
  operations,
  reason: str({ min: 1, max: 500 }),
});
export type Request = Static<typeof Request>;
const Ticket = obj({
  id,
  conversation: opt(ConversationKey),
  offer: Offer,
  reason: str(),
  mode: Mode,
  operations,
  expires: int(),
  active: bool(),
});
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
      active: opt(obj({ mode: Mode, operations, expires: int() })),
    }),
  ),
});
export const Reply = obj({ id, expires: int() });
export const Agent = app.remote('agent', {
  ...base,
  methods: {
    list: method(obj({}), Status),
    request: method(obj({ input: Request, conversation: opt(ConversationKey) }), Reply),
  },
});
export const Owner = app.remote('owner', {
  ...base,
  state: { tickets: arr(Ticket), history: arr(str()) },
  methods: {
    decide: method(
      obj({
        id,
        action: union([lit('deny'), lit('allow'), lit('revoke')]),
        mode: opt(Mode),
        minutes: opt(int({ min: 1, max: 60 })),
      }),
    ),
  },
});
