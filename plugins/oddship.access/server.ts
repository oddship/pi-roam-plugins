// SPDX-License-Identifier: MIT
import {
  allow,
  callerKeyOf,
  constant,
  defineFacet,
  deny,
  forbidden,
  sessionOf,
  until,
  type Ctx,
  type PiRoamPrincipal,
  type PersonId,
  type ThingId,
  type WorkspaceId,
} from '@earendil-works/pi-roam/v1';
import {
  admitOwner,
  Gives,
  callerKey, OneThing, SessionAccess,
  ServerCommands,
  ServerRuntime,
  Things,
  type ServerCommand,
} from '@earendil-works/pi-roam/v1/server';
import { ThisDevice } from '@earendil-works/pi-roam/v1/environments';
import { agentsHoldWork } from '@earendil-works/pi-roam/v1/server/control';
import { destination, transfer, validateBranch, type Change } from './git.ts';
import { AgentKind, SessionControl } from '@earendil-works/pi-roam/v1/sessions';
import { app, Agent, Owner, type Offer } from './plugin.ts';
import { SessionRemoved } from '@earendil-works/pi-roam/v1/server/sessions';
import { Book } from './book.ts';

type Context = Ctx<PiRoamPrincipal>;
interface Adapter extends ServerCommand {
  accessVersion: number;
  kind: string;
  offer(
    ctx: Context,
    thing: ThingId,
    owner: PersonId,
    workspace: WorkspaceId,
    commands: ReadonlyMap<string, ServerCommand>,
  ): Promise<Offer | undefined>;
}
function unavailable(): never {
  throw forbidden('Check connector settings, session, operation, mode and expiry.');
}

