import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test, type TestContext } from "node:test";
import { Engine } from "../engine.ts";
import { fingerprint } from "../probe.ts";

function setup(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "clock-"));
  t.after(() => rmSync(folder, { recursive: true, force: true }));
  const engine = new Engine(folder);
  engine.add("one", { session: "demo", minutes: 1, text: "Review", probe: "" }, 0);
  return { engine, folder };
}

test("coalesces missed intervals, isolates owners, persists history and bounds retention", async (t) => {
  const { engine, folder } = setup(t);
  let count = 0;
  const run = async () => {
    count++;
    return { result: "sent" as const, digest: "" };
  };
  await engine.tick(59999, run, t.signal);
  assert.equal(count, 0);
  await engine.tick(185000, run, t.signal);
  assert.equal(count, 1);
  const restarted = new Engine(folder);
  const [row] = restarted.list("one");
  assert.equal(row.next, 240000);
  assert.deepEqual(restarted.list("two"), []);
  assert.throws(() => restarted.change("two", row.id));
  for (let n = 4; n < 26; n++) await restarted.tick(n * 60000, run, t.signal);
  assert.equal(restarted.list("one")[0].history.length, 20);
  restarted.change("one", row.id, false);
  await restarted.tick(3000000, run, t.signal);
  assert.equal(count, 23);
  restarted.change("one", row.id);
  assert.deepEqual(new Engine(folder).list("one"), []);
});

test("claim survives crash; overlapping ticks and cancellation cannot replay it", async (t) => {
  const { engine, folder } = setup(t);
  const pending = engine.tick(
    60000,
    async (_, signal) => {
      await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
      throw Error("Cancelled");
    },
    t.signal,
  );
  assert.equal(new Engine(folder).list("one")[0].history[0].result, "interrupted");
  let calls = 0;
  await engine.tick(
    120000,
    async () => {
      calls++;
      throw Error();
    },
    t.signal,
  );
  assert.equal(calls, 0);
  engine.change("one", engine.list("one")[0].id, false);
  await pending;
  assert.equal(engine.list("one")[0].history[0].result, "interrupted");
});

test("errors do not expose output or replace a delivered fingerprint", async (t) => {
  const { engine, folder } = setup(t);
  await engine.tick(60000, async () => ({ result: "sent", digest: "previous" }), t.signal);
  await engine.tick(
    120000,
    async () => {
      throw Error("sensitive");
    },
    t.signal,
  );
  assert.equal(engine.list("one")[0].history[0].result, "failed");
  const data = readFileSync(join(folder, "jobs.json"), "utf8");
  assert.ok(data.includes("previous") && !data.includes("sensitive"));
  writeFileSync(join(folder, "jobs.json"), "{}");
  assert.throws(() => new Engine(folder));
});

test(
  "only named probes; clean exit resets, failures do not count as changes",
  { skip: process.platform === "win32" },
  async (t) => {
    const { folder } = setup(t);
    mkdirSync(join(folder, "probes"));
    function script(line: string) {
      writeFileSync(join(folder, "probes", "demo"), `#!/bin/sh\n${line}\n`, { mode: 0o700 });
    }
    const check = () => fingerprint(folder, "demo", t.signal);
    await assert.rejects(fingerprint(folder, "../demo", t.signal));
    script("echo first");
    const first = await check();
    assert.equal(first, await check());
    script("echo second");
    assert.notEqual(first, await check());
    script("exit 3");
    assert.equal(await check(), "");
    script("exit 1");
    await assert.rejects(check());
  },
);

test("manual runs preserve the next interval, original grant and change state across restart", async (t) => {
  const { folder, engine } = setup(t);
  engine.add("agent", { session: "demo", minutes: 60, text: "Example", probe: "stable" }, 0, {
    id: "example",
    grant: "original",
  });
  const job = engine.candidates("agent")[0];
  const requests = new Set<string>();
  const first = engine.runNow(
    job,
    async (_job, _signal, request) => {
      requests.add(request);
      return { result: "sent", digest: "first" };
    },
    t.signal,
  );
  await assert.rejects(
    engine.runNow(
      job,
      async () => {
        throw Error();
      },
      t.signal,
    ),
  );
  assert.equal(await first, "sent");
  const restarted = new Engine(folder);
  const current = restarted.candidates("agent")[0];
  assert.equal(current.grant, "original");
  assert.equal(current.digest, "first");
  assert.equal(current.schedule.next, job.schedule.next);
  await restarted.runNow(
    current,
    async (_job, _signal, request) => {
      requests.add(request);
      return { result: "quiet", digest: "first" };
    },
    t.signal,
  );
  assert.equal(requests.size, 2);
  assert.deepEqual(
    restarted.list("agent")[0].history.map((r) => r.result),
    ["quiet", "sent"],
  );
});

test("v1 jobs migrate to pause without rewriting; updates preserve history and claims survive restart", async (t) => {
  const { folder } = setup(t);
  const file = join(folder, "jobs.json");
  const fixture = JSON.stringify({
    version: 1,
    jobs: [
      {
        owner: "one",
        grant: "fixture",
        digest: "",
        schedule: {
          id: "legacy",
          session: "demo",
          next: 60000,
          enabled: true,
          text: "Original",
          minutes: 1,
          probe: "",
          history: [{ at: 5, result: "sent" }],
        },
      },
    ],
  });
  writeFileSync(file, fixture);
  const e = new Engine(folder);
  assert.equal(readFileSync(file, "utf8"), fixture);
  const job = e.candidates("one")[0];
  assert.equal(job.schedule.onArchive, "pause");
  const changed = e.update(job, { text: "Edited", onArchive: "continue" });
  assert.equal(changed.id, "legacy");
  assert.equal(changed.next, 60000);
  assert.deepEqual(changed.history, job.schedule.history);
  assert.throws(() => e.update(job, { onArchive: "notify" }));
  const now = e.candidates("one")[0];
  e.replace(now, {
    ...now,
    approval: { key: "owner", project: "example" },
    schedule: { ...changed, archiveStatus: "approved" },
  });
  e.archive(new Set(["unrelated"]));
  assert.ok(e.list("one")[0].enabled);
  e.archive(new Set(["demo"]));
  const archived = e.candidates("one")[0];
  assert.equal(archived.schedule.archiveStatus, "confirm");
  e.replace(archived, { ...archived, schedule: { ...archived.schedule, archiveStatus: "uncertain" } });
  const restarted = new Engine(folder);
  restarted.archive(new Set(["demo"]));
  assert.equal(restarted.list("one")[0].archiveStatus, "uncertain");
  assert.throws(() => restarted.change("one", "legacy", true));
  await restarted.tick(
    999999,
    async () => {
      throw Error("must never deliver");
    },
    t.signal,
  );
  assert.deepEqual(restarted.list("one")[0].history, job.schedule.history);
});
