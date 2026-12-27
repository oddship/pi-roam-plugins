// SPDX-License-Identifier: MIT
import {
  admin,
  participant,
  viewer,
  obj,
  arr,
  bool,
  int,
  oneOf,
  str,
  opt,
  method,
  Server,
  ThingId,
  WorkspaceId,
  type Static,
} from '@earendil-works/pi-roam/v1';
import { AgentTools } from '@earendil-works/pi-roam/v1/harness';
import { SavedAccount } from './saved.ts';
import { app, provider } from '../plugin.ts';

export const Input = obj({
  operation: str({ max: 60 }),
  branch: opt(str({ min: 1, max: 200 })),
  commit: opt(str({ min: 40, max: 40 })),
  item: opt(str({ max: 200 })),
  page: opt(int({ min: 1, max: 1000 })),
  text: opt(str({ max: 8000 })),
});
export const Grant = obj({
  revision: str(),
  origin: str({ max: 300 }),
  scope: str({ max: 200 }),
  identity: str(),
  operations: arr(str({ max: 60 }), { max: 64 }),
  shared: bool(),
  agents: bool(),
  // Absent on legacy grants. Never infer requestability from sharing alone.
  requests: opt(bool()),
  direct: opt(bool()),
  pushBranch: opt(str({ min: 1, max: 200 })),
  pushId: opt(str()),
  pushRepository: opt(str()),
  expires: int(),
});
export type Grant = Static<typeof Grant>;
export const Ticket = obj({ id: str(), requester: str(), expires: int(), input: Input, preview: opt(str()) });
// Only validated identifiers and connector metadata belong here. Never store
// operation inputs, responses, exception messages or account credentials.
export const Activity = obj({
  id: str(),
  time: int(),
  actor: str(),
  workspace: WorkspaceId,
  scope: str(),
  operation: str(),
  event: oneOf('configured', 'revoked', 'requested', 'approved', 'denied', 'attempt', 'succeeded', 'failed', 'uncertain'),
});
export type Activity = Static<typeof Activity>;
export const labels = app.messages({
  en: {
    title: provider.name,
    read: 'See grant',
    use: 'Use scoped operations',
    manage: 'Review requests',
    hidden: 'Disabled here',
  },
});
export const Kind = app.thing('access', {
  implements: AgentTools,
  version: 5,
  override: true,
  placeAtLeast: admin,
  make: { atLeast: admin },
  input: obj({}),
  state: { grant: Grant, pending: arr(Ticket), audit: arr(str()), activity: arr(Activity) },
  methods: {
    run: method(obj({ revision: str(), input: Input }), str()),
    decide: method(obj({ id: str(), approve: bool() }), str()),
  },
  ticks: {
    read: { atLeast: viewer, label: labels.message('read'), gives: ['grant'] },
    use: { atLeast: participant, label: labels.message('use'), gives: ['read', 'run'] },
    manage: {
      for: 'people',
      atLeast: admin,
      label: labels.message('manage'),
      gives: ['use', 'pending', 'audit', 'activity', 'decide'],
    },
  },
});
export const Manage = app.remote('manage', {
  version: 5,
  state: { limits: obj({ managed: bool(), origin: str(), operations: arr(str()) }) },
  params: {},
  admission: obj({}),
  hostAddress: () => Server(),
  methods: {
    saved: method(obj({}), SavedAccount),
    link: method(obj({ thing: ThingId, workspace: WorkspaceId, grant: Grant, generation: str({ min: 1, max: 100 }) })),
    configure: method(obj({ thing: ThingId, workspace: WorkspaceId, grant: Grant, token: str({ min: 1, max: 4096 }) })),
    revoke: method(obj({ thing: ThingId, workspace: WorkspaceId, revision: str() })),
  },
});