export default defineFacet((host, facet) => {
  const books = new Map<WorkspaceId, Book>();
  const listeners = new Map<WorkspaceId, Set<() => void>>();
  const timers = new Map<WorkspaceId, ReturnType<typeof setTimeout>>();
  function watch(workspace: WorkspaceId, refresh: () => void) {
    const group = listeners.get(workspace) ?? new Set();
    listeners.set(workspace, group);
    group.add(refresh);
    return () => {
      group.delete(refresh);
      if (!group.size) listeners.delete(workspace);
    };
  }
  function book(workspace: WorkspaceId) {
    const found = books.get(workspace);
    if (found) return found;
    const b = new Book(() => {
      clearTimeout(timers.get(workspace));
      const next = Math.min(...b.tickets.map((t) => t.expires));
      if (Number.isFinite(next))
        timers.set(
          workspace,
          setTimeout(() => b.expire(), Math.max(1, next - Date.now())),
        );
      else timers.delete(workspace);
      timers.get(workspace)?.unref();
      for (const update of listeners.get(workspace) ?? []) update();
    });
    books.set(workspace, b);
    return b;
  }
  facet.contribute(SessionRemoved, async (session) => {
    clearTimeout(timers.get(session));
    timers.delete(session);
    books.delete(session);
    for (const update of listeners.get(session) ?? []) update();
    listeners.delete(session);
  });
  async function checkout(ctx: Context, workspace: WorkspaceId) {
    const session = sessionOf(workspace);
    if (!await agentsHoldWork(session, ctx)) unavailable();
    const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
    const access = await ctx.get(SessionAccess, { session, callerKey: callerKey(ctx.principal as PiRoamPrincipal) });
    const answer = await until(access.answer, value => value !== undefined, ctx);
    if (!answer) unavailable();
    const agent = await ctx.get(AgentKind.contract, { workspace: session, thing: answer.agentThing });
    const location = await until(agent.location, value => value !== undefined, ctx);
    if (!location || String(location.machine) !== String(device)) unavailable();
    return location.folder;
  }
  const bridge = {
    // Server-only contract. A trusted account adapter must check its own authorization
    // and pin all destination fields. Nothing here is a worker or command-socket API.
    gitVersion: 2,
    pin(service: string, origin: string, scope: string, identity: string, metadata: unknown, branch: string) {
      validateBranch(branch);
      return destination(service, origin, scope, identity, metadata);
    },
    async reviewedPush(ctx: Context, workspace: WorkspaceId, service: string, origin: string, scope: string,
      identity: string, metadata: unknown, change: Change, credential: string, check: () => void, approved?: string | { branch: string; repository: string; id: string; folder: string }) {
      const target = destination(service, origin, scope, identity, metadata);
      const folder = await checkout(ctx, workspace);
      return transfer(folder, target, change, credential, async () => {
        if (await checkout(ctx, workspace) !== folder) unavailable();
        check();
      }, ctx.abortSignal, approved);
    },
    name: 'oddship-session-access',
    protocol: 1,
    watch,
    async run() {
      return { protocol: 1 };
    },
    lease(workspace: WorkspaceId, thing: ThingId, revision: string) {
      const t = books
        .get(workspace)
        ?.tickets.find(
          (t) => t.active && t.offer.thing === thing && t.offer.revision === revision && t.expires > Date.now(),
        );
      return t ? { id: t.id, mode: t.mode, operations: t.operations, expires: t.expires, pushFolder: t.offer.pushFolder } : undefined;
    },
  };
  facet.contribute(ServerCommands, bridge);
  async function offers(workspace: WorkspaceId, commands: ReadonlyMap<string, ServerCommand>, ctx: Context) {
    const owner = await (await ctx.get(Things, {})).owner({}, ctx);
    const grants = await ctx.get(Gives, {
      workspace,
      callerKey: callerKeyOf({ kind: 'agent', session: sessionOf(workspace) }),
    });
    const result: Offer[] = [];
    for (const [key, command] of commands) {
      const adapter = command as Partial<Adapter>;
      if (!key.startsWith('oddship-adapter:') || adapter.accessVersion !== 1 || !adapter.offer) continue;
      const rows = Object.entries(grants.answers.value).filter(([, v]) => v.kind === adapter.kind);
      const depth = Math.min(...rows.map(([, row]) => row.depth));
      const nearest = rows.filter(([, row]) => row.depth === depth);
      if (nearest.length !== 1 || !nearest[0][1].ticks.includes('use')) continue;
      const [thing] = nearest[0];
      const offer = await adapter.offer(ctx, thing as ThingId, owner, workspace, commands).catch(() => undefined);
      if (offer?.pushBranch) {
        const folder = await checkout(ctx, workspace).catch(() => undefined);
        if (folder) offer.pushFolder = folder;
        else { delete offer.pushBranch; delete offer.pushRepository; }
      }
      if (offer && key === `oddship-adapter:${offer.service}` && offer.thing === thing) result.push(offer);
    }
    return result;
  }
  host.serve(
    Agent,
    ({ workspace }, _principal, _admitted, self) => {
      const table = self.registry(ServerCommands);
      return {
        list: async (_, ctx) => {
          const available = await offers(workspace, table.value, ctx);
          const b = books.get(workspace);
          b?.reconcile(available);
          return {
            services: available.map(({ service, scope, reads, writes, direct, pushBranch, expires, revision }) => {
              const t = b?.tickets.find((row) => row.offer.service === service && row.offer.revision === revision);
              return {
                service,
                scope,
                reads,
                writes,
                direct,
                ...(pushBranch && { pushBranch }),
                expires,
                blocked: b?.blocked(service) ?? false,
                pending: !!t && !t.active,
                ...(t?.active && { active: { mode: t.mode, operations: t.operations, expires: t.expires } }),
              };
            }),
          };
        },
        request: async ({ input, conversation }, ctx) => {
          const offer = (await offers(workspace, table.value, ctx)).find((o) => o.service === input.service);
          if (!offer) unavailable();
          try {
            return book(workspace).request(offer, input, conversation);
          } catch {
            return unavailable();
          }
        },
      };
    },
    {
      admit: ({ workspace }, principal) =>
        constant(
          principal.kind === 'worker' && principal.session === workspace ? allow({}) : deny('Session worker only'),
        ),
      untraced: true,
    },
  );
  host.serve(
    Owner,
    ({ workspace }, _principal, _admitted, self) => {
      const table = self.registry(ServerCommands);
      const runtime = self.registry(ServerRuntime);
      const b = book(workspace);
      const update = self.writable(0);
      self.open(
        async () => watch(workspace, () => update.set(update.value + 1)),
        (stop) => stop(),
      );
      return {
        tickets: self.derive([update], () => b.tickets),
        history: self.derive([update], () => b.history),
        decide: async ({ id, action, mode, minutes }, ctx) => {
          const t = b.tickets.find((t) => t.id === id);
          if (!t) unavailable();
          const current =
            action === 'allow'
              ? (await offers(workspace, table.value, ctx)).find((o) => o.thing === t.offer.thing)
              : undefined;
          try {
            b.decide(id, action, current, mode, minutes);
          } catch {
            unavailable();
          }
          // A lost notification must not roll back or repeat a decision.
          const conversation = t.conversation;
          if (conversation && action !== 'revoke') {
            try {
              await runtime.value.host.root(async (root) => {
                const control = await root.get(SessionControl, { session: sessionOf(workspace) });
                await control.send(
                  {
                    conversation,
                    whenBusy: 'followUp',
                    requestId: `access:${id}`,
                    author: { kind: 'plugin', plugin: app.name, name: 'Connector access' },
                    text:
                      action === 'allow'
                        ? 'Owner approved session access. Check access_status and continue the original task only within the effective grant.'
                        : 'Access denied. Do not repeat this request.',
                  },
                  root,
                );
              }, ctx);
            } catch {
              b.history = ['Agent notification failed. Continue in chat.', ...b.history.slice(0, 49)];
              b.changed();
            }
          }
          return null;
        },
      };
    },
    { admit: admitOwner, untraced: true },
  );
});
