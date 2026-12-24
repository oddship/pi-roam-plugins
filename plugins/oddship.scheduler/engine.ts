import { firstSlot, nextSlot, resumeSlot, validateTiming } from "./timing.ts";
import type { JobStore } from "./storage.ts";
import { randomUUID } from "node:crypto";
import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { arr, checkValue, int, obj, opt, str, type Static } from "@earendil-works/pi-roam/v1";
import { Schedule, type Draft, type Patch } from "./contract.ts";

const State = obj({
  version: int(),
  jobs: arr(
    obj({
      owner: str(),
      grant: opt(str()),
      approval: opt(obj({ key: str(), project: str() })),
      schedule: Schedule,
      digest: str(),
      brokenSince: opt(int()),
      deferredFrom: opt(int()),
    }),
  ),
});
export type Job = Static<typeof State>["jobs"][number];
type Reason = NonNullable<Schedule["history"][number]["reason"]>;
export class JobError extends Error {
  readonly code: Reason;
  constructor(code: Reason) {
    super(code);
    this.code = code;
  }
}
export type Outcome = {
  result: "sent" | "quiet" | "skipped" | "deferred" | "deadline" | "broken";
  digest: string;
};
const LIMIT = 4;
const archived = (s: Schedule) =>
  ["archived", "confirm", "reassign", "uncertain"].includes(s.archiveStatus ?? "");
export type Execute = (job: Job, signal: AbortSignal, requestId: string, manual: boolean) => Promise<Outcome>;

export function validate(draft: Draft) {
  validateTiming(draft);
  if (
    !draft.text.trim() ||
    !/^[a-zA-Z0-9_-]+$/.test(draft.session) ||
    (draft.probe && !/^[a-z][a-z0-9_-]{0,47}$/.test(draft.probe))
  )
    throw Error("Invalid schedule");
}

