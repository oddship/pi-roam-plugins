import { accessSync, constants, lstatSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { createHash } from "node:crypto";
import {
  allow,
  arr,
  callerKeyOf,
  constant,
  type Context,
  type Ctx,
  deny,
  type FacetHost,
  forbidden,
  type IdOf,
  idOf,
  type PiRoamPrincipal,
  type SessionId,
  str,
  type Static,
  ThingsList,
  until,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { type ServerRuntime, SessionAccess, Things } from "@earendil-works/pi-roam/v1/server";
import { agentsHoldWork } from "@earendil-works/pi-roam/v1/server/control";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { AgentJobs, Jobs, type NewJob, verbs } from "./agent.ts";
import type { Patch } from "./contract.ts";
import type { Engine, Job } from "./engine.ts";
import { scheduler } from "./plugin.ts";

// V1 and V2 store disabled verbs, including manage. New verbs default on.
const switches = scheduler.thingValue(Jobs, "switches", {
  ...switchesValue(verbs),
  version: 3,
  migrate(old, from) {
    if (
      (from !== 1 && from !== 2) ||
      !Array.isArray(old) ||
      !old.every((name): name is string => typeof name === "string")
    )
      throw Error("Invalid scheduler switch state");
    return [...old];
  },
});
const Flags = scheduler.local("flags", {
  version: 1,
  params: { thing: str<IdOf<typeof Jobs>>() },
  members: { disabled: arr(str()) },
});
type Root = Ctx<PiRoamPrincipal>;
type Verb = (typeof verbs)[number];
const keyFor = (session: SessionId) => callerKeyOf({ kind: "agent", session });

// Agent schedules are authorized by the scheduler's Use grant, not a person's Send.
// Read grants as the server with the authenticated worker's caller key, never a supplied identity.
export async function agentGrant(
  root: Root,
  session: SessionId,
  verb: Verb,
  expected?: string,
  also: Verb[] = [],
) {
  const callerKey = keyFor(session);
  const access = await root.get(SessionAccess, { session, callerKey });
  const rights = await until(access.answer, (a) => a !== undefined, root);
  if (!rights?.ticks.includes("configure")) throw forbidden("Session Configure required");
  const places = await root.get(ThingsList, { workspace: session, kind: Jobs.name, from: "" });
  const row = (await until(places.list, () => true, root)).rows.findLast((r) => !r.hidden);
  const thing = row && idOf(Jobs, row);
  if (!thing || (expected !== undefined && thing !== expected))
    throw forbidden("Scheduler grant no longer in effect");
  const answer = await (await root.get(Things, {})).answerOf({ workspace: session, thing, callerKey }, root);
  if (!answer?.ticks.includes("use")) throw forbidden("Scheduler Use required");
  const flags = await root.get(Flags, { thing });
  const required = [verb, ...also];
  const disabled = await until(flags.disabled, () => true, root);
  if (required.some((v) => disabled.includes(v))) throw forbidden("Scheduler tool disabled");
  if (
    (required.includes("schedule") || required.includes("list_probes")) &&
    !(await agentsHoldWork(session, root))
  )
    throw forbidden("Work on This device required");
  return { thing, flags, access, places };
}

export async function agentRun(
  runtime: ServerRuntime,
  session: SessionId,
  owner: string,
  grant: string,
  ctx: Context,
  run: (guarded: Context) => Promise<void>,
  waiting = false,
) {
  if (owner !== keyFor(session)) throw forbidden("Wrong session");
  await runtime.host.root(async (root) => {
    const { flags, access, places } = await agentGrant(
      root,
      session,
      "schedule",
      grant,
      waiting ? ["wait"] : [],
    );
    const stop = new AbortController();
    const watching = withAbortSignal(stop.signal, root);
    const revoke = () => stop.abort();
    void until(
      flags.disabled,
      (off) => off.includes("schedule") || (waiting && off.includes("wait")),
      watching,
    ).then(revoke, revoke);
    void until(access.answer, (a) => !a?.ticks.includes("configure"), watching).then(revoke, revoke);
    void until(places.list, (rows) => rows.rows.findLast((r) => !r.hidden)?.thing !== grant, watching).then(
      revoke,
      revoke,
    );
    try {
      await run(watching);
    } finally {
      stop.abort();
    }
  }, ctx);
}

// Only inspect metadata in the administrator-managed directory. Never follow
// symlink entries or expose filesystem errors, paths, or program contents.
export function installedProbes(folder: string) {
  const dir = join(folder, "probes");
  try {
    if (!lstatSync(dir).isDirectory()) return [];
    return readdirSync(dir)
      .filter((name) => {
        if (!/^[a-z][a-z0-9_-]{0,47}$/.test(name)) return false;
        const path = join(dir, name);
        try {
          if (!lstatSync(path).isFile()) return false;
          accessSync(path, constants.X_OK);
          return true;
        } catch {
          return false;
        }
      })
      .sort();
  } catch {
    return [];
  }
}

export function validateTiming(input: Patch, creating: boolean) {
  const { at, cron, zone, until, minutes, probe } = input;
  if ([at, cron, until, zone].some((v) => v !== undefined && !v.trim())) throw Error("Empty timing field");
  if ([at, cron, until].filter((v) => v !== undefined).length > 1 || ((at || cron) && minutes !== undefined))
    throw Error("Choose one schedule mode");
  if (!!cron !== !!zone) throw Error("Specify cron and zone together");
  if (creating && !at && !cron && minutes === undefined) throw Error("Interval minutes required");
  if (until && (probe === "" || (creating && !probe))) throw Error("Wait requires a probe");
}

type Clock = {
  runtime: ServerRuntime;
  engine: Engine;
  manual(job: Job, signal: AbortSignal, recheck: () => Promise<unknown>): Promise<void>;
};

export function serveAgentJobs(host: FacetHost<PiRoamPrincipal>, clock: () => Clock) {
  serveToolSwitches(host, Jobs, verbs, switches);
  host.serve(Flags, ({ thing }, self) => ({ disabled: switches.at(self, thing).value }));
  host.serve(
    AgentJobs,
    (_params, _principal, { session }) => {
      const owner = keyFor(session);
      const use = async <T>(
        verb: Verb,
        ctx: Context,
        action: (current: Clock, grant: string) => T,
        also: Verb[] = [],
      ) => {
        const current = clock();
        return current.runtime.host.root(
          async (root) => {
            const { thing } = await agentGrant(root, session, verb, undefined, also);
            root.abortSignal?.throwIfAborted();
            if (clock() !== current) throw forbidden("Scheduler restarting");
            return action(current, thing);
          },
          withAbortSignal(AbortSignal.timeout(10000), ctx),
        );
      };
      const find = (engine: Engine, id: string, grant: string) => {
        const job = engine
          .candidates(owner)
          .find(
            (j) =>
              j.owner === owner &&
              j.schedule.session === session &&
              j.schedule.id === id &&
              j.grant === grant,
          );
        if (!job) throw forbidden("Schedule unavailable");
        return job;
      };
      const create = (
        { call, ...input }: Static<typeof NewJob> & { call: string },
        ctx: Context,
        wait = false,
      ) =>
        use(
          "schedule",
          ctx,
          ({ engine }, grant) => {
            validateTiming(input, true);
            const id = createHash("sha256")
              .update(JSON.stringify([session, grant, call]))
              .digest("hex");
            return engine.add(
              owner,
              {
                ...input,
                session,
                minutes: input.minutes ?? 1,
                probe: input.probe ?? "",
                onArchive: input.onArchive ?? "pause",
              },
              Date.now(),
              { id, grant },
            );
          },
          wait || input.until ? ["wait"] : [],
        );
      return {
        schedule: (input, ctx) => create(input, ctx),
        wait: (input, ctx) => create(input, ctx, true),
        listProbes: (_, ctx) =>
          use("list_probes", ctx, ({ runtime }) => ({
            probes: installedProbes(join(runtime.dataDir, scheduler.name)),
          })),
        run: async ({ id }, ctx) => {
          const { current, grant, job } = await use(
            "schedule",
            ctx,
            (current, grant) => ({ current, grant, job: find(current.engine, id, grant) }),
            ["run"],
          );
          // A probe may outlive the short authorization timeout. Check the same
          // grant again at dispatch and immediately before message acceptance.
          const recheck = () =>
            use(
              "schedule",
              ctx,
              (now, thing) => {
                if (now !== current || thing !== grant) throw forbidden("Schedule unavailable");
                return find(now.engine, id, grant).schedule;
              },
              ["run"],
            );
          await current.manual(job, ctx.abortSignal ?? AbortSignal.timeout(90000), recheck);
          return recheck();
        },
        update: ({ id, ...patch }, ctx) =>
          use(
            "schedule",
            ctx,
            ({ engine }, grant) => {
              const job = find(engine, id, grant);
              validateTiming(patch, false);
              return engine.update(job, patch.at || patch.cron ? { ...patch, minutes: 1 } : patch);
            },
            patch.until ? ["update", "wait"] : ["update"],
          ),
        list: (_, ctx) => use("list", ctx, ({ engine }) => ({ jobs: engine.list(owner) })),
        pause: ({ id, paused = true }, ctx) =>
          use(
            "pause",
            ctx,
            ({ engine }, grant) => {
              if (!paused) engine.requireGrant(owner, id, grant);
              engine.change(owner, id, !paused);
              return engine.list(owner).find((row) => row.id === id)!;
            },
            paused ? [] : ["schedule"],
          ),
        remove: ({ id }, ctx) =>
          use("remove", ctx, ({ engine }) => {
            engine.change(owner, id);
            return { removed: true };
          }),
      };
    },
    {
      admit: (_, principal) =>
        constant(
          principal.kind === "worker" ? allow({ session: principal.session }) : deny("Session worker only"),
        ),
    },
  );
}
