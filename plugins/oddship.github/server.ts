// GitHub only
import { WorkspaceKindOf } from '@earendil-works/pi-roam/v1/server';
// End GitHub only
// SPDX-License-Identifier: MIT
import { randomUUID } from 'node:crypto';
import {
  PI_WORKSPACE,
  arr,
  callerKeyOf,
  CallerKey,
  defineFacet,
  forbidden,
  method,
  opt,
  obj,
  str,
  sessionOf,
  ThingId,
  WorkspaceId,
  type Ctx,
  type IdOf,
  type PiRoamPrincipal,
  type PersonId,
  type Static,
} from '@earendil-works/pi-roam/v1';
import {
  admitOwner,
  ServerCommands,
  type ServerCommand,
  callerKey,
  Gives,
  givesTo,
  Things,
  thingServer,
} from '@earendil-works/pi-roam/v1/server';
import { Secrets } from '@earendil-works/pi-roam/v1/server/secrets';
import { limits, matches } from './kit/limits.ts';
import { adapterInfo, contributions } from './kit/registry.ts';
import { app, provider as source } from './plugin.ts';
import { Grant, Kind, Manage, Ticket } from './kit/contract.ts';
import { savedAccounts } from './kit/saved.ts';
import { checkOrigin, send } from './kit/network.ts';

type Context = Ctx<PiRoamPrincipal>;
type PushBridge = {
  protocol: number;
  gitVersion: number;
  pin(service: string, origin: string, scope: string, identity: string, metadata: unknown, branch: string): { id: string; url: string };
  reviewedPush(ctx: Context, workspace: WorkspaceId, service: string, origin: string, scope: string,
    identity: string, metadata: unknown, change: { branch: string; commit: string }, credential: string,
    check: () => void, approved?: string | { branch: string; repository: string; id: string; folder: string }): Promise<string>;
};
function pushBridge(commands: ReadonlyMap<string, ServerCommand>) {
  const entry = commands.get('oddship-session-access') as unknown as PushBridge | undefined;
  return entry?.protocol === 1 && typeof entry.reviewedPush === 'function' ? entry : undefined;
}
const blank: Grant = {
  revision: '',
  origin: '',
  identity: '',
  scope: '',
  operations: [],
  shared: false,
  agents: false,
  expires: 0,
};
const State = obj({
  grant: Grant,
  owner: str(),
  home: WorkspaceId,
  secret: str(),
  audit: arr(str()),
  queue: arr(obj({ ticket: Ticket, workspace: WorkspaceId, actor: CallerKey, lease: opt(str()) })),
});
type State = Static<typeof State>;
const binding = app.thingValue(Kind, 'binding-state', {
  version: 4,
  schema: State,
  migrate(old, from) {
    if (from !== 1 && from !== 2 && from !== 3) throw Error('Unsupported connector binding version');
    // All new fields are optional. Preserve account, grant, review queue and audit;
    // missing request and direct-write flags remain off. Chord validates the result.
    return old as State;
  },
  empty: { owner: '', home: PI_WORKSPACE, grant: blank, secret: '', audit: [], queue: [] },
});
const access = app.local('binding', {
  version: 4,
  params: { thing: ThingId },
  members: {
    current: State,
    set: method(obj({ revision: str(), grant: Grant, secret: str(), owner: str(), home: WorkspaceId })),
  },
});
function record(row: State, what: string) {
  row.audit = [`${new Date().toISOString()} ${what}`, ...row.audit.slice(0, 99)];
}
function effective(
  answers: Record<string, { ticks: string[]; kind: string; depth: number }>,
  thing: string,
  tick: string,
) {
  const current = answers[thing];
  return (
    current?.kind === Kind.name &&
    current.ticks.includes(tick) &&
    !Object.values(answers).some((other) => other.kind === current.kind && other.depth < current.depth)
  );
}
function live(grant: Grant) {
  return grant.expires === 0 || (Number.isSafeInteger(grant.expires) && grant.expires > Date.now());
}
function deny(): never {
  throw forbidden('Check the grant, account, parameters and permissions.');
}

// Keep legacy account addresses out of every shared surface, including tools.
// Private saved links still need the broker's exact identity to dispatch.
function displayGrant(grant: Grant): Grant {
  return source.name === 'LogChef' && grant.shared ? { ...grant, identity: 'LogChef account' } : grant;
}

