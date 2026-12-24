import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as ctx, ThingsList, idOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import { Things } from "@earendil-works/pi-roam/v1/server";
import { owner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { admin, plugin } from "@earendil-works/pi-roam/v1";
import { toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { Jobs } from "../agent.ts";

// Frozen pre-update switch definition. Write through the native server, never
// manufacture a persisted Chord row or use the current switches for the fixture.
const scheduler = plugin("oddship.scheduler");
const verbs = ["schedule", "list", "pause", "remove"] as const;
const base = toolSwitches(verbs, "Session scheduler");
const legacy = scheduler.thing("jobs", {
  ...base,
  make: { atLeast: admin },
  placeAtLeast: admin,
  ticks: { ...base.ticks, edit: { ...base.ticks.edit, atLeast: admin } },
});

const v1 = `
import {admin,plugin,defineFacet} from '@earendil-works/pi-roam/v1';
import {switchesValue,toolSwitches} from '@earendil-works/pi-roam/v1/harness';
import {serveToolSwitches} from '@earendil-works/pi-roam/v1/server/harness';
const scheduler=plugin('oddship.scheduler');
const verbs=['schedule','list','pause','remove'] as const;
const base=toolSwitches(verbs,'Session scheduler');
const jobs=scheduler.thing('jobs',{...base,make:{atLeast:admin},placeAtLeast:admin,ticks:{...base.ticks,edit:{...base.ticks.edit,atLeast:admin}}});
const switches=scheduler.thingValue(jobs,'switches',switchesValue(verbs));
export default defineFacet(host=>{serveToolSwitches(host,jobs,verbs,switches);});`;

test("same-ID upgrade of a synthetic v1 switch store, retain denials and persist update across restart", async (t) => {
  const old = mkdtempSync(join(tmpdir(), "scheduler-v1-"));
  t.after(() => rmSync(old, { recursive: true, force: true }));
  writeFileSync(
    join(old, "plugin.json"),
    JSON.stringify({
      name: "oddship.scheduler",
      title: "Scheduler",
      description: "Switch migration fixture",
      version: "0.1.0",
    }),
  );
  writeFileSync(join(old, "server.ts"), v1);
  const first = await testServer({ plugins: [old] }, ctx);
  try {
    const me = await owner(first, ctx);
    const workspace = await first.host.root(async (c) => (await c.get(Things, {})).pi({}, c), ctx);
    const off = ["schedule", "list", "pause", "remove", "manage"] as const;
    const thing = await (
      await first.client(me, ctx)
    ).root(async (c) => {
      const list = await c.get(ThingsList, { workspace, kind: legacy.name, from: "" });
      const thing = idOf(legacy, (await until(list.list, () => true, c)).rows[0])!;
      const edit = withTicks(await c.get(legacy.contract, { workspace, thing }), "edit")!;
      for (const tool of off) await edit.switchTool({ tool, on: false }, c);
      assert.deepEqual(await until(edit.disabled, (v) => v.length === off.length, c), off);
      return thing;
    }, ctx);
    await first.stop(ctx);
    let next = await testServer(
      { plugins: [fileURLToPath(new URL("../", import.meta.url))], dataDir: first.dataDir },
      ctx,
    );
    try {
      await (
        await next.client(me, ctx)
      ).root(async (c) => {
        const edit = withTicks(await c.get(Jobs.contract, { workspace, thing }), "edit")!;
        assert.deepEqual(await until(edit.disabled, () => true, c), off);
        const disabled = await edit.switchTool({ tool: "update", on: false }, c);
        assert.deepEqual(new Set(disabled), new Set([...off, "update"]));
      }, ctx);
      next = await next.restart(ctx);
      await (
        await next.client(me, ctx)
      ).root(async (c) => {
        const edit = withTicks(await c.get(Jobs.contract, { workspace, thing }), "edit")!;
        assert.deepEqual(new Set(await until(edit.disabled, () => true, c)), new Set([...off, "update"]));
        assert.deepEqual(await edit.switchTool({ tool: "update", on: true }, c), off);
      }, ctx);
      assert.deepEqual(next.errors, []);
    } finally {
      await next.close(ctx);
    }
  } finally {
    await first.close(ctx);
  }
});
