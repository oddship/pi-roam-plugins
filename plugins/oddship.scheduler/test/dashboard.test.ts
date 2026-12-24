import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  BACKGROUND_CONTEXT as ctx,
  Workspace,
  ThingsList,
  type SessionId,
  idOf,
  until,
  withTicks,
} from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Things, makeWorkspace } from "@earendil-works/pi-roam/v1/server";
import {
  owner,
  person,
  testHarness,
  testServer,
  TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { AgentJobs, Jobs } from "../agent.ts";
import { SessionPicker, Schedules, Dashboard, ProjectSchedules } from "../contract.ts";

const folder = fileURLToPath(new URL("../", import.meta.url));
test(
  "dashboard keeps creators separate, rechecks grants and runs only the original probe",
  { skip: process.platform === "win32" },
  async () => {
    const server = await testServer({ plugins: [folder, TEST_MODEL_PROVIDER] }, ctx);
    try {
      const h = await testHarness(server, { plugins: [folder] }, ctx);
      try {
        const me = await owner(server, ctx);
        const client = await server.client(me, ctx);
        const other = await person(server, { name: "Guest", in: [h.workspace] }, ctx);
        const guest = await server.client(other, ctx);
        const job = await h.host.root(
          async (c) =>
            (await c.get(AgentJobs, {})).schedule(
              { call: "demo", text: "Mock check", probe: "clear", minutes: 60 },
              c,
            ),
          ctx,
        );
        const dir = join(server.dataDir, "oddship.scheduler", "probes");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "clear"), "#!/bin/sh\nexit 3\n", { mode: 0o700 });
        await assert.rejects(guest.root(async (c) => (await c.get(SessionPicker, {})).recent({}, c), ctx));
        await assert.rejects(guest.root(async (c) => (await c.get(Dashboard, {})).list({}, c), ctx));
        await assert.rejects(
          guest.root(async (c) => (await c.get(Dashboard, {})).act({ id: job.id, action: "run" }, c), ctx),
        );
        await assert.rejects(h.host.root(async (c) => (await c.get(Dashboard, {})).list({}, c), ctx));
        await client.root(async (c) => {
          const personal = await c.get(Schedules, {});
          const app = await c.get(Dashboard, {});
          const { nested, parent } = await server.host.root(async (r) => {
            const things = await r.get(Things, {});
            const by = { kind: "person", person: me.person } as const;
            const folder = join(server.dataDir, "synthetic-project");
            mkdirSync(folder);
            const project = await makeWorkspace(
              things,
              Project,
              { workspace: await things.pi({}, r), name: "Sample project", input: { folder }, by },
              r,
            );
            return {
              parent: project.workspace,
              nested: (
                await makeWorkspace(
                  things,
                  SessionWorkspace,
                  { workspace: project.workspace, name: "Project session", input: {}, by },
                  r,
                )
              ).workspace,
            };
          }, ctx);
          await personal.add({ session: nested, text: "Personal task", minutes: 30, probe: "clear" }, c);
          assert.equal((await personal.list({}, c)).length, 1);
          await assert.rejects(personal.remove({ id: job.id }, c));
          const picker = await c.get(SessionPicker, {});
          assert.deepEqual(
            (await picker.recent({}, c)).find((t) => t.session === nested),
            { session: nested, project: "Sample project", name: "Project session" },
          );
          const scoped = await c.get(ProjectSchedules, {});
          const anchor = nested as SessionId;
          const rootSession = await scoped.list({ session: h.session }, c);
          assert.equal(rootSession.kind, "session");
          assert.deepEqual(
            rootSession.rows.map((e) => e.schedule.id),
            [job.id],
          );
          await assert.rejects(scoped.act({ session: anchor, id: job.id, action: "pause" }, c));
          const rows = await app.list({}, c);
          assert.deepEqual(
            rows.map((r) => r.creator),
            ["agent", "personal"],
          );
          assert.ok(rows[0].sessionName);
          assert.equal(rows[1].sessionName, "Project session");
          assert.equal(rows[1].projectName, "Sample project");
          assert.ok(rows[0].canRun);
          for (const { schedule } of rows) {
            const id = schedule.id;
            await app.act({ id, action: "pause" }, c);
            await app.act({ id, action: "run" }, c);
            const updated = (await app.list({}, c)).find((r) => r.schedule.id === id)!.schedule;
            assert.equal(updated.next, schedule.next);
            assert.equal(updated.enabled, false);
            assert.equal(updated.history[0].result, "quiet");
            await app.act({ id, action: "resume" }, c);
          }
          const workspace = await server.host.root(async (r) => (await r.get(Things, {})).pi({}, r), ctx);
          const list = await c.get(ThingsList, { workspace, kind: Jobs.name, from: "" });
          const thing = idOf(Jobs, (await until(list.list, () => true, c)).rows[0])!;
          await withTicks(await c.get(Jobs.contract, { workspace, thing }), "edit")!.switchTool(
            { tool: "schedule", on: false },
            c,
          );
          assert.equal((await app.list({}, c))[0].canRun, false);
          await assert.rejects(app.act({ id: job.id, action: "run" }, c));
          await app.act({ id: job.id, action: "pause" }, c);
          await assert.rejects(app.act({ id: job.id, action: "resume" }, c));
          await app.act({ id: job.id, action: "remove" }, c);
          assert.equal((await app.list({}, c)).length, 1);
          const move = withTicks(await c.get(Workspace, { workspace: parent }), "move")!;
          await move.archiveWorkspace({ workspace: nested, archived: true }, c);
          assert.ok(!(await picker.recent({}, c)).some((t) => t.session === nested));
          await assert.rejects(personal.add({ session: nested, text: "Blocked", minutes: 30, probe: "" }, c));
          assert.deepEqual(await scoped.counts({ sessions: [anchor] }, c), { projects: [], sessions: [] });
          await assert.rejects(scoped.list({ session: anchor }, c));
          assert.deepEqual(await app.list({}, c), []);
          assert.deepEqual(await personal.list({}, c), []);
          await assert.rejects(app.act({ id: rows[1].schedule.id, action: "run" }, c));
          await move.archiveWorkspace({ workspace: nested, archived: false }, c);
          assert.equal((await app.list({}, c))[0].schedule.history[0].result, "quiet");
        }, ctx);
      } finally {
        await h.close(ctx);
      }
    } finally {
      await server.close(ctx);
    }
  },
);
