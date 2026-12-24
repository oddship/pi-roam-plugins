import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT, type SessionId } from "@earendil-works/pi-roam/v1";
import { testPlugin } from "@earendil-works/pi-roam/v1/testing";

test("builds, opens and closes the server facet", async () => {
  const loaded = await testPlugin(
    fileURLToPath(new URL("../", import.meta.url)),
    { kind: "server" },
    BACKGROUND_CONTEXT,
  );
  assert.deepEqual(loaded.errors, []);
  await loaded.close(BACKGROUND_CONTEXT);
});

import assert from "node:assert/strict";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import {
  owner,
  person,
  testServer,
  ids,
  testModelProvider,
  TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionControl, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Schedules } from "../contract.ts";

test("owner can target an actual test session and recover the schedule after restart", async () => {
  const context = BACKGROUND_CONTEXT;
  let server = await testServer(
    { plugins: [TEST_MODEL_PROVIDER, fileURLToPath(new URL("../", import.meta.url))] },
    context,
  );
  try {
    const me = await owner(server, context);
    const other = await person(server, { name: "Guest" }, context);
    const pi = await server.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
    const provider = await testModelProvider(server, { workspace: pi, by: me, script: ["Done"] }, context);
    const session = await server.host.root(async (ctx) => {
      const things = await ctx.get(Things, {});
      const workspace = await things.pi({}, ctx);
      return (
        await makeWorkspace(
          things,
          SessionWorkspace,
          {
            workspace,
            name: "Example",
            input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
            by: { kind: "person", person: me.person },
          },
          ctx,
        )
      ).workspace;
    }, context);
    const guest = await server.client(other, context);
    await assert.rejects(guest.root(async (ctx) => (await ctx.get(Schedules, {})).list({}, ctx), context));
    const client = await server.client(me, context);
    await client.root(async (ctx) => {
      const api = await ctx.get(Schedules, {});
      await api.add({ session, text: "Example", minutes: 1, probe: "" }, ctx);
      if (process.platform !== "win32")
        await api.add({ session, text: "Should stay quiet", minutes: 1, probe: "stable" }, ctx);
      assert.equal((await api.list({}, ctx))[0].text, "Example");
    }, context);
    if (process.platform !== "win32") {
      const dir = join(server.dataDir, "oddship.scheduler", "probes");
      mkdirSync(dir);
      writeFileSync(join(dir, "stable"), "#!/bin/sh\nexit 3\n", { mode: 0o700 });
    }
    server = await server.restart(context);
    await (
      await server.client(me, context)
    ).root(async (ctx) => {
      const jobs = await (await ctx.get(Schedules, {})).list({}, ctx);
      assert.equal(jobs[0].session, session);
      for (let i = 0; i < 190; i++) {
        const [row, quiet] = await (await ctx.get(Schedules, {})).list({}, ctx);
        if (row.history[0] && row.history[0].result !== "started") {
          assert.equal(row.history[0].result, "sent");
          if (!quiet || quiet.history[0]?.result === "quiet") {
            const result = await server.host.root(
              async (c) =>
                (await c.get(SessionControl, { session: session as SessionId })).answer({ entries: 10 }, c),
              context,
            );
            if (result.answers.length) {
              assert.equal(result.answers[0].text, "Done");
              assert.equal(result.answers[0].author?.kind, "plugin");
              assert.ok(
                result.answers[0].author?.kind === "plugin" &&
                  result.answers[0].author.plugin === "oddship.scheduler",
              );
              return;
            }
          }
        }
        await wait(500);
      }
      assert.fail("Delivery timed out");
    }, context);
    assert.deepEqual(server.errors, []);
  } finally {
    await server.close(context);
  }
});
