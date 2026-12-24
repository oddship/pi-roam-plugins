import { admin, arr, bool, method, obj, opt, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { Schedule, fields, Policy, timingFields } from "./contract.ts";
import { scheduler } from "./plugin.ts";

export const verbs = ["schedule", "update", "list", "pause", "remove", "run", "wait", "list_probes"] as const;
const base = toolSwitches(verbs, "Session scheduler");
export const Jobs = scheduler.thing("jobs", {
  ...base,
  version: 3,
  make: { atLeast: admin },
  placeAtLeast: admin,
  ticks: { ...base.ticks, edit: { ...base.ticks.edit, atLeast: admin } },
});
export const messages = scheduler.messages({
  en: {
    title: "Session scheduler",
    appTitle: "Scheduler",
    note: "Agents with Configure and device Work may schedule their own session. Turn off Schedule to block new jobs and deliveries.",
    hidden: "Disabled here: no agent schedules run here or below through this grant.",
    schedule: "Schedule and deliver",
    run: "Run agent schedules now",
    wait: "Create probe waits",
    listProbes: "List installed probe names",
    update: "Update agent schedules",
    list: "List agent schedules",
    pause: "Pause and resume",
    remove: "Remove agent schedules",
  },
});
const input = {
  ...timingFields,
  onArchive: opt(Policy),
  minutes: opt(fields.minutes),
  text: fields.text,
  probe: opt(fields.probe),
};
export const NewJob = obj(input);
const waitInput = {
  name: timingFields.name,
  whenBusy: timingFields.whenBusy,
  onArchive: opt(Policy),
  minutes: fields.minutes,
  text: fields.text,
  probe: str({ min: 1, max: 48 }),
  until: str({ min: 1, max: 48 }),
};
export const Wait = obj(waitInput);
export const ProbeList = obj({ probes: arr(fields.probe) });
export const JobId = obj({ id: str({ min: 1, max: 64 }) });
export const Update = obj({
  ...timingFields,
  id: str({ min: 1, max: 64 }),
  minutes: opt(fields.minutes),
  text: opt(fields.text),
  probe: opt(fields.probe),
  onArchive: opt(Policy),
});
export const Pause = obj({ id: str({ min: 1, max: 64 }), paused: opt(bool()) });
export const JobList = obj({ jobs: arr(Schedule) });
export const Removed = obj({ removed: bool() });
// Destination and ownership are never parameters. The authenticated worker supplies both.
export const AgentJobs = scheduler.remote("agent-jobs", {
  version: 3,
  params: {},
  hostAddress: () => Server(),
  admission: obj({ session: SessionId }),
  methods: {
    schedule: method(obj({ ...input, call: str({ min: 1, max: 200 }) }), Schedule),
    wait: method(obj({ ...waitInput, call: str({ min: 1, max: 200 }) }), Schedule),
    listProbes: method(obj({}), ProbeList),
    run: method(JobId, Schedule),
    update: method(Update, Schedule),
    list: method(obj({}), JobList),
    pause: method(Pause, Schedule),
    remove: method(JobId, Removed),
  },
});