const linked = 'saved:';
function current(commands: ReadonlyMap<string, import('@earendil-works/pi-roam/v1/server').ServerCommand>) {
  try {
    const policy = limits(source, contributions(commands, source.name));
    if (policy.provider && !pushBridge(commands)) {
      const operations = { ...policy.provider.operations };
      delete operations.push;
      return { ...policy, provider: { ...policy.provider, operations } };
    }
    return policy;
  } catch {
    // An incompatible publisher must not unlock independent mode or block revocation.
    return { provider: null, managed: true, key: '', plugin: undefined };
  }
}
export default defineFacet((host, facet) => {
  const adapter = {
    ...adapterInfo(source), accessVersion: 1, kind: Kind.name,
    async offer(ctx: Context, thing: ThingId, owner: PersonId, workspace: WorkspaceId, commands: ReadonlyMap<string, ServerCommand>) {
      const saved = await ctx.get(access, { thing });
      const row = saved.current.value;
      const g = displayGrant(row.grant);
      if (row.owner !== owner || !row.secret || row.secret.startsWith(linked) || !g.shared ||
          !g.requests || g.agents || !live(g)) return;
      const policy = current(commands);
      if (!policy.provider || !matches(policy, g.revision) || !policy.provider.valid(g.scope)) return;
      const home = await ctx.get(Gives, { workspace: row.home, callerKey: callerKeyOf({ kind: 'person', person: owner }) });
      if (!effective(home.answers.value, thing, 'manage')) return;
      const agent = await ctx.get(Gives, { workspace, callerKey: callerKeyOf({ kind: 'agent', session: sessionOf(workspace) }) });
      const depth = agent.answers.value[thing]?.depth;
      if (!effective(agent.answers.value, thing, 'use') || (workspace === row.home ? depth !== 0 : !depth)) return;
      if (home.answers.value[thing]?.depth !== 0 || saved.current.value.grant.revision !== g.revision) return;
      const { scope, origin, identity, revision, expires } = g;
      return { service: source.name, thing, scope, origin, identity, revision, expires,
// GitHub only
        ...(depth === 1 && g.pushBranch && (await ctx.get(WorkspaceKindOf, { workspace: row.home })).kind.value === 'pi.coding.project' &&
          { project: row.home }),
// End GitHub only
        direct: !!g.direct && !policy.managed,
        ...(!policy.managed && g.pushBranch && g.pushId && g.pushRepository && pushBridge(commands)?.gitVersion === 2 &&
          { pushBranch: g.pushBranch, pushRepository: g.pushRepository }),
        reads: g.operations.filter(k => Object.hasOwn(source.operations,k) && !source.operations[k].write),
        writes: g.operations.filter(k => Object.hasOwn(policy.provider!.operations,k) && source.operations[k].write),
      };
    },
  };
  facet.contribute(ServerCommands, adapter);
  host.serve(access, ({ thing }, self) => {
    const saved = binding.at(self, thing as IdOf<typeof Kind>);
    return {
      current: saved.value,
      set: ({ revision, grant, owner, home, secret }, ctx) =>
        saved.update((row) => {
          if (row.grant.revision !== revision) deny();
          record(row, `${owner} ${secret ? 'configured' : 'revoked'} ${grant.scope || row.grant.scope} at ${home}`);
          return { ...row, owner, home, grant, secret, queue: [] };
        }, ctx),
    };
  });
  // Credential input never travels via Thing creation, traced RPCs or worker tools.
  host.serve(
    Manage,
    (_, principal, _admitted, self) => {
      const things = self.get(Things, {});
      const secrets = self.get(Secrets, {});
      const table = self.registry(ServerCommands);
      async function lookup(ctx: Context) {
        const { plugin, provider } = current(table.value);
        if (!plugin || !provider || principal.kind !== 'person' || principal.person !== (await things.owner({}, ctx)))
          deny();
        const broker = await ctx.get(savedAccounts(plugin), {}, { readyTimeout: 2000 });
        const account = await broker.lookup({ service: source.name, owner: principal.person }, ctx);
        checkOrigin(provider, account.origin);
        return account;
      }
      async function replace(
        thing: ThingId,
        workspace: WorkspaceId,
        grant: Grant,
        ctx: Context,
        token?: string,
        generation?: string,
      ) {
        if (principal.kind !== 'person' || principal.person !== (await things.owner({}, ctx))) deny();
        const owner = principal.person;
        const grants = await ctx.get(Gives, { workspace, callerKey: callerKey(principal) });
        const check = () => {
          if (!effective(grants.answers.value, thing, 'manage') || grants.answers.value[thing].depth !== 0) deny();
        };
        check();
        const saved = await ctx.get(access, { thing });
        return navigator.locks.request(`${Kind.name}:${thing}`, { signal: ctx.abortSignal }, async () => {
          check();
          if (saved.current.value.grant.revision !== grant.revision) deny();
          const snapshot = table.value;
          const { provider, key } = current(snapshot);
          let next = blank;
          const connecting = token !== undefined || generation !== undefined;
          if (connecting) {
            if (
              grant.pushId !== undefined || grant.pushRepository !== undefined ||
              (grant.pushBranch && (key || !grant.operations.includes('push') || pushBridge(snapshot)?.gitVersion !== 2)) ||
              (!key && grant.revision.includes(':')) ||
              !provider ||
              !provider.valid(grant.scope) ||
              !live(grant) ||
              (!grant.shared && (grant.agents || grant.requests)) ||
              (grant.requests && grant.agents) ||
              (grant.operations.includes('push') && (!grant.requests || !grant.operations.includes('summary'))) ||
              (grant.direct && (!grant.requests || !!key || !grant.operations.some(k => provider.operations[k]?.write && !provider.operations[k]?.sensitive))) ||
              !grant.operations.length ||
              new Set(grant.operations).size !== grant.operations.length ||
              !grant.operations.every((key) => Object.hasOwn(provider.operations, key))
            )
              deny();
            let identity: string;
            if (generation) {
              if (grant.shared || grant.agents || grant.operations.some((id) => provider.operations[id].write)) deny();
              const account = await lookup(ctx);
              if (account.generation !== generation || account.origin !== grant.origin) deny();
              identity = account.identity;
            } else {
              if (!token) deny();
              identity = await send(provider, grant.origin, token, ctx.abortSignal, {
                path: provider.identity.path,
                project: provider.identity.parse,
              }).catch(deny);
            }
            if (!identity || identity.length > 256 || !live(grant)) deny();
            next = displayGrant({ ...grant, identity });
            if (grant.pushBranch) {
              const transport = pushBridge(snapshot);
              if (!transport || !token) deny();
              const { path } = provider.operations.summary.request(grant.scope, { operation: 'summary' });
              const metadata = await send(provider, grant.origin, token, ctx.abortSignal, { path, project: data => data }).catch(deny);
              const pin = transport.pin(source.name, grant.origin, grant.scope, identity, metadata, grant.pushBranch);
              next = { ...next, pushId: pin.id, pushRepository: pin.url };
            }
          }
          check();
          if (connecting && snapshot !== table.value) deny();
          const previous = saved.current.value.secret;
          const old = previous.startsWith(linked) ? '' : previous;
          await secrets.keepOnly({ thing, tokens: old ? [old] : [] }, ctx);
          const secret = generation
            ? linked + generation
            : token
              ? await secrets.put({ thing, value: new TextEncoder().encode(token) }, ctx)
              : '';
          check();
          if (connecting && snapshot !== table.value) deny();
          await saved.set(
            {
              revision: grant.revision,
              grant: { ...next, revision: (connecting ? key : '') + randomUUID() },
              home: workspace,
              owner,
              secret,
            },
            ctx,
          );
          if (old) await secrets.remove({ thing, token: old }, ctx);
          return null;
        });
      }
      return {
        limits: self.derive([table], ([entries]) => {
          const { managed, provider } = current(entries);
          return { managed, origin: provider?.fixedOrigin ?? '', operations: Object.keys(provider?.operations ?? {}) };
        }),
        saved: (_, ctx) => lookup(ctx).catch(deny),
        link: ({ thing, workspace, grant, generation }, ctx) =>
          replace(thing, workspace, grant, ctx, undefined, generation),
        configure: ({ thing, workspace, grant, token }, ctx) => replace(thing, workspace, grant, ctx, token),
        revoke: ({ thing, workspace, revision }, ctx) => replace(thing, workspace, { ...blank, revision }, ctx),
      };
    },
    { admit: admitOwner, untraced: true },
  );
  thingServer(host, Kind, {
    values: [binding],
    making: async ({ by }, ctx) => {
      if (by.kind !== 'person' || by.person !== (await (await ctx.get(Things, {})).owner({}, ctx))) deny();
    },
    implement: ({ thing, workspace, self, caller }) => {
      const saved = binding.at(self, thing);
      const table = self.registry(ServerCommands);
      const actor = callerKeyOf(caller);
      const grants = givesTo(self, workspace, caller);
      const secrets = self.get(Secrets, {});
      const things = self.get(Things, {});
      const owns = (row: State) => caller.kind === 'person' && caller.person === row.owner;
      // The optional broker can narrow an explicitly requestable grant only.
      // Resolve the lease again at dispatch, never from a worker-supplied mode.
      type Bridge = {
        protocol: number;
        watch(session: WorkspaceId, update: () => void): () => void;
        lease(session: WorkspaceId, thing: ThingId, revision: string, project?: WorkspaceId):
          { id: string; operations: string[]; expires: number; mode: string; pushFolder?: string } | undefined;
      };
      const bridge = () => {
        const entry = table.value.get('oddship-session-access') as unknown as Bridge | undefined;
        return entry?.protocol === 1 ? entry : undefined;
      };
      const lease = (row: State) => row.grant.requests && row.grant.shared && !row.grant.agents &&
        !row.secret.startsWith(linked) ? bridge()?.lease(workspace, thing, row.grant.revision,
          grants.value[thing]?.depth === 1 ? row.home : undefined) : undefined;
      const refreshed = self.writable(0);
      if (caller.kind === 'agent' || caller.kind === 'person') {
        self.open(async () => bridge()?.watch(workspace, () => refreshed.set(refreshed.value + 1)), stop => stop?.());
      }
      const visible = (row: State) =>
        owns(row) ||
        (row.grant.shared &&
          (caller.kind === 'person' || (caller.kind === 'agent' && caller.session === workspace && (row.grant.agents || !!lease(row)))));
      // The current workspace may inherit this connector. Its answer gives
      // depth but not the placement ID. Watch the owner's answer at the
      // original home, never accepting a result for a different revision.
      const inherited = self.derive([saved.value, refreshed, table], ([row]) =>
        row.secret && row.home !== workspace && visible(row) ? row.grant.revision : '',
      );
      const confirmed = self.writable('');
      self.on(inherited, async ({ value: revision }, ctx) => {
        confirmed.set('');
        if (!revision) return;
        const row = saved.value.value;
        const owner = await things.owner({}, ctx);
        if (row.owner !== owner || row.grant.revision !== revision) return;
        const home = await ctx.get(Gives, {
          workspace: row.home,
          callerKey: callerKeyOf({ kind: 'person', person: owner }),
        });
        const changes = await inherited.watch(ctx);
        try {
          if (changes.value !== revision) return;
          const answers = await home.answers.watch(ctx);
          try {
            changes.start(async () => { await answers.stop(); });
            const update = (depth?: number) => confirmed.set(depth === 0 ? revision : '');
            update(answers.value[thing]?.depth);
            answers.start(async (call) => update(call.kind === 'value' ? call.value[thing]?.depth : undefined));
            await answers.closed;
          } finally {
            await answers.stop();
          }
        } finally {
          await changes.stop();
          if (!ctx.abortSignal?.aborted) confirmed.set('');
        }
      });
      const placed = self.derive([saved.value, grants, confirmed], ([row, answers, revision]) => {
        const depth = answers[thing]?.depth;
        return row.home === workspace ? depth === 0 :
          !!revision && revision === row.grant.revision && depth !== undefined && depth > 0;
      });
      async function execute(
        ctx: Context,
        revision: string,
        input: Static<typeof Ticket>['input'],
        review?: State['queue'][number],
      ) {
        const row = saved.value.value;
        const g = row.grant;
        const snapshot = table.value;
        const currentPolicy = current(snapshot);
        const provider = currentPolicy.provider;
        if (!provider || !matches(currentPolicy, g.revision)) deny();
        if (
          !row.secret ||
          !visible(row) ||
          !provider.valid(g.scope) ||
          !g.operations.includes(input.operation) ||
          !Object.hasOwn(provider.operations, input.operation)
        )
          deny();
        const operation = provider.operations[input.operation];
        const session = caller.kind === 'agent' || review?.lease ? lease(row) : undefined;
        if (caller.kind === 'agent' && !g.agents && !session) deny();
        if (review?.lease && review.lease !== session?.id) deny();
        if (session && (!session.operations.includes(input.operation) || (operation.write && session.mode === 'read'))) deny();
        const direct = !review && session?.mode === 'write' && g.direct && !currentPolicy.managed && !operation.sensitive;
        const personal = row.secret.startsWith(linked);
        if (personal && (!owns(row) || g.shared || g.agents || operation.write || !currentPolicy.plugin)) deny();
        const requester = review?.actor ?? actor;
        const who = await ctx.get(Gives, { workspace, callerKey: requester });
        const owner = await things.owner({}, ctx);
        const home = await ctx.get(Gives, {
          workspace: row.home,
          callerKey: callerKeyOf({ kind: 'person', person: owner }),
        });
        const check = () => {
          if (
            table.value !== snapshot ||
            ctx.abortSignal?.aborted ||
            row.owner !== owner ||
            revision !== (session && !review ? session.id : g.revision) ||
            (session && lease(row)?.id !== session.id) ||
            saved.value.value.grant.revision !== g.revision ||
            !live(g) ||
            home.answers.value[thing]?.depth !== 0 ||
            !placed.value ||
            !effective(who.answers.value, thing, 'use') ||
            !effective(grants.value, thing, review ? 'manage' : 'use') ||
            (review && (!owns(row) || review.ticket.expires <= Date.now()))
          )
            deny();
        };
        check();
        const pushing = input.operation === 'push';
        if (!pushing && (input.branch !== undefined || input.commit !== undefined)) deny();
        const request = (() => {
          try {
            if (pushing) return provider.operations.summary.request(g.scope, { operation: 'summary' });
            return operation.request(g.scope, input);
          } catch {
            return deny();
          }
        })();
        const log = `${requester} ${workspace} ${input.operation} ${g.scope}`;
        let preview: string | undefined;
        if (pushing) {
          const transport = pushBridge(snapshot);
          const { branch, commit } = input;
          const authorized = !review && session?.mode === 'write' && !currentPolicy.managed &&
            transport?.gitVersion === 2 && g.pushBranch && branch === g.pushBranch && g.pushId && g.pushRepository &&
            session.pushFolder ? { branch, id: g.pushId, repository: g.pushRepository, folder: session.pushFolder } : undefined;
          if (!transport || !session || (!authorized && session.mode !== 'ask') || !session.operations.includes('summary') ||
            !branch || !commit || input.page !== undefined || input.item !== undefined || input.text !== undefined ||
            (review && !review.ticket.preview)) deny();
          const bytes = await secrets.get({ thing, token: row.secret }, ctx);
          if (!bytes) deny();
          const credential = new TextDecoder().decode(bytes);
          check();
          const metadata = await send(provider, g.origin, credential, ctx.abortSignal, {
            path: request.path, project: data => data,
          }).catch(deny);
          check();
          const result = await transport.reviewedPush(ctx, workspace, source.name, g.origin, g.scope, g.identity,
            metadata, { branch, commit }, credential, check, authorized ?? review?.ticket.preview).catch(deny);
          if (review || authorized) {
            await saved.update((current) => {
              if (current.grant.revision === g.revision) record(current, `Verified ${log} ${branch} ${commit}`);
              return current;
            }, ctx);
            return result;
          }
          preview = result;
        }
        if (operation.write && !review && !direct) {
          const ticket = { id: randomUUID(), requester, expires: Math.min(session?.expires ?? Infinity, Date.now() + 300000), input, ...(preview && { preview }) };
          await saved.update((current) => {
            check();
            if (current.grant.revision !== g.revision) deny();
            current.queue = current.queue.filter((r) => r.ticket.expires > Date.now());
            if (current.queue.length >= 20) deny();
            current.queue.push({ workspace, actor, ticket, ...(session && { lease: session.id }) });
            record(current, `Requested ${log}`);
            return current;
          }, ctx);
          if (pushing) return 'Not pushed. Pending owner review in this session’s connector for up to five minutes.';
          return session ? 'Pending owner approval for up to five minutes while session access is active.' : 'Pending owner approval in this workspace for five minutes.';
        }
        if (review && !operation.write) deny();
        const token = personal ? null : await secrets.get({ thing, token: row.secret }, ctx);
        await saved.update((current) => {
          check();
          if (current.grant.revision !== g.revision) deny();
          record(current, `Attempt ${log}`);
          return current;
        }, ctx);
        check();
        if (!token) {
          if (!personal || !currentPolicy.plugin) deny();
          const broker = await ctx.get(savedAccounts(currentPolicy.plugin), {}, { readyTimeout: 2000 });
          check();
          const result = await broker
            .read(
              {
                ...input,
                owner,
                service: source.name,
                generation: row.secret.slice(linked.length),
                origin: g.origin,
                identity: g.identity,
                scope: g.scope,
              },
              ctx,
            )
            .catch(deny);
          check();
          return result;
        }
        const result = await send(provider, g.origin, new TextDecoder().decode(token), ctx.abortSignal, request).catch(
          deny,
        );
        check();
        return JSON.stringify(result);
      }
      // Take expired tools out of the harness even if no further requests arrive.
      // Execution checks the absolute deadline separately before and after I/O.
      const wake = self.writable(0);
      if (caller.kind === 'agent' || caller.kind === 'person') {
        let timer: ReturnType<typeof setTimeout> | undefined;
        let stopped = false;
        self.open(
          async () => null,
          () => {
            stopped = true;
            clearTimeout(timer);
          },
        );
        self.on(saved.value, ({ value: { grant } }) => {
          clearTimeout(timer);
          if (!grant.expires) return;
          function arm() {
            if (stopped) return;
            const remaining = grant.expires - Date.now();
            if (remaining <= 0) wake.set(wake.value + 1);
            else timer = setTimeout(arm, Math.min(remaining, 2147483647));
          }
          arm();
        });
      }
      return {
        grant: () =>
          self.derive([saved.value, wake, table, placed, refreshed], ([row, , entries, atHome]) => {
            if (!visible(row) || (!owns(row) && !live(row.grant))) return blank;
            const grant = displayGrant(row.grant);
            if (!row.secret || (atHome && matches(current(entries), grant.revision))) {
              const session = caller.kind === 'agent' ? lease(row) : undefined;
              if (!session) return caller.kind === 'agent' && !grant.agents ? blank : grant;
              // Omit ungranted fields entirely: state deltas must be valid JSON.
              const { pushBranch, pushId: _id, pushRepository: _repository, ...visibleGrant } = grant;
              return { ...visibleGrant, agents: true, revision: session.id, expires: session.expires,
                direct: session.mode === 'write' && !!grant.direct && !current(entries).managed,
                ...(session.mode === 'write' && session.pushFolder && session.operations.includes('push') && pushBranch && { pushBranch }),
                operations: grant.operations.filter(k => session.operations.includes(k) && (k !== 'push' ||
                  ((session.mode === 'ask' || (session.mode === 'write' && session.pushFolder && grant.pushBranch && !current(entries).managed)) &&
                    session.operations.includes('summary') && !!pushBridge(entries)))) };
            }
            // The owner needs the revision to revoke or replace suspended access.
            return owns(row) ? { ...grant, operations: [] } : blank;
          }),
        audit: () => self.derive([saved.value], ([row]) => (owns(row) ? row.audit : [])),
        pending: () =>
          self.derive([saved.value, table, placed, refreshed], ([row, entries, atHome]) =>
            atHome && owns(row) && matches(current(entries), row.grant.revision)
              ? row.queue.filter((q) => q.workspace === workspace && q.ticket.expires > Date.now() && (!q.lease || lease(row)?.id === q.lease)).map((q) => q.ticket)
              : [],
          ),
        run: ({ revision, input }, ctx) => execute(ctx, revision, input),
        decide: async ({ id, approve }, ctx) => {
          const row = saved.value.value;
          const entry = row.queue.find((q) => q.workspace === workspace && q.ticket.id === id);
          if (!entry || !owns(row) || !placed.value || row.owner !== (await things.owner({}, ctx))) deny();
          // Consume atomically before any external effect, including on failure.
          await saved.update((current) => {
            if (
              !placed.value ||
              current.grant.revision !== row.grant.revision ||
              !current.queue.some((q) => q.ticket.id === id) ||
              !effective(grants.value, thing, 'manage')
            )
              deny();
            current.queue = current.queue.filter((q) => q.ticket.id !== id);
            record(
              current,
              `${actor} ${approve ? 'approved' : 'dismissed'} ${entry.actor} ${entry.ticket.input.operation} ${workspace}`,
            );
            return current;
          }, ctx);
          return approve ? execute(ctx, row.grant.revision, entry.ticket.input, entry) : 'Dismissed';
        },
      };
    },
  });
});
