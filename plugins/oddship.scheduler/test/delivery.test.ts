import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { testHarness, testServer, TEST_MODEL_PROVIDER } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText } from "@earendil-works/pi-roam/v1/worker";
import { AgentJobs } from "../agent.ts";
const folder = fileURLToPath(new URL("../", import.meta.url));
test(
  "one-shot timer re-arms on edit; deadline and readiness are distinct terminal states",
  { skip: process.platform === "win32" },
  async () => {
    const server = await testServer({ plugins: [folder, TEST_MODEL_PROVIDER] }, ctx);
    try {
      const h = await testHarness(server, { plugins: [folder] }, ctx);
      try {
        const dir = join(server.dataDir, "oddship.scheduler", "probes");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "pending"), "#!/bin/sh\nexit 3\n", { mode: 0o700 });
        writeFileSync(join(dir, "ready"), "#!/bin/sh\necho ready\n", { mode: 0o700 });
        for (let i = 0; i < 3; i++) h.respond([fauxAssistantMessage([fauxText("Acknowledged")])]);
        await h.host.root(async (c) => {
          const api = await c.get(AgentJobs, {});
          const once = await api.schedule({ minutes: 1440, text: "One time", call: "example" }, c);
          const at = new Date(Date.now() + 3500).toISOString();
          const edited = await api.update({ id: once.id, at }, c);
          assert.equal(edited.id, once.id);
          const params = {
            minutes: 1,
            text: "Check condition",
            until: new Date(Date.now() + 5000).toISOString(),
          };
          await api.wait({ ...params, probe: "pending", call: "pending" }, c);
          const ready = await api.wait({ ...params, probe: "ready", call: "ready" }, c);
          const result = await api.run({ id: ready.id }, c);
          assert.equal(result.completed, true);
          assert.equal(result.history[0].result, "sent");
          for (let i = 0; i < 160; i++) {
            const { jobs } = await api.list({}, c);
            if (jobs.length === 3 && jobs.every((j) => j.completed && j.history[0]?.result !== "started")) {
              assert.deepEqual(
                jobs.map((j) => j.history[0].result),
                ["sent", "deadline", "sent"],
              );
              assert.ok(jobs.every((j) => !j.enabled && j.history.length === 1));
              return;
            }
            await sleep(100);
          }
          assert.fail("terminal events not recorded");
        }, ctx);
      } finally {
        await h.close(ctx);
      }
    } finally {
      await server.close(ctx);
    }
  },
);
