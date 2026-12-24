import { isDeepStrictEqual } from "node:util";
import {
  ArchivedList,
  PI_WORKSPACE,
  Workspace,
  forbidden,
  until,
  withTicks,
  type CallerKey,
  type SessionId,
  type WorkspaceId,
  type Ctx,
  type PiRoamPrincipal,
  type FacetHost,
  type Context,
  withAbortSignal,
} from "@earendil-works/pi-roam/v1";
import { admitOwner, callerKey, Things, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ArchiveActions, type Notice } from "./contract.ts";
import { checkGrant, destination, inScope, scopeOf, sendable } from "./dashboard.ts";
import type { Engine } from "./engine.ts";
import { resumeSlot } from "./timing.ts";
import { scheduler } from "./plugin.ts";
type Call = Ctx<PiRoamPrincipal>;
type Clock = { engine: Engine; runtime: ServerRuntime };
const unavailable = () => forbidden("Archive action unavailable; refresh Scheduler");

// Target API §8: root Things.archivedOf is a complete, unpaged existence
// lookup. Both live and archived workspaces are returned. Only missing IDs
// (including descendants of removed ancestors) are omitted. Never substitute
// a viewer's archive list, access failure or a failed read for this answer.
export async function reconcile({ engine, runtime }: Clock, ctx: Context) {
  const ids = engine.allDestinations() as WorkspaceId[];
  if (!ids.length) return;
  await runtime.host.root(
    async (root) => {
      const things = await root.get(Things, {});
      const archived = new Set<string>();
      const missing = new Set<string>();
      async function lookup(batch: WorkspaceId[]) {
        root.abortSignal?.throwIfAborted();
        const rows = await things.archivedOf({ workspaces: batch }, root);
        const absent = new Set(batch);
        for (const row of rows) {
          if (!absent.delete(row.workspace)) throw Error("Unexpected archive lookup result");
          if (row.archived) archived.add(row.workspace);
        }
        return [...absent];
      }
      for (let i = 0; i < ids.length; i += 100) {
        const absent = await lookup(ids.slice(i, i + 100));
        // Recheck only omissions: the store reads the workspace lines and
        // ancestors separately. A move and removal may race the first read.
        if (absent.length) for (const id of await lookup(absent)) missing.add(id);
      }
      // No mutations until every batch and verification completed successfully.
      root.abortSignal?.throwIfAborted();
      engine.archive(archived);
      if (missing.size) engine.retireMissing(missing);
    },
    withAbortSignal(AbortSignal.timeout(8000), ctx),
  );
}

