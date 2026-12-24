import {
  arr,
  bool,
  int,
  method,
  obj,
  oneOf,
  opt,
  Server,
  SessionId,
  WorkspaceId,
  str,
  type Static,
} from "@earendil-works/pi-roam/v1";
import { scheduler } from "./plugin.ts";

export const Policy = oneOf("pause", "notify", "continue");
export type Policy = Static<typeof Policy>;
export const timingFields = {
  name: opt(str({ max: 100 })),
  cron: opt(str({ max: 180 })),
  zone: opt(str({ max: 100 })),
  at: opt(str({ max: 48 })),
  until: opt(str({ max: 48 })),
  whenBusy: opt(oneOf("queue", "skip", "coalesce")),
};
export const Patch = obj({
  ...timingFields,
  onArchive: opt(Policy),
  minutes: opt(int({ min: 1, max: 525600 })),
  text: opt(str({ min: 1, max: 4000 })),
  probe: opt(str({ max: 48 })),
});
export type Patch = Static<typeof Patch>;
export const fields = {
  ...timingFields,
  onArchive: opt(Policy),
  session: str({ min: 1, max: 128 }),
  minutes: int({ min: 1, max: 525600 }),
  text: str({ min: 1, max: 4000 }),
  probe: str({ max: 48 }),
};
export const Draft = obj(fields);
export type Draft = Static<typeof Draft>;
const id = str({ min: 1, max: 64 });
export const Run = obj({
  at: int(),
  result: oneOf(
    "started",
    "sent",
    "quiet",
    "failed",
    "interrupted",
    "skipped",
    "deferred",
    "deadline",
    "broken",
  ),
  reason: opt(oneOf("timeout", "permission", "probe", "unavailable", "delivery", "storage", "busy")),
});
export const Schedule = obj({
  ...fields,
  archiveStatus: opt(oneOf("approval-required", "approved", "archived", "reassign", "confirm", "uncertain")),
  id,
  next: int(),
  enabled: bool(),
  history: arr(Run),
  completed: opt(bool()),
  runs: opt(int()),
});
export type Schedule = Static<typeof Schedule>;
export const Schedules = scheduler.remote("schedules", {
  version: 3,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    list: method(obj({}), arr(Schedule)),
    preview: method(Draft, arr(int())),
    add: method(Draft),
    enable: method(obj({ id, enabled: bool() })),
    remove: method(obj({ id })),
  },
});

export const SchedulesApp = scheduler.app("app");
export const Entry = obj({
  schedule: Schedule,
  creator: oneOf("personal", "agent"),
  sessionName: str(),
  projectName: str(),
  projectId: opt(WorkspaceId),
  canRun: bool(),
});
export type Entry = Static<typeof Entry>;
export const Dashboard = scheduler.remote("dashboard", {
  version: 3,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    list: method(obj({}), arr(Entry)),
    act: method(obj({ id, action: oneOf("pause", "resume", "run", "remove") })),
  },
});

export const ScopeList = obj({ kind: oneOf("project", "session"), name: str(), rows: arr(Entry) });
export type ScopeList = Static<typeof ScopeList>;
export const Counts = obj({
  projects: arr(obj({ project: WorkspaceId, count: int() })),
  sessions: arr(obj({ session: SessionId, count: int() })),
});
export type Counts = Static<typeof Counts>;
export const ProjectSchedules = scheduler.remote("project-schedules", {
  version: 3,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    list: method(obj({ session: SessionId }), ScopeList),
    counts: method(obj({ sessions: arr(SessionId, { max: 128 }) }), Counts),
    act: method(obj({ session: SessionId, id, action: oneOf("pause", "resume", "run", "remove") })),
  },
});

const Target = obj({ session: SessionId, name: str(), project: str() });
export type Target = Static<typeof Target>;
export const SessionPicker = scheduler.remote("session-picker", {
  version: 1,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  methods: { recent: method(obj({}), arr(Target)) },
});

const Notice = obj({
  id,
  session: SessionId,
  name: str(),
  project: str(),
  parent: WorkspaceId,
  at: int(),
  status: oneOf("reassign", "confirm", "uncertain", "archived"),
  personalTask: opt(str()),
  review: opt(Schedule),
});
export type Notice = Static<typeof Notice>;
export const ArchiveActions = scheduler.remote("archive-actions", {
  version: 2,
  params: {},
  hostAddress: () => Server(),
  admission: obj({}),
  methods: {
    policy: method(obj({ id, session: opt(SessionId), onArchive: Policy })),
    approve: method(
      obj({
        id,
        session: opt(SessionId),
        expected: Schedule,
        project: WorkspaceId,
        projectName: str(),
        sessionName: str(),
      }),
    ),
    notices: method(obj({ session: opt(SessionId) }), arr(Notice)),
    resolve: method(
      obj({ expected: Notice, session: opt(SessionId), action: oneOf("restore", "continue", "remove") }),
    ),
  },
});