export class Engine {
  private jobs: readonly Job[] = [];
  private file: string;
  private active = new Map<string, AbortController>();
  private store?: JobStore;
  private changed?: () => void;
  constructor(folder: string, store?: JobStore, changed?: () => void) {
    this.store = store;
    this.changed = changed;
    mkdirSync(folder, { recursive: true, mode: 0o700 });
    this.file = join(folder, "jobs.json");
    let state: Static<typeof State>;
    if (store) {
      const data = store.read();
      if (data === undefined) return;
      state = data as Static<typeof State>;
    } else {
      let raw: string;
      try {
        raw = readFileSync(this.file, "utf8");
      } catch (e) {
        if ((e as NodeJS.ErrnoException).code === "ENOENT") return;
        throw e;
      }
      state = JSON.parse(raw) as Static<typeof State>;
    }
    if (checkValue(State, state) !== undefined || ![1, 2, 3].includes(state.version))
      throw Error("Invalid scheduler state");
    this.jobs = state.jobs.map((job) => {
      validate(job.schedule);
      const history = job.schedule.history.map((run) =>
        run.result === "started" ? { ...run, result: "interrupted" as const } : run,
      );
      return { ...job, schedule: { ...job.schedule, onArchive: job.schedule.onArchive ?? "pause", history } };
    });
    store?.save(this.jobs);
  }
  private save(jobs: readonly Job[]) {
    if (this.store) this.store.save(jobs);
    else {
      const tmp = `${this.file}.tmp`;
      writeFileSync(tmp, JSON.stringify({ version: 3, jobs }), { mode: 0o600, flush: true });
      renameSync(tmp, this.file);
    }
    this.jobs = jobs;
    this.changed?.();
  }
  // Candidates are internal only. The app authorizes every destination before projecting a row.
  candidates(owner: string) {
    return this.jobs.filter((j) => j.owner === owner || j.grant !== undefined);
  }
  list(owner: string) {
    return this.jobs.filter((j) => j.owner === owner).map((j) => j.schedule);
  }
  quotaUsed(owner: string) {
    return this.list(owner).filter((s) => !archived(s) && !s.completed).length;
  }
  allDestinations() {
    return [...new Set(this.jobs.map((j) => j.schedule.session))];
  }
  retireMissing(ids: ReadonlySet<string>) {
    const keep = this.jobs.filter((j) => !ids.has(j.schedule.session));
    if (keep.length === this.jobs.length) return;
    const removed = this.jobs.filter((j) => ids.has(j.schedule.session));
    this.save(keep);
    for (const j of removed) this.active.get(j.schedule.id)?.abort();
  }
  requireGrant(owner: string, id: string, grant: string) {
    if (!this.jobs.some((j) => j.owner === owner && j.schedule.id === id && j.grant === grant))
      throw Error("Grant changed; recreate this schedule");
  }
  add(owner: string, draft: Draft, now = Date.now(), agent?: { id: string; grant: string }): Schedule {
    validate(draft);
    const previous = agent && this.list(owner).find((row) => row.id === agent.id);
    if (previous) return previous;
    if (agent && this.jobs.some((j) => j.schedule.id === agent.id)) throw Error("Schedule unavailable");
    if (this.quotaUsed(owner) >= 32) throw Error("Schedule limit reached");
    const schedule: Schedule = {
      ...draft,
      onArchive: draft.onArchive ?? "pause",
      ...(draft.onArchive === "continue" ? { archiveStatus: "approval-required" as const } : {}),
      id: agent?.id ?? randomUUID(),
      next: firstSlot(draft, now),
      enabled: true,
      history: [],
    };
    this.save([...this.jobs, { owner, schedule, digest: "", ...(agent ? { grant: agent.grant } : {}) }]);
    return schedule;
  }
  replace(job: Job, updated: Job) {
    if (!this.jobs.includes(job) || this.active.has(job.schedule.id))
      throw Error("Schedule changed; refresh and retry");
    this.save(this.jobs.map((j) => (j === job ? updated : j)));
    return updated;
  }
  update(job: Job, patch: Patch) {
    if (job.schedule.archiveStatus === "uncertain")
      throw Error("Review the previous creation and replace this schedule manually");
    if (!Object.values(patch).some((v) => v !== undefined)) throw Error("No changes");
    const { approval, brokenSince, deferredFrom, ...rest } = job;
    const { archiveStatus, ...old } = job.schedule;
    const retime = [patch.cron, patch.at, patch.until, patch.minutes].some((v) => v !== undefined);
    const schedule: Schedule = { ...old, ...patch };
    if (retime) {
      delete schedule.at;
      delete schedule.cron;
      delete schedule.zone;
      delete schedule.until;
      if (patch.at) schedule.at = patch.at;
      if (patch.cron) {
        schedule.cron = patch.cron;
        schedule.zone = patch.zone;
      }
      if (patch.until) schedule.until = patch.until;
      schedule.minutes = patch.at || patch.cron ? 1 : (patch.minutes ?? old.minutes);
      if (!old.enabled && (archived(job.schedule) || old.completed) && this.quotaUsed(job.owner) >= 32)
        throw Error("Schedule limit reached");
      delete schedule.completed;
      schedule.next = firstSlot(schedule, Date.now());
    }
    if (schedule.onArchive === "continue") schedule.archiveStatus = "approval-required";
    validate(schedule);
    return this.replace(job, {
      ...rest,
      ...(!retime ? { deferredFrom } : {}),
      digest: schedule.probe === old.probe && schedule.until === old.until ? job.digest : "",
      schedule,
    }).schedule;
  }
  destinations() {
    return [...new Set(this.jobs.filter((j) => j.schedule.enabled).map((j) => j.schedule.session))];
  }
  archive(ids: ReadonlySet<string>) {
    let changed = false;
    const jobs = this.jobs.map((job): Job => {
      const s = job.schedule;
      if (archived(s) || !ids.has(s.session)) return job;
      this.active.get(s.id)?.abort();
      changed = true;
      return {
        ...job,
        schedule: {
          ...s,
          enabled: false,
          archiveStatus:
            !s.enabled || s.onArchive === "pause"
              ? "archived"
              : s.onArchive === "continue" && job.approval
                ? "confirm"
                : "reassign",
        },
      };
    });
    if (changed) this.save(jobs);
  }
  change(owner: string, id: string, enabled?: boolean) {
    const job = this.jobs.find((j) => j.owner === owner && j.schedule.id === id);
    if (!job) throw Error("Unknown schedule");
    if (job.schedule.archiveStatus === "uncertain" && enabled)
      throw Error("Check the previous creation before resuming");
    if (enabled && archived(job.schedule) && this.quotaUsed(owner) >= 32)
      throw Error("Schedule limit reached");
    if (enabled && job.schedule.completed) throw Error("Completed schedule");
    if (enabled === undefined) this.save(this.jobs.filter((j) => j !== job));
    else
      this.save(
        this.jobs.map((j) =>
          j !== job
            ? j
            : {
                ...j,
                deferredFrom: undefined,
                schedule: {
                  ...j.schedule,
                  enabled,
                  ...(enabled
                    ? {
                        archiveStatus:
                          j.schedule.onArchive === "continue"
                            ? j.approval
                              ? ("approved" as const)
                              : ("approval-required" as const)
                            : undefined,
                      }
                    : {}),
                  next: enabled ? resumeSlot(j.schedule, Date.now()) : j.schedule.next,
                },
              },
        ),
      );
    if (!enabled) this.active.get(id)?.abort();
  }
  // The live clock uses this deadline; active IDs never block unrelated work.
  due() {
    if (this.active.size >= LIMIT) return Infinity;
    return this.jobs.reduce(
      (when, { schedule: s }) => (s.enabled && !this.active.has(s.id) ? Math.min(when, s.next) : when),
      Infinity,
    );
  }
  async tick(now: number, execute: Execute, signal: AbortSignal) {
    const due = this.jobs
      .filter(({ schedule: s }) => s.enabled && s.next <= now && !this.active.has(s.id))
      .sort((a, b) => a.schedule.next - b.schedule.next);
    const work: Promise<unknown>[] = [];
    for (const job of due) {
      if (signal.aborted || this.active.size >= LIMIT) break;
      work.push(this.attempt(job, now, execute, signal, false));
    }
    const settled = await Promise.allSettled(work);
    if (settled.some((s) => s.status === "rejected")) throw Error("Scheduler claim failed");
  }
  async runNow(job: Job, execute: Execute, signal: AbortSignal) {
    signal.throwIfAborted();
    if (
      archived(job.schedule) ||
      job.schedule.completed ||
      !this.jobs.includes(job) ||
      this.active.has(job.schedule.id) ||
      this.active.size >= LIMIT
    )
      throw Error("Scheduler busy or job changed. Refresh and retry.");
    return this.attempt(job, Date.now(), execute, signal, true);
  }
  private async attempt(job: Job, now: number, execute: Execute, signal: AbortSignal, manual: boolean) {
    const s = job.schedule;
    const controller = new AbortController();
    const timeout = AbortSignal.timeout(90000);
    const runSignal = AbortSignal.any([signal, controller.signal, timeout]);
    const next = manual ? s.next : nextSlot({ ...s, next: job.deferredFrom ?? s.next }, now);
    const terminal = !manual && (!!s.at || (!!s.until && now >= Date.parse(s.until)));
    const history = [{ at: now, result: "started" as const }, ...s.history.slice(0, 19)];
    const claimed: Schedule = {
      ...s,
      next: terminal ? 0 : next,
      history,
      runs: (s.runs ?? s.history.length) + 1,
      ...(terminal ? { enabled: false, completed: true } : {}),
    };
    this.active.set(s.id, controller);
    try {
      this.save(this.jobs.map((j) => (j === job ? { ...j, schedule: claimed } : j)));
      let outcome: Outcome | undefined;
      let reason: Reason | undefined;
      try {
        outcome = await execute(job, runSignal, `${s.id}:${manual ? randomUUID() : s.next}`, manual);
      } catch (e) {
        reason = timeout.aborted ? "timeout" : e instanceof JobError ? e.code : undefined;
      }
      const result = outcome?.result ?? (runSignal.aborted ? "interrupted" : "failed");
      if (result === "skipped" || result === "deferred") reason = "busy";
      this.save(
        this.jobs.map((j): Job => {
          if (j.schedule.id !== s.id) return j;
          const schedule: Schedule = {
            ...j.schedule,
            history: [{ at: now, result, ...(reason ? { reason } : {}) }, ...history.slice(1)],
          };
          let deferredFrom = manual ? j.deferredFrom : undefined;
          if (result === "deferred" && !manual && j.schedule === claimed) {
            deferredFrom = job.deferredFrom ?? s.next;
            schedule.enabled = true;
            delete schedule.completed;
            schedule.next = Math.min(now + 60000, s.until ? Date.parse(s.until) : Infinity);
          }
          if (s.until && (result === "deadline" || result === "broken" || result === "sent")) {
            schedule.enabled = false;
            schedule.completed = true;
            schedule.next = 0;
          }
          const brokenSince = reason === "probe" || reason === "timeout" ? (j.brokenSince ?? now) : undefined;
          return { ...j, digest: outcome?.digest ?? j.digest, schedule, deferredFrom, brokenSince };
        }),
      );
      return result;
    } finally {
      this.active.delete(s.id);
      this.changed?.();
    }
  }
}