// Never read archived task data as root. Match the viewer's own archive rows;
// even a visible row alone does not authorize reading the schedule.
async function notices(engine: Engine, key: CallerKey, ctx: Call, session?: SessionId) {
  const jobs = engine
    .candidates(key)
    .filter(
      (j) =>
        !j.schedule.enabled &&
        (["confirm", "reassign", "uncertain"].includes(j.schedule.archiveStatus ?? "") ||
          (j.schedule.archiveStatus === "archived" && j.grant === undefined && j.owner === key)),
    );
  const scope = session === undefined ? undefined : await scopeOf(session, key, ctx);
  if (!jobs.length || scope?.kind === "session") return [];
  const bySession = new Map<string, typeof jobs>();
  for (const job of jobs) {
    const matches = bySession.get(job.schedule.session);
    if (matches) matches.push(job);
    else bySession.set(job.schedule.session, [job]);
  }
  const list = await ctx.get(ArchivedList, {
    workspace: scope?.id ?? PI_WORKSPACE,
    screen: scheduler.id("archived"),
  });
  const result: Notice[] = [];
  try {
    const follow = await list.list.watch(ctx);
    follow.start(async () => {});
    try {
      while (true) {
        const { rows, moreAfter } = follow.value;
        if (moreAfter) {
          ctx.abortSignal?.throwIfAborted();
          await list.more(ctx);
          continue;
        }
        for (const row of rows) {
          if (row.kind !== SessionWorkspace.name) continue;
          const matches = bySession.get(row.workspace);
          if (!matches) continue;
          const parent = await ctx.get(Workspace, { workspace: row.parent }).catch(() => undefined);
          if (!parent?.granted.has("share") || !parent.granted.has("move")) continue;
          const info = await until(parent.info, () => true, ctx);
          if (!info.present || (scope && row.parent !== scope.id)) continue;
          for (const job of matches) {
            const s = job.schedule;
            const approved =
              job.approval?.key === key && job.approval.project === row.parent && info.kind === Project.name;
            const personal = job.grant === undefined && job.owner === key;
            if (job.grant === undefined ? !personal : job.approval && !approved) continue;
            const continuation = approved && s.archiveStatus === "confirm";
            result.push({
              id: s.id,
              session: row.workspace as SessionId,
              name: row.name,
              parent: row.parent,
              project: info.name,
              at: row.archivedAt,
              status:
                s.archiveStatus === "uncertain"
                  ? "uncertain"
                  : continuation
                    ? "confirm"
                    : s.archiveStatus === "archived"
                      ? "archived"
                      : "reassign",
              ...(continuation ? { review: s } : {}),
              ...(personal ? { personalTask: s.text } : {}),
            });
          }
        }
        break;
      }
    } finally {
      await follow.stop();
    }
  } finally {
    list.release();
  }
  return result;
}
export function serveArchive(host: FacetHost<PiRoamPrincipal>, clock: () => Clock) {
  // Prevent a second browser from removing or restoring a claimed session
  // while the native make call is still in flight, including sibling notices.
  const creating = new Set<SessionId>();
  host.serve(
    ArchiveActions,
    (_, principal) => {
      const key = callerKey(principal);
      function find(engine: Engine, id: string) {
        const job = engine.candidates(key).find((j) => j.schedule.id === id);
        if (!job) throw unavailable();
        return job;
      }
      function live(current: Clock, ctx: Call) {
        ctx.abortSignal?.throwIfAborted();
        if (clock() !== current) throw unavailable();
      }
      return {
        policy: async ({ id, session, onArchive }, ctx) => {
          const current = clock();
          const job = find(current.engine, id);
          await inScope(job, key, ctx, session);
          await checkGrant(job, current.runtime, ctx);
          live(current, ctx);
          current.engine.update(job, { onArchive });
          return null;
        },
        approve: async ({ id, session, expected, project: projectId, projectName, sessionName }, ctx) => {
          const current = clock();
          const job = find(current.engine, id);
          if (
            !isDeepStrictEqual(expected, job.schedule) ||
            job.schedule.onArchive !== "continue" ||
            job.approval
          )
            throw unavailable();
          await inScope(job, key, ctx, session);
          await checkGrant(job, current.runtime, ctx);
          const info = await destination(job, key, ctx);
          if (!info.parent || info.parent !== projectId || info.name !== sessionName) throw unavailable();
          const project = await ctx.get(Workspace, { workspace: info.parent });
          const parent = await until(project.info, () => true, ctx);
          if (
            !parent.present ||
            parent.name !== projectName ||
            parent.kind !== Project.name ||
            !project.granted.has("share") ||
            !project.granted.has("move") ||
            !project.granted.has("make")
          )
            throw unavailable();
          live(current, ctx);
          current.engine.replace(job, {
            ...job,
            approval: { project: info.parent, key },
            schedule: { ...job.schedule, archiveStatus: "approved" },
          });
          return null;
        },
        notices: async ({ session }, ctx) => {
          const current = clock();
          await reconcile(current, ctx);
          return notices(current.engine, key, ctx, session);
        },
        resolve: async ({ session, expected, action }, ctx) => {
          const current = clock();
          const engine = current.engine;
          const job = find(engine, expected.id);
          const row = (await notices(engine, key, ctx, session)).find((n) => isDeepStrictEqual(n, expected));
          if (!row) throw unavailable();
          // ArchiveList is caller-scoped; separately recheck positive archive
          // state before destructive cleanup, never a denied live workspace.
          if (action === "remove") {
            const archived = await current.runtime.host.root(async (root) => {
              const rows = await (await root.get(Things, {})).archivedOf({ workspaces: [row.session] }, root);
              return rows.some((r) => r.workspace === row.session && r.archived);
            }, ctx);
            if (!archived) throw unavailable();
          }
          const project = await ctx.get(Workspace, { workspace: row.parent });
          live(current, ctx);
          if (find(engine, row.id) !== job || creating.has(row.session)) throw unavailable();
          if (action === "remove") {
            // No recovery, impersonation or authority over other owners' jobs.
            // Match the current snapshot (including archive date and task) above.
            if (
              job.owner !== key ||
              job.grant !== undefined ||
              job.schedule.enabled ||
              row.personalTask !== job.schedule.text ||
              !project.granted.has("share") ||
              !project.granted.has("move")
            )
              throw unavailable();
            engine.change(key, row.id);
            return null;
          }
          if (action === "restore") {
            if (row.status === "archived") throw unavailable();
            const move = withTicks(project, "move");
            if (!move) throw unavailable();
            await move.archiveWorkspace({ workspace: row.session, archived: false }, ctx);
            return null;
          }
          const make = withTicks(project, "make");
          if (
            !make ||
            !project.granted.has("share") ||
            !project.granted.has("move") ||
            row.status !== "confirm" ||
            !row.review ||
            job.approval?.key !== key ||
            job.approval.project !== row.parent ||
            engine.quotaUsed(key) >= 32
          )
            throw unavailable();
          // Reject expired deadlines before making anything, and check again
          // before activation so a long native call cannot revive a past slot.
          resumeSlot(job.schedule, Date.now());
          creating.add(row.session);
          try {
            // Workspace.makeWorkspace has no request key. Claim durably BEFORE it; an
            // ambiguous result requires human reconciliation, never an automatic retry.
            const claimed = engine.replace(job, {
              ...job,
              schedule: { ...job.schedule, archiveStatus: "uncertain" },
            });
            const { workspace } = await make.makeWorkspace(
              { kind: SessionWorkspace.name, name: "Scheduled follow-up", input: { shared: false } },
              ctx,
            );
            const target = await sendable(workspace as SessionId, key, ctx);
            const still = (await notices(engine, key, ctx, session)).some(
              (n) => n.id === row.id && n.at === row.at && n.parent === row.parent,
            );
            live(current, ctx);
            if (
              engine.quotaUsed(key) >= 32 ||
              !still ||
              target.parent !== row.parent ||
              !project.granted.has("share") ||
              !project.granted.has("make")
            )
              throw unavailable();
            // A new personal grant approved by the present caller; no old agent
            // credential, transcript, probe baseline or automatic delegation follows it.
            const { archiveStatus, ...schedule } = job.schedule;
            engine.replace(claimed, {
              owner: key,
              digest: "",
              schedule: {
                ...schedule,
                session: workspace,
                enabled: true,
                next: resumeSlot(schedule, Date.now()),
                onArchive: "pause",
              },
            });
            return null;
          } finally {
            creating.delete(row.session);
          }
        },
      };
    },
    { admit: admitOwner },
  );
}
