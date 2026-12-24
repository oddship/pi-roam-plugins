import { test, type TestContext } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Engine, JobError, type Execute } from "../engine.ts";
import { JobStore } from "../storage.ts";
const draft = { session: "demo", text: "Example", probe: "", minutes: 1 };
function setup(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "jobs-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  return folder;
}
const send: Execute = async () => ({ result: "sent", digest: "stored" });
test("a slow job neither blocks unrelated manual requests nor duplicates an active job", async (t) => {
  const e = new Engine(setup(t));
  e.add("one", draft, 0);
  e.add("two", draft, 0);
  e.add("three", draft, 60000);
  const hold = Promise.withResolvers<void>();
  const seen: string[] = [];
  const pending = e.tick(
    60000,
    async (j) => {
      seen.push(j.owner);
      if (j.owner === "one") await hold.promise;
      return { result: "quiet", digest: "" };
    },
    t.signal,
  );
  assert.deepEqual(seen, ["one", "two"]);
  assert.equal(e.due(), 120000);
  await e.runNow(e.candidates("three")[0], send, t.signal);
  await assert.rejects(e.runNow(e.candidates("one")[0], send, t.signal));
  hold.resolve();
  await pending;
  assert.equal(e.list("three")[0].next, 120000);
});
test("four bounded claims; completion leaves later due jobs runnable", async (t) => {
  const e = new Engine(setup(t));
  for (let i = 0; i < 7; i++) e.add("person", draft, 0);
  const pending = e.tick(60000, send, t.signal);
  assert.equal(e.due(), Infinity);
  await pending;
  assert.equal(e.due(), 60000);
  await e.tick(60000, send, t.signal);
  assert.equal(e.due(), 120000);
  assert.ok(e.list("person").every((j) => j.history.length === 1));
});
test("archived jobs do not exhaust quota; restoring does not bypass quota", (t) => {
  const e = new Engine(setup(t));
  for (let i = 0; i < 32; i++) e.add("one", draft, 0);
  const id = e.list("one")[0].id;
  e.archive(new Set(["demo"]));
  assert.equal(e.quotaUsed("one"), 0);
  for (let i = 0; i < 32; i++) e.add("one", { ...draft, session: "other" }, 0);
  assert.throws(() => e.change("one", id, true), /limit/);
  e.retireMissing(new Set(["demo"]));
  assert.equal(e.list("one").length, 32);
});
test("legacy jobs migrate to SQLite with cadence, identity and digest; a deferred reminder survives restart", async (t) => {
  const folder = setup(t);
  const legacy = new Engine(folder);
  const initial = legacy.add("one", { ...draft, probe: "ok" }, 0);
  await legacy.tick(60000, send, t.signal);
  let store = new JobStore(folder);
  const e = new Engine(folder, store);
  assert.equal(e.list("one")[0].id, initial.id);
  assert.equal(e.due(), 120000);
  assert.equal(e.candidates("one")[0].digest, "stored");
  e.add("two", { ...draft, at: "1970-01-01T00:03:00Z", whenBusy: "coalesce" }, 0);
  await e.tick(
    180000,
    async (j) => ({ result: j.owner === "one" ? "skipped" : "deferred", digest: j.digest }),
    t.signal,
  );
  store.close();
  store = new JobStore(folder);
  const after = new Engine(folder, store);
  assert.equal(after.list("two")[0].next, 240000);
  assert.equal(after.list("one")[0].history[0].reason, "busy");
  await after.tick(240000, send, t.signal);
  assert.equal(after.list("two")[0].completed, true);
  assert.equal(after.list("two")[0].enabled, false);
  assert.equal(after.candidates("one")[0].digest, "stored");
  store.close();
});
test("waiting uses a bounded deadline, records safe error categories, and completes only once", async (t) => {
  const e = new Engine(setup(t));
  e.add("one", { ...draft, until: "1970-01-01T00:02:30Z", probe: "test" }, 0);
  await e.tick(
    60000,
    async () => {
      throw new JobError("probe");
    },
    t.signal,
  );
  assert.equal(e.list("one")[0].history[0].reason, "probe");
  await e.tick(120000, async () => ({ result: "quiet", digest: "" }), t.signal);
  assert.equal(e.due(), 150000);
  await e.tick(150000, async () => ({ result: "deadline", digest: "" }), t.signal);
  assert.equal(e.due(), Infinity);
  assert.equal(e.list("one")[0].completed, true);
});
