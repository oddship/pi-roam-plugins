// SPDX-License-Identifier: MIT
import { app, StoredTicket as Ticket } from './plugin.ts';
import { json, method, obj, opt, WorkspaceId, type FacetHost, type PiRoamPrincipal } from '@earendil-works/pi-roam/v1';

// One pinned GitHub grant per session or coding project. Never store credentials, prompts or pending decisions.
const key = { workspace: WorkspaceId };
const value = obj({ ticket: opt(Ticket) });
const Grants = app.table('push-trust', {
  version: 1, columns: { ...key, ticket: json(Ticket, { version: 1 }) }, key: ['workspace'],
});
export const Trust = app.local('push-trust-store', {
  version: 1, params: {}, members: {
    read: method(obj(key), value),
    save: method(obj({ ...key, ticket: opt(Ticket) })),
  },
});
export function serveTrust(host: FacetHost<PiRoamPrincipal>) {
  host.serve(Trust, (_, self) => {
    const rows = self.table(Grants);
    return {
      read: (key, ctx) => self.tx(async tx => {
        const row = await tx.get(rows, key);
        return row ? { ticket: row.ticket } : {};
      }, ctx),
      save: ({ workspace, ticket }, ctx) => self.tx(async tx => {
        if (ticket) tx.put(rows, { workspace, ticket });
        else tx.delete(rows, { workspace });
        return null;
      }, ctx),
    };
  });
}
