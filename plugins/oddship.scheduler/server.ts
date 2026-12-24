import { schedulerFolder } from "./identity.ts";
import { firstSlot, nextSlot } from "./timing.ts";
import { JobStore } from "./storage.ts";
import { reconcile, serveArchive } from "./archive.ts";
import {
  type CallerKey,
  type Context,
  type Ctx,
  type PiRoamPrincipal,
  contribute,
  defineFacet,
  forbidden,
  type SessionId,
  until,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import {
  admitOwner,
  serveSelections,
  callerKey,
  OwnerAccess,
  ServerRuntime,
  SessionAccess,
} from "@earendil-works/pi-roam/v1/server";
import { SessionControl } from "@earendil-works/pi-roam/v1/sessions";
import { agentGrant, agentRun, serveAgentJobs } from "./agent-server.ts";
import {
  RecentSessions,
  recent,
  sendable,
  checkGrant,
  destination,
  entries,
  counts,
  inScope,
  scopeOf,
} from "./dashboard.ts";
import { SessionPicker, Dashboard, Schedules, ProjectSchedules } from "./contract.ts";
import { Engine, JobError, type Execute, type Outcome, type Job, validate } from "./engine.ts";
import { scheduler } from "./plugin.ts";
import { fingerprint } from "./probe.ts";

export async function authorized(
  runtime: ServerRuntime,
  key: CallerKey,
  session: SessionId,
  ctx: Context,
  work: (context: Context) => Promise<void>,
) {
  const lost = new AbortController();
  const stop = new AbortController();
  const watching = withAbortSignal(stop.signal, ctx);
  const revoke = () => {
    if (!stop.signal.aborted) lost.abort();
  };
  try {
    await runtime.host.root(async (root) => {
      const owner = await root.get(OwnerAccess, { callerKey: key });
      const access = await root.get(SessionAccess, { session, callerKey: key });
      const sends = (v: { ticks: readonly string[] } | null | undefined) =>
        v?.ticks.includes("send") === true;
      if (
        !(await until(owner.owner, (v) => v !== undefined, root)) ||
        !sends(await until(access.answer, (v) => v !== undefined, root))
      )
        throw forbidden("Session send not permitted");
      void until(owner.owner, (v) => !v, watching).then(revoke, revoke);
      void until(access.answer, (v) => !sends(v), watching).then(revoke, revoke);
      try {
        await work(withAbortSignal(lost.signal, ctx));
      } finally {
        stop.abort();
      }
    }, ctx);
  } finally {
    stop.abort();
  }
}

function start(runtime: ServerRuntime, ctx: Context) {
  const folder = schedulerFolder(runtime.dataDir);
  const store = new JobStore(folder);
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let backoff = 0;
  const tasks = new Set<Promise<unknown>>();
  function track<T>(task: Promise<T>) {
    tasks.add(task);
    const done = () => tasks.delete(task);
    void task.then(done, done);
    return task;
  }
  function arm() {
    clearTimeout(timer);
    if (stopped || ctx.abortSignal?.aborted) return;
    const due = engine.due();
    if (Number.isFinite(due))
      timer = setTimeout(wake, Math.min(2147483647, Math.max(0, Math.max(due, backoff) - Date.now())));
  }
  let engine: Engine;
  try {
    engine = new Engine(folder, store, arm);
  } catch (e) {
    store.close();
    throw e;
  }
  const executor =
    (recheck?: () => Promise<unknown>): Execute =>
    async ({ owner, grant, schedule: s, digest, brokenSince }, signal, requestId, manual) => {
      const session = s.session as SessionId;
      let result: Outcome = { result: "quiet", digest };
      let stage: JobError["code"] = "permission";
      const guard = async (guarded: Context) => {
        await recheck?.();
        guarded.abortSignal?.throwIfAborted();
        const deadline = s.until ? Date.parse(s.until) : Infinity;
        let end: "deadline" | "broken" | undefined;
        let current = "";
        if (Date.now() >= deadline) end = "deadline";
        else if (s.probe) {
          stage = "probe";
          try {
            current = await fingerprint(folder, s.probe, guarded.abortSignal!);
          } catch (e) {
            if (!s.until || !brokenSince || Date.now() - brokenSince < 3600000) {
              if (e instanceof Error && e.message === "Probe timeout") throw new JobError("timeout");
              throw e;
            }
            end = "broken";
          }
          if (Date.now() >= deadline) end = "deadline";
          if (!end && (!current || (!s.until && current === digest))) {
            result = { result: "quiet", digest: current };
            return;
          }
        }
        stage = "permission";
        guarded.abortSignal?.throwIfAborted();
        await runtime.host.root(async (root) => {
          if (grant !== undefined)
            await agentGrant(root, session, "schedule", grant, s.until ? ["wait"] : []);
          await recheck?.();
          stage = "unavailable";
          const control = await root.get(SessionControl, { session });
          if (
            !manual &&
            !end &&
            s.whenBusy &&
            s.whenBusy !== "queue" &&
            (await control.answer({}, root)).state === "working"
          ) {
            result = { result: s.whenBusy === "skip" ? "skipped" : "deferred", digest };
            return;
          }
          root.abortSignal?.throwIfAborted();
          if (Date.now() >= deadline) end = "deadline";
          const previous = s.history.find((h) => h.result === "sent");
          const label = (s.name || "Scheduler").replace(/[\x00-\x1f\x7f]/g, " ");
          const trigger = manual
            ? "manual"
            : s.until
              ? "condition"
              : s.probe
                ? "change"
                : s.at
                  ? "one-off"
                  : s.cron
                    ? "calendar"
                    : "interval";
          const note = end
            ? `Wait ${end === "deadline" ? "deadline reached" : "stopped after persistent probe failures"}. Readiness was not confirmed. Report this status only; do not perform the waiting task.`
            : s.text;
          stage = "delivery";
          await control.send(
            {
              author: { kind: "plugin", plugin: scheduler.name, name: "Scheduler" },
              text: `${label} · ${trigger} · attempt ${(s.runs ?? s.history.length) + 1} · previous delivery: ${previous ? new Date(previous.at).toISOString() : "none in recent history"}\n\n${note}`,
              requestId,
              whenBusy: "followUp",
            },
            root,
          );
          result = { result: end ?? "sent", digest: current };
        }, guarded);
      };
      const attempt = withAbortSignal(signal, ctx);
      try {
        if (grant !== undefined) await agentRun(runtime, session, owner, grant, attempt, guard, !!s.until);
        else await authorized(runtime, owner as CallerKey, session, attempt, guard);
      } catch (e) {
        throw e instanceof JobError ? e : new JobError(stage);
      }
      return result;
    };
  const execute = executor();
  function wake() {
    if (stopped || ctx.abortSignal?.aborted) return;
    track(
      engine
        .tick(Date.now(), execute, ctx.abortSignal!)
        .catch(() => {
          backoff = Date.now() + 10000;
          console.error("Scheduler could not persist a run");
        })
        .finally(arm),
    );
  }
  let sweep: ReturnType<typeof setTimeout> | undefined;
  function scan() {
    if (stopped || ctx.abortSignal?.aborted) return;
    track(
      reconcile({ engine, runtime }, ctx)
        .catch(() => {
          if (!ctx.abortSignal?.aborted) console.error("Scheduler destination check failed");
        })
        .finally(() => {
          if (!stopped) sweep = setTimeout(scan, 60000);
        }),
    );
  }
  // Defer host reads until the facet is live. Each delivery independently verifies its grants.
  sweep = setTimeout(scan, 1000);
  arm();
  return {
    engine,
    runtime,
    async manual(job: Job, signal: AbortSignal, recheck: () => Promise<unknown>) {
      if (stopped) throw Error("Scheduler restarting");
      await track(engine.runNow(job, executor(recheck), AbortSignal.any([signal, ctx.abortSignal!])));
    },
    async close() {
      stopped = true;
      clearTimeout(timer);
      clearTimeout(sweep);
      await Promise.allSettled([...tasks]);
      store.close();
    },
  };
}

export default defineFacet((host) => {
  let running: ReturnType<typeof start> | undefined;
  contribute(host, scheduler.id("clock"), (self) => {
    const runtime = self.registry(ServerRuntime);
    self.open(
      async (ctx) => {
        running = start(runtime.value, ctx);
        return running;
      },
      async (clock) => {
        running = undefined;
        await clock.close();
      },
    );
  });
  function clock() {
    if (!running) throw Error("Scheduler unavailable");
    return running;
  }
  async function manage(
    key: CallerKey,
    id: string,
    action: "pause" | "resume" | "run" | "remove",
    ctx: Ctx<PiRoamPrincipal>,
    session?: SessionId,
  ) {
    const current = clock();
    const job = current.engine.candidates(key).find((j) => j.schedule.id === id);
    if (!job) throw forbidden("Schedule unavailable");
    try {
      await inScope(job, key, ctx, session);
      if (action === "run" || action === "resume") await checkGrant(job, current.runtime, ctx);
    } catch {
      throw forbidden("Schedule unavailable");
    }
    await authorized(current.runtime, key, job.schedule.session as SessionId, ctx, async (guard) => {
      await inScope(job, key, ctx, session);
      if (current !== clock()) throw forbidden("Schedule unavailable");
      guard.abortSignal?.throwIfAborted();
      if (action === "run")
        await current.manual(job, guard.abortSignal!, () => inScope(job, key, ctx, session));
      else current.engine.change(job.owner, id, action === "remove" ? undefined : action === "resume");
    });
    return null;
  }
  host.serve(
    ProjectSchedules,
    (_params, principal) => {
      const key = callerKey(principal);
      return {
        list: async ({ session }, ctx) => {
          const current = clock();
          const scope = await scopeOf(session, key, ctx).catch(() => {
            throw forbidden("Schedule scope unavailable");
          });
          const rows = await entries(current.engine.candidates(key), key, current.runtime, ctx, scope);
          return { kind: scope.kind, name: scope.name, rows };
        },
        counts: ({ sessions }, ctx) => counts(clock().engine.candidates(key), key, sessions, ctx),
        act: ({ session, id, action }, ctx) => manage(key, id, action, ctx, session),
      };
    },
    { admit: admitOwner },
  );
  serveSelections(host, [RecentSessions]);
  host.serve(
    SessionPicker,
    (_, principal) => {
      const key = callerKey(principal);
      return { recent: (_, ctx) => recent(key, ctx) };
    },
    { admit: admitOwner },
  );
  serveArchive(host, clock);
  serveAgentJobs(host, clock);
  host.serve(
    Dashboard,
    (_params, principal) => {
      const key = callerKey(principal);
      return {
        list: async (_, ctx) => {
          const current = clock();
          return entries(current.engine.candidates(key), key, current.runtime, ctx);
        },
        act: ({ id, action }, ctx) => manage(key, id, action, ctx),
      };
    },
    { admit: admitOwner },
  );
  // Compatibility for existing personal clients. Never expose agent jobs on this contract.
  host.serve(
    Schedules,
    (_params, principal) => {
      const key = callerKey(principal);
      return {
        list: async (_, ctx) => {
          const current = clock();
          const personal = current.engine.candidates(key).filter((j) => j.grant === undefined);
          return (await entries(personal, key, current.runtime, ctx)).map((row) => row.schedule);
        },
        preview: async (draft, ctx) => {
          validate(draft);
          await sendable(draft.session as SessionId, key, ctx).catch(() => {
            throw forbidden("Session unavailable");
          });
          const times = [firstSlot(draft, Date.now())];
          while (times.length < 3) {
            const next = times[times.length - 1]!;
            const time = nextSlot({ ...draft, next, id: "preview", history: [], enabled: true }, next);
            if (time <= next) break;
            times.push(time);
          }
          return times;
        },
        add: async (draft, ctx) => {
          validate(draft);
          await sendable(draft.session as SessionId, key, ctx).catch(() => {
            throw forbidden("Session unavailable");
          });
          const current = clock();
          await authorized(
            current.runtime,
            key,
            draft.session as SessionId,
            withAbortSignal(AbortSignal.timeout(10000), ctx),
            async (guard) => {
              guard.abortSignal?.throwIfAborted();
              if (current !== clock()) throw Error("Scheduler restarted");
              current.engine.add(key, draft);
            },
          );
          return null;
        },
        enable: async ({ id, enabled }, ctx) => {
          const current = clock();
          const job = current.engine
            .candidates(key)
            .find((j) => j.grant === undefined && j.schedule.id === id);
          if (!job) throw forbidden("Schedule unavailable");
          await destination(job, key, ctx);
          if (current !== clock()) throw forbidden("Schedule unavailable");
          current.engine.change(key, id, enabled);
          return null;
        },
        remove: async ({ id }, ctx) => {
          const current = clock();
          const job = current.engine
            .candidates(key)
            .find((j) => j.grant === undefined && j.schedule.id === id);
          if (!job) throw forbidden("Schedule unavailable");
          await destination(job, key, ctx);
          if (current !== clock()) throw forbidden("Schedule unavailable");
          current.engine.change(key, id);
          return null;
        },
      };
    },
    { admit: admitOwner },
  );
});
