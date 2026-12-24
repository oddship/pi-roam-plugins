import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, withAbortSignal } from "@earendil-works/pi-roam/v1";
import { owner, testServer, testHarness, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { ThingsList, until, idOf, withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { agentGrant } from "../agent-server.ts";
import { AgentJobs, Jobs } from "../agent.ts";

const folder = fileURLToPath(new URL("../", import.meta.url));
test("main agent manages only this session's schedules through code mode", async () => {
  const server = await testServer({ plugins: [folder, TEST_MODEL_PROVIDER] }, ctx);
  try {
    const h = await testHarness(server, { plugins: [folder] }, ctx);
    try {
      const me = await owner(server, ctx);
      const client = await server.client(me, ctx);
      await assert.rejects(client.root(async (c) => (await c.get(AgentJobs, {})).list({}, c), ctx));
      h.respond([
        fauxAssistantMessage(
          [
            fauxToolCall("codemode", {
              code: `
        const job=await tools.oddship__scheduler__jobs__schedule({minutes:60,text:"Test reminder",probe:"example",onArchive:"notify"});
        const updated=await tools.oddship__scheduler__jobs__update({id:job.id,onArchive:"continue",minutes:30});
        if(job.onArchive!=="notify"||updated.id!==job.id||updated.archiveStatus!=="approval-required"||updated.minutes!==30)throw Error("unexpected update");
        const {jobs}=await tools.oddship__scheduler__jobs__list({});
        const paused=await tools.oddship__scheduler__jobs__pause({id:job.id});
        const resumed=await tools.oddship__scheduler__jobs__pause({id:job.id,paused:false});
        await tools.oddship__scheduler__jobs__remove({id:job.id});
        const after=await tools.oddship__scheduler__jobs__list({});
        return {session:job.session,count:jobs.length,paused:paused.enabled,resumed:resumed.enabled,after:after.jobs.length};
      `,
            }),
          ],
          { stopReason: "toolUse" },
        ),
        fauxAssistantMessage([fauxText("Done")]),
      ]);
      assert.equal(
        (await h.ask("Test the schedule tools", withAbortSignal(AbortSignal.timeout(20000), ctx))).status,
        "done",
      );
      const r = h.results()[0];
      assert.ok(!r.isError, r.text);
      assert.deepEqual(JSON.parse(r.text.slice(r.text.indexOf("{"))), {
        session: h.session,
        count: 1,
        paused: false,
        resumed: true,
        after: 0,
      });
      const job = await h.host.root(async (c) => {
        const api = await c.get(AgentJobs, {});
        const input = { minutes: 60, text: "Example", call: "once" };
        const created = await api.schedule(input, c);
        assert.equal((await api.schedule(input, c)).id, created.id);
        assert.equal((await api.list({}, c)).jobs.length, 1);
        return created;
      }, ctx);
      const other = await testHarness(server, { plugins: [folder] }, ctx);
      try {
        await other.host.root(async (c) => {
          const api = await c.get(AgentJobs, {});
          assert.deepEqual((await api.list({}, c)).jobs, []);
          await assert.rejects(api.update({ id: job.id, onArchive: "continue" }, c));
          await assert.rejects(api.remove({ id: job.id }, c));
        }, ctx);
      } finally {
        await other.close(ctx);
      }
      const original = await server.host.root(
        async (c) => (await agentGrant(c, h.session, "schedule")).thing,
        ctx,
      );
      const workspace = await server.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
      await client.root(async (c) => {
        const list = await c.get(ThingsList, { workspace, kind: Jobs.name, from: "" });
        const thing = idOf(Jobs, (await until(list.list, () => true, c)).rows[0])!;
        const edit = withTicks(await c.get(Jobs.contract, { workspace, thing }), "edit")!;
        await edit.switchTool({ tool: "schedule", on: false }, c);
      }, ctx);
      await assert.rejects(
        server.host.root((c) => agentGrant(c, h.session, "schedule", original), ctx),
        /disabled/,
      );
      await h.host.root(async (c) => {
        const api = await c.get(AgentJobs, {});
        await assert.rejects(api.schedule({ minutes: 60, text: "Denied", call: "denied" }, c));
        await assert.rejects(api.update({ id: job.id, text: "Denied" }, c));
        await api.pause({ id: job.id }, c);
        await assert.rejects(api.pause({ id: job.id, paused: false }, c));
        await api.remove({ id: job.id }, c);
      }, ctx);
      assert.deepEqual(h.errors, []);
    } finally {
      await h.close(ctx);
    }
  } finally {
    await server.close(ctx);
  }
});

import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";

test(
  "an agent job wakes its own test worker on a change, but not on a clear probe",
  { skip: process.platform === "win32" },
  async () => {
    const server = await testServer({ plugins: [folder, TEST_MODEL_PROVIDER] }, ctx);
    try {
      const h = await testHarness(server, { plugins: [folder] }, ctx);
      try {
        const dir = join(server.dataDir, "oddship.scheduler", "probes");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "changed"), "#!/bin/sh\necho changed\n", { mode: 0o700 });
        writeFileSync(join(dir, "clear"), "#!/bin/sh\nexit 3\n", { mode: 0o700 });
        h.respond([fauxAssistantMessage([fauxText("Received")])]);
        await h.host.root(async (c) => {
          const api = await c.get(AgentJobs, {});
          for (const probe of ["changed", "clear"])
            await api.schedule({ minutes: 1, probe, call: probe, text: "Example change" }, c);
        }, ctx);
        for (let i = 0; i < 190; i++) {
          const results = await h.host.root(
            async (c) =>
              (await (await c.get(AgentJobs, {})).list({}, c)).jobs.map((j) => j.history[0]?.result),
            ctx,
          );
          if (results.every((r) => r && r !== "started")) {
            assert.deepEqual(results, ["sent", "quiet"]);
            return;
          }
          await wait(500);
        }
        assert.fail("Delivery timed out");
      } finally {
        await h.close(ctx);
      }
    } finally {
      await server.close(ctx);
    }
  },
);
