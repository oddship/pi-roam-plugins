import { agentTool, defineFacet, obj } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
  answered,
  defineTool,
  switchedTools,
  switchesTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import {
  AgentJobs,
  Jobs,
  JobId,
  JobList,
  NewJob,
  Wait,
  ProbeList,
  Update,
  Pause,
  Removed,
  verbs,
} from "./agent.ts";
import { Schedule } from "./contract.ts";

const timing =
  "Choose minutes (1–525600), at (one future ISO timestamp with Z or offset), or cron (five fields) with IANA zone. Omit minutes for at/cron. Optional name and whenBusy: queue, skip or coalesce. A trusted installed probe normally delivers on changed nonempty output only; add until (future ISO with Z or offset) with minutes and probe for a readiness wait instead.";
const archive =
  "onArchive: pause (default), notify (request reassignment), or continue (requires owner approval before archive and confirmation of a fresh private session afterward).";

export default defineFacet((_host, self) => {
  switchedTools(self, Jobs, [
    defineTool({
      name: agentTool(Jobs.name, "schedule"),
      scope: "main",
      description: `Schedule text in this session only. Requires device Work and session Configure. ${timing} ${archive}`,
      parameters: NewJob,
      structuredOutputSchema: Schedule,
      execute: async (input, api, context) =>
        answered(
          await chord(
            async (ctx) =>
              (await ctx.get(AgentJobs, {})).schedule({ ...input, call: String(api.taskId) }, ctx),
            context,
          ),
        ),
    }),
    defineTool({
      name: agentTool(Jobs.name, "wait"),
      scope: "main",
      description: `Schedule a wait in this session. Check a trusted installed probe every specified interval until a future ISO deadline (until, with Z or offset). Exit 0 means ready, 3 means keep waiting. Deadline or failure is not readiness. Requires Schedule, Configure and device Work. ${archive}`,
      parameters: Wait,
      structuredOutputSchema: Schedule,
      execute: async (input, api, context) =>
        answered(
          await chord(
            async (ctx) => (await ctx.get(AgentJobs, {})).wait({ ...input, call: String(api.taskId) }, ctx),
            context,
          ),
        ),
    }),
    defineTool({
      name: agentTool(Jobs.name, "list-probes"),
      scope: "main",
      replay: "safe",
      description:
        "List trusted installed executable probe names only. Requires device Work and session Configure. Does not run probes.",
      parameters: obj({}),
      structuredOutputSchema: ProbeList,
      execute: async (_, __, context) =>
        answered(await chord(async (ctx) => (await ctx.get(AgentJobs, {})).listProbes({}, ctx), context)),
    }),
    defineTool({
      name: agentTool(Jobs.name, "run"),
      scope: "main",
      description:
        "Attempt this session’s agent schedule now by id, without advancing its cadence or bypassing probe conditions. Requires Schedule, Configure and device Work. Check returned history for outcome; sent means accepted, not completed.",
      parameters: JobId,
      structuredOutputSchema: Schedule,
      execute: async (input, _, context) =>
        answered(await chord(async (ctx) => (await ctx.get(AgentJobs, {})).run(input, ctx), context)),
    }),
    defineTool({
      name: agentTool(Jobs.name, "update"),
      scope: "main",
      description: `Edit this session’s agent schedule by id, keeping history. Omit timing to retain it. Can change text or probe (empty clears). Clears continuation approval; does not resume. ${timing} ${archive}`,
      parameters: Update,
      structuredOutputSchema: Schedule,
      execute: async (input, _, context) =>
        answered(await chord(async (ctx) => (await ctx.get(AgentJobs, {})).update(input, ctx), context)),
    }),
    defineTool({
      name: agentTool(Jobs.name, "list"),
      scope: "main",
      replay: "safe",
      description:
        "List this session's agent-created schedules with IDs, enabled, onArchive, archiveStatus if pending or approved, next times and recent history (milliseconds since epoch).",
      parameters: obj({}),
      structuredOutputSchema: JobList,
      execute: async (_, __, context) =>
        answered(await chord(async (ctx) => (await ctx.get(AgentJobs, {})).list({}, ctx), context)),
    }),
    defineTool({
      name: agentTool(Jobs.name, "pause"),
      scope: "main",
      description: "Pause a schedule from list in this session. Set paused: false to resume.",
      parameters: Pause,
      structuredOutputSchema: Schedule,
      execute: async (input, _, context) =>
        answered(await chord(async (ctx) => (await ctx.get(AgentJobs, {})).pause(input, ctx), context)),
    }),
    defineTool({
      name: agentTool(Jobs.name, "remove"),
      scope: "main",
      description: "Delete a schedule and its history by id from this session's list.",
      parameters: JobId,
      structuredOutputSchema: Removed,
      execute: async (input, _, context) =>
        answered(await chord(async (ctx) => (await ctx.get(AgentJobs, {})).remove(input, ctx), context)),
    }),
  ]);
  switchesTools(self, Jobs, {
    description: "Scheduled messages and readiness waits for the calling session only.",
    instructions: "Schedule only when requested. Agent jobs are separate from personal schedules.",
    names: verbs,
    seed: "Session scheduler",
    scope: "main",
  });
});
