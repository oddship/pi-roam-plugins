import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, rmSync, mkdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as ctx, Workspace, withTicks, type Context } from "@earendil-works/pi-roam/v1";
import { Things, makeWorkspace, type ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { owner, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Engine } from "../engine.ts";
import { reconcile } from "../archive.ts";

// Exercise the installed Things store, including archive of a whole project
// and removal of a parent whose descendants might not yet have been swept.
test("live and archived sessions survive; removing an ancestor retires even paused schedules", async (t) => {
  const server = await testServer({}, ctx);
  const dir = mkdtempSync(join(tmpdir(), "archive-engine-"));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  try {
    const as = await owner(server, ctx);
    const engine = new Engine(dir);
    const runtime = { host: server.host } as ServerRuntime;
    const { pi, project, target, keep } = await server.host.root(async (c) => {
      const things = await c.get(Things, {});
      const by = { kind: "person", person: as.person } as const;
      const pi = await things.pi({}, c);
      const folder = join(server.dataDir, "sample");
      mkdirSync(folder);
      const project = (
        await makeWorkspace(things, Project, { workspace: pi, by, name: "Sample", input: { folder } }, c)
      ).workspace;
      const session = async (workspace: typeof pi) =>
        (await makeWorkspace(things, SessionWorkspace, { workspace, by, name: "Example", input: {} }, c))
          .workspace;
      return { pi, project, target: await session(project), keep: await session(pi) };
    }, ctx);
    const draft = { session: target, minutes: 60, text: "Reminder", probe: "" };
    const paused = engine.add("person", draft);
    engine.change("person", paused.id, false);
    engine.add("agent", draft, Date.now(), { grant: "grant", id: "agent-job" });
    const live = engine.add("person", { ...draft, session: keep });
    const snapshot = () =>
      server.host.root(
        async (c) => (await c.get(Things, {})).archivedOf({ workspaces: [target, keep] }, c),
        ctx,
      );
    const client = await server.client(as, ctx);
    await client.root(async (c) => {
      const move = withTicks(await c.get(Workspace, { workspace: pi }), "move")!;
      await move.archiveWorkspace({ workspace: project, archived: true }, c);
      assert.deepEqual(
        new Map((await snapshot()).map((r) => [r.workspace, r.archived])),
        new Map([
          [target, true],
          [keep, false],
        ]),
      );
      await reconcile({ engine, runtime }, ctx);
      assert.equal(engine.list("person").length, 2);
      assert.equal(engine.quotaUsed("person"), 1);
      assert.equal(engine.quotaUsed("agent"), 0);
      assert.equal(engine.list("agent")[0].enabled, false);
      assert.equal(engine.list("person").find((s) => s.id === paused.id)?.archiveStatus, "archived");
      await move.removeWorkspace({ workspace: project }, c);
      assert.deepEqual(await snapshot(), [{ workspace: keep, archived: false }]);
      await reconcile({ engine, runtime }, ctx);
      assert.deepEqual(engine.list("person"), [live]);
      assert.deepEqual(engine.list("agent"), []);
      assert.deepEqual(new Engine(dir).allDestinations(), [keep]);
    }, ctx);
  } finally {
    await server.close(ctx);
  }
});

test("batched authoritative reads recheck omissions and fail closed on errors", async () => {
  const ids = Array.from({ length: 205 }, (_, i) => `s${i}`);
  const calls: string[][] = [];
  let fail = true;
  const mutations: string[][] = [];
  const engine = {
    allDestinations: () => ids,
    archive: (set: Set<string>) => mutations.push([...set]),
    retireMissing: (set: Set<string>) => mutations.push([...set]),
  } as unknown as Engine;
  const runtime = {
    host: {
      root: async (work: (c: Context) => Promise<void>, context: Context) =>
        work({
          ...context,
          get: async () => ({
            archivedOf: async ({ workspaces }: { workspaces: string[] }) => {
              calls.push(workspaces);
              if (fail && workspaces.includes("s204")) throw Error("lookup unavailable");
              return workspaces
                .filter((id) => id !== "s1" && (id !== "s2" || workspaces.length < 100))
                .map((workspace) => ({ workspace, archived: workspace === "s2" || workspace === "s202" }));
            },
          }),
        } as Context),
    },
  } as unknown as ServerRuntime;
  await assert.rejects(reconcile({ engine, runtime }, ctx), /lookup unavailable/);
  assert.deepEqual(mutations, []);
  fail = false;
  calls.length = 0;
  await reconcile({ engine, runtime }, ctx);
  assert.deepEqual(
    calls.map((c) => c.length),
    [100, 2, 100, 5],
  );
  assert.deepEqual(mutations, [["s2", "s202"], ["s1"]]);
});
