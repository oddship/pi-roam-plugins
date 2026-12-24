import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, idOf, ThingsList, until, withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testHarness, testServer, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { installedProbes, validateTiming } from "../agent-server.ts";
import { AgentJobs, Jobs } from "../agent.ts";

const at = new Date(Date.now() + 86400000).toISOString();
const cron = "30 9 * * *";
const zone = "Europe/Berlin";

test("reject mixed modes before substituting internal minutes", () => {
  for (const patch of [
    { at, minutes: 1 },
    { at, cron, zone },
    { cron },
    { zone },
    { cron, zone, minutes: 30 },
    { at, until: at },
    { until: at, probe: "" },
  ])
    assert.throws(() => validateTiming(patch, false));
  assert.throws(() => validateTiming({}, true));
  assert.throws(() => validateTiming({ until: at, minutes: 2 }, true));
  for (const patch of [{ at }, { cron, zone }, { until: at, minutes: 2, probe: "ready" }])
    validateTiming(patch, true);
});

test(
  "probe discovery returns executable basenames, not links, directories or invalid names",
  { skip: process.platform === "win32" },
  (t) => {
    const folder = mkdtempSync(join(tmpdir(), "scheduler-probes-"));
    t.after(() => rmSync(folder, { recursive: true, force: true }));
    assert.deepEqual(installedProbes(folder), []);
    const dir = join(folder, "probes");
    mkdirSync(join(dir, "folder"), { recursive: true });
    for (const name of ["ready", "a-1_b", "Bad", "a".repeat(49), ".hidden", "foo.sh"])
      writeFileSync(join(dir, name), "", { mode: 0o100 });
    writeFileSync(join(dir, "notes"), "", { mode: 0o600 });
    symlinkSync("ready", join(dir, "alias"));
    assert.deepEqual(installedProbes(folder), ["a-1_b", "ready"]);
  },
);

test("agent timing, manual delivery and independent tool switches", async () => {
  const folder = fileURLToPath(new URL("../", import.meta.url));
  const server = await testServer({ plugins: [folder, TEST_MODEL_PROVIDER] }, ctx);
  try {
    const h = await testHarness(server, { plugins: [folder] }, ctx);
    try {
      const input = { text: "Reminder", name: "Test", call: "one", at };
      const wait = { minutes: 120, text: "Ready", probe: "uninstalled", until: at, call: "wait" };
      h.respond([fauxAssistantMessage([fauxText("Received")])]);
      const id = await h.host.root(async (c) => {
        const api = await c.get(AgentJobs, {});
        assert.deepEqual((await api.listProbes({}, c)).probes, []);
        await assert.rejects(api.schedule({ ...input, minutes: 1 }, c));
        const once = await api.schedule(input, c);
        assert.equal(once.minutes, 1);
        assert.equal(once.at, at);
        await assert.rejects(api.update({ id: once.id, at, cron, zone }, c));
        const calendar = await api.schedule({ text: "Calendar", call: "calendar", cron, zone }, c);
        assert.equal(calendar.minutes, 1);
        const pending = await api.wait(wait, c);
        assert.equal(pending.until, at);
        await api.remove({ id: pending.id }, c);
        const recurring = await api.schedule({ minutes: 60, text: "Manual", call: "manual" }, c);
        const ran = await api.run({ id: recurring.id }, c);
        assert.equal(ran.next, recurring.next);
        assert.equal(ran.history[0]?.result, "sent");
        return recurring.id;
      }, ctx);
      const me = await owner(server, ctx);
      const workspace = await server.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
      await (
        await server.client(me, ctx)
      ).root(async (c) => {
        const places = await c.get(ThingsList, { workspace, kind: Jobs.name, from: "" });
        const thing = idOf(Jobs, (await until(places.list, () => true, c)).rows[0])!;
        const edit = withTicks(await c.get(Jobs.contract, { workspace, thing }), "edit")!;
        for (const tool of ["run", "wait", "list_probes"] as const)
          await edit.switchTool({ tool, on: false }, c);
      }, ctx);
      await h.host.root(async (c) => {
        const api = await c.get(AgentJobs, {});
        await assert.rejects(api.run({ id }, c));
        await assert.rejects(api.listProbes({}, c));
        await assert.rejects(api.wait(wait, c));
        await assert.rejects(api.schedule(wait, c));
        await assert.rejects(api.update({ id, until: at, probe: "uninstalled" }, c));
      }, ctx);
    } finally {
      await h.close(ctx);
    }
  } finally {
    await server.close(ctx);
  }
});
