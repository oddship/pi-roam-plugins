import { test } from "node:test";
import assert from "node:assert/strict";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { agentTool } from "@earendil-works/pi-roam/v1";
import { Jobs } from "../agent.ts";
import { schedulerFolder } from "../identity.ts";
import { scheduler } from "../plugin.ts";

test("Oddship identity and tool namespace agree", () => {
  const manifest = (name: string) => JSON.parse(readFileSync(new URL(`../${name}.json`, import.meta.url), "utf8"));
  assert.equal(manifest("plugin").name, scheduler.name);
  assert.equal(manifest("plugin").title, "Scheduler");
  assert.equal(manifest("plugin").version, manifest("package").version);
  assert.equal(scheduler.name, "oddship.scheduler");
  assert.equal(manifest("package").name, "oddship-scheduler");
  assert.equal(agentTool(Jobs.name, "schedule"), "oddship__scheduler__jobs__schedule");
});

test("legacy state blocks startup without moving, overwriting or merging jobs", (t) => {
  const dir = mkdtempSync(join(tmpdir(), "scheduler-id-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const target = join(dir, "oddship.scheduler");
  assert.equal(schedulerFolder(dir), target);
  const old = join(dir, "clockwork.scheduler");
  mkdirSync(old);
  writeFileSync(join(old, "jobs.sqlite"), "original");
  assert.throws(() => schedulerFolder(dir), /Clockwork data/);
  assert.equal(existsSync(target), false);
  mkdirSync(target);
  assert.throws(() => schedulerFolder(dir), /Clockwork data/);
  assert.equal(readFileSync(join(old, "jobs.sqlite"), "utf8"), "original");
});
