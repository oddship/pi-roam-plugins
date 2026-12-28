// SPDX-License-Identifier: MIT
import {
  allow,
  callerKeyOf,
  constant,
  defineFacet,
  deny,
  forbidden,
  Workspace,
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
  WorkspaceKindOf,
  Things,
  type ServerCommand,
} from '@earendil-works/pi-roam/v1/server';
import { ThisDevice } from '@earendil-works/pi-roam/v1/environments';
import { agentsHoldWork } from '@earendil-works/pi-roam/v1/server/control';
import { pushError } from './push-errors.ts';
import { destination, transfer, validateBranch, type Change } from './git.ts';
import { AgentKind, SessionControl } from '@earendil-works/pi-roam/v1/sessions';
import { app, Agent, Owner, type Offer } from './plugin.ts';
import { SessionRemoved } from '@earendil-works/pi-roam/v1/server/sessions';
import { serveTrust, Trust } from './trust.ts';
import { AccessProblem, Book } from './book.ts';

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
function unavailable(error?: unknown): never {
  throw forbidden(error instanceof AccessProblem ? error.message :
    'Access could not be confirmed. Check access_status and ask the owner to verify the connector in Settings.');
}

export default defineFacet((host, facet) => {
  serveTrust(host);
  // Session eligibility is refreshed by access_status/request. Never copy a project
  // grant into a session: revocation must also invalidate already-open leases.
  const eligible = new Map<WorkspaceId, Offer>();
  function inherited(workspace: WorkspaceId) {
    const o = eligible.get(workspace);
    if (!o?.project) return;
    return books.get(o.project)?.tickets.find(({ offer: p, active, expires }) => active && expires === 0 &&
      p.project === o.project && p.scope === o.scope && p.identity === o.identity && p.origin === o.origin &&
      p.thing === o.thing && p.revision === o.revision && p.pushFolder === o.pushFolder &&
      p.pushBranch === o.pushBranch && p.pushRepository === o.pushRepository);
  }
  const loaded = new Map<WorkspaceId, Promise<void>>();
  const deciding = new Set<WorkspaceId>();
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
      const next = Math.min(...b.tickets.map((t) => t.expires || Infinity));
      if (Number.isFinite(next))
        timers.set(
          workspace,
          setTimeout(() => b.expire(), Math.max(1, next - Date.now())),
        );
      else timers.delete(workspace);
      timers.get(workspace)?.unref();
      for (const update of listeners.get(workspace) ?? []) update();
      for (const [session, offer] of eligible) if (offer.project === workspace)
        for (const update of listeners.get(session) ?? []) update();
    });
    books.set(workspace, b);
    return b;
  }
  async function load(workspace: WorkspaceId, ctx: Context) {
    const existing = loaded.get(workspace);
    if (existing) return existing;
    const b = book(workspace);
    const opening = (async () => {
      const store = await ctx.get(Trust, {});
      const { ticket } = await store.read({ workspace }, ctx);
      if (!ticket) return;
      const kind = (await ctx.get(WorkspaceKindOf, { workspace })).kind.value;
      if (books.get(workspace) === b) b.restore(kind === 'pi.coding.project'
        ? { ...ticket, offer: { ...ticket.offer, project: workspace } } : ticket);
    })();
    loaded.set(workspace, opening);
    try { await opening; } catch (error) {
      if (loaded.get(workspace) === opening) loaded.delete(workspace);
      throw error;
    }
  }
  facet.contribute(SessionRemoved, async (session, ctx) => {
    eligible.delete(session);
    loaded.delete(session);
    clearTimeout(timers.get(session));
    timers.delete(session);
    books.delete(session);
    for (const update of listeners.get(session) ?? []) update();
    listeners.delete(session);
    await (await ctx.get(Trust, {})).save({ workspace: session }, ctx);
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
      let target;
      try { target = destination(service, origin, scope, identity, metadata); }
      catch { throw pushError('destination'); }
      const folder = await checkout(ctx, workspace).catch(() => { throw pushError('checkout'); });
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
    lease(workspace: WorkspaceId, thing: ThingId, revision: string, project?: WorkspaceId) {
      const local = books
        .get(workspace)
        ?.tickets.find(
          (t) => t.active && t.offer.thing === thing && t.offer.revision === revision && (!t.expires || t.expires > Date.now()),
        );
      const shared = project && inherited(workspace);
      const t = local ?? (shared && shared.offer.project === project && shared.offer.thing === thing &&
        shared.offer.revision === revision ? shared : undefined);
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
    const github = result.find(o => o.service === 'GitHub' && o.pushFolder && o.project && !o.expires &&
      o.writes.includes('push') && o.reads.includes('summary'));
    const previous = inherited(workspace);
    if (github?.project) {
      await load(github.project, ctx);
      eligible.set(workspace, github);
    } else eligible.delete(workspace);
    if (previous !== inherited(workspace))
      for (const update of listeners.get(workspace) ?? []) update();
    return result;
  }
  host.serve(
    Agent,
    ({ workspace }, _principal, _admitted, self) => {
      const table = self.registry(ServerCommands);
      return {
        list: async (_, ctx) => {
          await load(workspace, ctx);
          const available = await offers(workspace, table.value, ctx);
          const b = books.get(workspace);
          b?.reconcile(available);
          return {
            services: available.map(({ service, scope, reads, writes, direct, pushBranch, expires, revision }) => {
              const local = b?.tickets.find((row) => row.offer.service === service && row.offer.revision === revision);
              const shared = !local?.active && service === 'GitHub' ? inherited(workspace) : undefined;
              const t = shared ?? local;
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
                ...(t?.active && { active: { ...(shared && { project: true }), mode: t.mode, operations: t.operations, expires: t.expires } }),
              };
            }),
          };
        },
        cancel: async ({ id, conversation }, ctx) => {
          // Never race the durable commit of an owner approval.
          if (deciding.has(workspace)) unavailable();
          try {
            return books.get(workspace)?.cancel(id, conversation) ?? unavailable();
          } catch (error) {
            return unavailable(error);
          }
        },
        request: async ({ input, conversation }, ctx) => {
          await load(workspace, ctx);
          const offer = (await offers(workspace, table.value, ctx)).find((o) => o.service === input.service);
          if (!offer) unavailable();
          if (offer.service === 'GitHub' && inherited(workspace))
            throw forbidden('Project access already exists. Check access_status for the effective permissions.');
          try {
            return book(workspace).request(offer, input, conversation);
          } catch (error) {
            return unavailable(error);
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
      let parent: WorkspaceId | undefined;
      const update = self.writable(0);
      self.open(
        async (ctx) => {
          await runtime.value.host.root(async root => {
            await load(workspace, root);
            const place = await root.get(Workspace, { workspace });
            const above = place.info.value.parent;
            if (above && (await root.get(Workspace, { workspace: above })).info.value.kind === 'pi.coding.project') {
              parent = above;
              await load(parent, root);
            }
          }, ctx);
          update.set(update.value + 1);
          const refresh = () => update.set(update.value + 1);
          const stop = watch(workspace, refresh);
          const stopParent = parent && watch(parent, refresh);
          return () => { stop(); stopParent?.(); };
        },
        (stop) => stop(),
      );
      return {
        tickets: self.derive([update], () => b.tickets),
        projectTickets: self.derive([update], () => parent ? book(parent).tickets.filter(t => t.offer.project === parent && !t.expires) : []),
        history: self.derive([update], () => b.history),
        decide: async ({ id, action, mode, minutes, project }, ctx) => {
          await load(workspace, ctx);
          const target = project ?? workspace;
          if (project && (project !== parent || action === 'deny' || (action === 'allow' && minutes !== 0))) unavailable();
          const source = project && action === 'revoke' ? book(project) : b;
          const t = source.tickets.find((t) => t.id === id);
          if (!t || (project && t.offer.project !== project)) unavailable();
          const current =
            action === 'allow'
              ? (await offers(workspace, table.value, ctx)).find((o) => o.thing === t.offer.thing)
              : undefined;
          if (deciding.has(workspace) || deciding.has(target) || !source.tickets.includes(t)) unavailable();
          if (project && action === 'allow' && book(project).tickets.some(row =>
            row.offer.thing === t.offer.thing && row.offer.revision === t.offer.revision)) unavailable();
          deciding.add(target);
          deciding.add(workspace);
          try {
            if ((action === 'allow' && minutes === 0) || (action === 'revoke' && !t.expires)) {
              // Validate before writing. Publish authority only after the durable decision commits.
              const draft = new Book(() => {});
              draft.tickets = [t];
              draft.decide(id, action, current, mode, minutes);
              const next = draft.tickets[0];
              const store = await ctx.get(Trust, {});
              const saved = next ? {
                id, offer: next.offer, operations: next.operations, mode: next.mode,
                active: true, expires: 0, reason: 'Previously approved by the owner',
              } : undefined;
              if (saved) {
                const { project: _scope, ...offer } = saved.offer;
                await store.save({ workspace: target, ticket: { ...saved, offer } }, ctx);
              } else await store.save({ workspace: target }, ctx);
              if (project && saved) {
                const shared = book(project);
                shared.tickets = [saved];
                b.tickets = b.tickets.filter(row => row !== t);
                b.history = [...draft.history.map(event => ({ ...event, project: true })), ...b.history.slice(0, 49)];
                shared.changed();
                b.changed();
              } else if (next) {
                b.tickets = b.tickets.map(row => row === t ? next : row);
                b.history = [...draft.history, ...b.history.slice(0, 49)];
                b.changed();
              } else source.decide(id, action);
            } else b.decide(id, action, current, mode, minutes);
          } catch (error) {
            unavailable(error);
          } finally {
            deciding.delete(target);
            deciding.delete(workspace);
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
                        ? 'Owner approved connector access. Check access_status and continue the original task only within the effective grant.'
                        : 'Access denied. Do not repeat this request.',
                  },
                  root,
                );
              }, ctx);
            } catch {
              b.history = [{ at: Date.now(), action: 'Agent notification failed. Continue in chat.' }, ...b.history.slice(0, 49)];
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
