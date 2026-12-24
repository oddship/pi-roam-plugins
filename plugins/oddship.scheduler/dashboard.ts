import {
  callerKeyOf,
  SelectionList,
  PI_WORKSPACE,
  type Ctx,
  type PiRoamPrincipal,
  forbidden,
  type CallerKey,
  type SessionId,
  type WorkspaceId,
  until,
  Workspace,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { SessionAccess, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { agentGrant } from "./agent-server.ts";
import type { Job } from "./engine.ts";
import { scheduler } from "./plugin.ts";
import type { Counts, Entry, Target } from "./contract.ts";

type Call = Ctx<PiRoamPrincipal>;
const unavailable = () => forbidden("Schedule unavailable");

// Caller-scoped Workspace holds only. A server-root workspace would reveal private ancestors.
export async function destination(job: Job, key: CallerKey, ctx: Call) {
  const session = job.schedule.session as SessionId;
  const agent = job.grant !== undefined;
  if (job.owner !== (agent ? callerKeyOf({ kind: "agent", session }) : key)) throw unavailable();
  const place = await ctx.get(Workspace, { workspace: session });
  const access = await ctx.get(SessionAccess, { session, callerKey: key });
  const info = await until(place.info, () => true, ctx);
  const rights = await until(access.answer, (a) => a !== undefined, ctx);
  if (
    !info.present ||
    info.kind !== SessionWorkspace.name ||
    !rights?.ticks.includes("send") ||
    (agent && (!rights.ticks.includes("configure") || !place.granted.has("share")))
  )
    throw unavailable();
  return info;
}

async function projectOf(parent: WorkspaceId | null, ctx: Call) {
  for (let depth = 0; parent && depth < 64; depth++) {
    const ancestor = await ctx.get(Workspace, { workspace: parent });
    const info = await until(ancestor.info, () => true, ctx);
    if (!info.present) return undefined;
    if (info.kind === Project.name) return info;
    parent = info.parent;
  }
  return undefined;
}

export async function checkGrant(job: Job, runtime: ServerRuntime, ctx: Call) {
  const grant = job.grant;
  if (grant !== undefined)
    await runtime.host.root(
      async (root) => {
        await agentGrant(
          root,
          job.schedule.session as SessionId,
          "schedule",
          grant,
          job.schedule.until ? ["wait"] : [],
        );
      },
      withAbortSignal(AbortSignal.timeout(8000), ctx),
    );
}

// Resolve from the session, not a folder, project name or client-provided project ID.
// A hidden ancestor never widens the fallback to neighboring sessions.
export async function sendable(session: SessionId, key: CallerKey, ctx: Call) {
  const place = await ctx.get(Workspace, { workspace: session });
  const info = await until(place.info, () => true, ctx);
  if (!info.present || info.kind !== SessionWorkspace.name) throw unavailable();
  const access = await ctx.get(SessionAccess, { session, callerKey: key });
  const rights = await until(access.answer, (a) => a !== undefined, ctx);
  if (!rights?.ticks.includes("send")) throw unavailable();
  return info;
}
export async function scopeOf(session: SessionId, key: CallerKey, ctx: Call) {
  const info = await sendable(session, key, ctx);
  const project = await projectOf(info.parent, ctx).catch(() => undefined);
  return project
    ? { kind: "project" as const, id: project.workspace, name: project.name }
    : { kind: "session" as const, id: session, name: info.name };
}
type Scope = Awaited<ReturnType<typeof scopeOf>>;
function includes(scope: Scope, job: Job, project?: WorkspaceId) {
  return scope.kind === "project" ? scope.id === project : scope.id === job.schedule.session;
}
export async function inScope(job: Job, key: CallerKey, ctx: Call, session?: SessionId) {
  const info = await destination(job, key, ctx);
  if (session === undefined) return;
  const scope = await scopeOf(session, key, ctx);
  const project = await projectOf(info.parent, ctx).catch(() => undefined);
  if (!includes(scope, job, project?.workspace)) throw unavailable();
}

// Per-call memoization only. Never share caller-authorized names or roles across requests.
async function* visible(jobs: readonly Job[], key: CallerKey, ctx: Call) {
  const places = new Map<string, Awaited<ReturnType<typeof destination>>>();
  const projects = new Map<WorkspaceId, Awaited<ReturnType<typeof projectOf>>>();
  for (const job of jobs) {
    ctx.abortSignal?.throwIfAborted();
    try {
      const cacheKey = JSON.stringify([job.schedule.session, job.owner, job.grant !== undefined]);
      const info = places.get(cacheKey) ?? (await destination(job, key, ctx));
      places.set(cacheKey, info);
      if (info.parent && !projects.has(info.parent))
        projects.set(info.parent, await projectOf(info.parent, ctx).catch(() => undefined));
      yield { job, info, project: info.parent ? projects.get(info.parent) : undefined };
    } catch {
      /* No result, including no count, for an inaccessible destination. */
    }
  }
}
export async function entries(
  jobs: readonly Job[],
  key: CallerKey,
  runtime: ServerRuntime,
  ctx: Call,
  scope?: Scope,
) {
  const rows: Entry[] = [];
  for await (const { job, info, project } of visible(jobs, key, ctx)) {
    if (scope && !includes(scope, job, project?.workspace)) continue;
    const canRun = await checkGrant(job, runtime, ctx).then(
      () => true,
      () => false,
    );
    rows.push({
      schedule: job.schedule,
      creator: job.grant === undefined ? "personal" : "agent",
      sessionName: info.name,
      projectName: project?.name ?? "",
      ...(project ? { projectId: project.workspace } : {}),
      canRun,
    });
  }
  return rows;
}

// One pass for the rail and all open tabs. No probe, execution check, job ID, task or history in this reply.
export async function counts(
  jobs: readonly Job[],
  key: CallerKey,
  sessions: readonly SessionId[],
  ctx: Call,
): Promise<Counts> {
  const projects = new Map<WorkspaceId, number>();
  const individual = new Map<string, number>();
  for await (const { job, project } of visible(jobs, key, ctx)) {
    if (project) projects.set(project.workspace, (projects.get(project.workspace) ?? 0) + 1);
    const id = job.schedule.session;
    individual.set(id, (individual.get(id) ?? 0) + 1);
  }
  const tabs: Counts["sessions"][number][] = [];
  for (const session of new Set(sessions)) {
    ctx.abortSignal?.throwIfAborted();
    const scope = await scopeOf(session, key, ctx).catch(() => undefined);
    if (scope)
      tabs.push({
        session,
        count: (scope.kind === "project" ? projects.get(scope.id) : individual.get(session)) ?? 0,
      });
  }
  return { projects: Array.from(projects, ([project, count]) => ({ project, count })), sessions: tabs };
}

export const RecentSessions = scheduler.selection("recent-sessions", {
  kinds: [SessionWorkspace],
  depth: "everything",
  sort: [{ by: "touchedAt", dir: "desc" }],
});
// The first window only, under the viewer (never runtime.host.root). Recheck Send
// before returning any name and again on create, including manual entry.
export async function recent(key: CallerKey, ctx: Call) {
  const list = await ctx.get(SelectionList, {
    screen: scheduler.id("picker"),
    selection: RecentSessions.name,
    workspace: PI_WORKSPACE,
  });
  try {
    const { rows } = await until(list.list, () => true, ctx);
    const targets: Target[] = [];
    for (const row of rows.slice(0, 100)) {
      ctx.abortSignal?.throwIfAborted();
      const session = row.row as SessionId;
      const info = await sendable(session, key, ctx).catch(() => undefined);
      if (!info) continue;
      const project = await projectOf(info.parent, ctx).catch(() => undefined);
      targets.push({ session, name: info.name, project: project?.name ?? "" });
    }
    return targets;
  } finally {
    list.release();
  }
}
