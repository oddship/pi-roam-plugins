import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { test, type TestContext } from "node:test";
import type { Job } from "../engine.ts";
import { JobStore } from "../storage.ts";

function setup(t: TestContext) {
  const folder = mkdtempSync(join(tmpdir(), "scheduler-store-"));
  const handles: (JobStore | DatabaseSync)[] = [];
  t.after(() => {
    for (const handle of handles) handle.close();
    rmSync(folder, { recursive: true, force: true });
  });
  const db = join(folder, "jobs.sqlite");
  function open<T extends JobStore | DatabaseSync>(handle: T) {
    handles.push(handle);
    return handle;
  }
  return {
    db, legacy: join(folder, "jobs.json"), store: () => open(new JobStore(folder)),
    inspect: () => open(new DatabaseSync(db)),
  };
}

function job(id: string): Job {
  return {
    owner: "owner", digest: "previous", grant: "grant",
    schedule: { id, session: "demo", enabled: true, next: 1000, text: "Check", minutes: 1,
      probe: "", history: [{ at: 500, result: "quiet" }] },
  };
}

const a = job("a"), b = job("b"), c = job("c");

test("legacy import is explicit, ordered, and never resurrects removed jobs", (t) => {
  const { db, legacy, store } = setup(t);
  const old = { version: 2, jobs: [b, a] };
  const raw = JSON.stringify(old, null, 2);
  writeFileSync(legacy, raw);
  const writer = store();
  assert.deepEqual(writer.read(), old);
  assert.equal(statSync(db).mode & 0o077, 0);
  assert.deepEqual(store().read(), old);
  writer.save(old.jobs);
  assert.deepEqual(store().read(), { version: 3, jobs: [b, a] });
  writer.save([a, c, b]);
  assert.deepEqual(store().read(), { version: 3, jobs: [a, c, b] });
  writer.save([]);
  assert.deepEqual(store().read(), { version: 3, jobs: [] });
  assert.equal(readFileSync(legacy, "utf8"), raw);
});

test("stale snapshots cannot replace a newer import or edit; no-op saves don't invalidate readers", (t) => {
  const { store, legacy } = setup(t);
  const first = store(), second = store();
  assert.equal(first.read(), undefined);
  writeFileSync(legacy, JSON.stringify({ version: 1, jobs: [a] }));
  assert.throws(() => first.save([]), /Stale/);
  first.read();
  second.read();
  first.save([a]);
  assert.throws(() => second.save([]), /Stale/);
  second.read();
  first.save([a]);
  second.save([a, b]);
  assert.throws(() => first.save([a]), /Stale/);
  assert.deepEqual(first.read(), { version: 3, jobs: [a, b] });
});

test("writes only changed rows; a mid-save failure rolls back deletes and updates together", (t) => {
  const { store, inspect } = setup(t);
  const writer = store();
  writer.read();
  writer.save([a, b, c]);
  const db = inspect();
  db.exec(`CREATE TRIGGER reject_update BEFORE UPDATE ON jobs WHEN OLD.id = 'b'
    BEGIN SELECT RAISE(ABORT, 'blocked'); END;`);
  const updated = { ...a, digest: "new" };
  assert.throws(() => writer.save([updated, { ...b, digest: "different" }]), /blocked/);
  assert.deepEqual(store().read(), { version: 3, jobs: [a, b, c] });
  writer.save([updated, b]);
  assert.deepEqual(store().read(), { version: 3, jobs: [updated, b] });
});

test("rejects malformed input and damaged rows rather than resetting or falling back", (t) => {
  const { store, inspect, legacy } = setup(t);
  const writer = store();
  writeFileSync(legacy, "{");
  assert.throws(() => writer.read(), SyntaxError);
  assert.throws(() => writer.save([]), /Read/);
  writeFileSync(legacy, JSON.stringify({ version: 2, jobs: [] }));
  writer.read();
  assert.throws(() => writer.save([a, a]), /Duplicate/);
  writer.save([a]);
  const db = inspect();
  db.exec("UPDATE jobs SET body = '{}'");
  assert.throws(() => writer.read(), /Invalid/);
  db.exec("DELETE FROM jobs");
  assert.throws(() => writer.read(), /Incomplete/);
  assert.throws(() => writer.save([]), /Read/);
});
