import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
import { mkdirSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx, Workspace, withTicks, type SessionId } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { Things, makeWorkspace } from "@earendil-works/pi-roam/v1/server";
import {
  testServer,
  testHarness,
  owner,
  person,
  TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { AgentJobs } from "../agent.ts";
import { ArchiveActions, Schedules, ProjectSchedules } from "../contract.ts";
const folder = fileURLToPath(new URL("../", import.meta.url));
test("only an authorized archive creates a notice; fresh continuation is explicitly confirmed once", async () => {
  const server = await testServer({ plugins: [folder, TEST_MODEL_PROVIDER] }, ctx);
  const as = await owner(server, ctx);
  try {
    const { project, anchor, target, other } = await server.host.root(async (r) => {
      const things = await r.get(Things, {});
      const by = { kind: "person", person: as.person } as const;
      const make = async (n: string) => {
        const folder = join(server.dataDir, n);
        mkdirSync(folder);
        return (
          await makeWorkspace(
            things,
            Project,
            { workspace: await things.pi({}, r), name: "Example", input: { folder }, by },
            r,
          )
        ).workspace;
      };
      const project = await make("example");
      const session = async (workspace: typeof project, name: string) =>
        (await makeWorkspace(things, SessionWorkspace, { workspace, name, input: {}, by }, r))
          .workspace as SessionId;
      return {
        project,
        anchor: await session(project, "First"),
        target: await session(project, "Second"),
        other: await session(await make("another"), "Third"),
      };
    }, ctx);
    const client = await server.client(as, ctx);
    const h = await testHarness(server, { plugins: [folder] }, ctx);
    try {
      await client.root(async (c) => {
        const root = await server.host.root(async (r) => (await r.get(Things, {})).pi({}, r), ctx);
        await withTicks(await c.get(Workspace, { workspace: root }), "move")!.moveWorkspace(
          { workspace: h.session, to: project },
          c,
        );
      }, ctx);
      const agentJob = await h.host.root(
        async (c) =>
          (await c.get(AgentJobs, {})).schedule(
            { minutes: 60, text: "Scoped", call: "archive", onArchive: "continue" },
            c,
          ),
        ctx,
      );

      const guest = await server.client(await person(server, { name: "Guest", in: [project] }, ctx), ctx);
      await assert.rejects(
        guest.root(async (c) => (await c.get(ProjectSchedules, {})).counts({ sessions: [anchor] }, c), ctx),
      );

      await assert.rejects(guest.root(async (c) => (await c.get(ArchiveActions, {})).notices({}, c), ctx));
      await client.root(async (c) => {
        const personal = await c.get(Schedules, {});
        const api = await c.get(ArchiveActions, {});
        const at = new Date(Date.now() + 86400000).toISOString();
        for (const onArchive of ["continue", "notify", "pause"] as const)
          await personal.add(
            {
              session: target,
              ...(onArchive === "continue" ? { minutes: 1, at } : { minutes: 60 }),
              text: onArchive,
              probe: "",
              onArchive,
            },
            c,
          );
        const [expected, notify, paused] = await personal.list({}, c);
        await personal.add({ session: target, minutes: 15, text: "Remove only this one", probe: "" }, c);
        const extra = (await personal.list({}, c))[3];
        await personal.enable({ id: extra.id, enabled: false }, c);
        const input = { id: expected.id, expected, project, projectName: "Example", sessionName: "Second" };
        await assert.rejects(api.approve({ ...input, session: other }, c));
        await api.approve({ ...input, session: anchor }, c);
        assert.equal((await personal.list({}, c))[0].archiveStatus, "approved");
        const scoped = await c.get(ProjectSchedules, {});
        const agentEntry = (await scoped.list({ session: anchor }, c)).rows.find(
          (e) => e.schedule.id === agentJob.id,
        )!;
        const approveAgent = {
          id: agentJob.id,
          session: anchor,
          project,
          projectName: agentEntry.projectName,
          sessionName: agentEntry.sessionName,
          expected: agentEntry.schedule,
        };
        await api.approve(approveAgent, c);
        const edited = await h.host.root(
          async (r) => (await r.get(AgentJobs, {})).update({ id: agentJob.id, text: "Edited" }, r),
          ctx,
        );
        assert.equal(edited.archiveStatus, "approval-required");
        await assert.rejects(api.approve(approveAgent, c));
        await api.approve({ ...approveAgent, expected: edited }, c);
        const move = withTicks(await c.get(Workspace, { workspace: project }), "move")!;
        await move.archiveWorkspace({ workspace: h.session, archived: true }, c);
        await move.archiveWorkspace({ workspace: target, archived: true }, c);
        for (let i = 0; i < 144; i++) {
          if ((await api.notices({}, c)).length === 5) break;
          await wait(500);
        }
        const notices = await api.notices({ session: anchor }, c);
        assert.equal(notices.length, 5);
        const cleanup = notices.find((n) => n.id === extra.id)!;
        assert.equal(cleanup.status, "archived");
        assert.equal(cleanup.personalTask, extra.text);
        assert.equal(cleanup.review, undefined);
        await assert.rejects(api.resolve({ session: other, expected: cleanup, action: "remove" }, c));
        await assert.rejects(
          api.resolve({ expected: { ...cleanup, at: cleanup.at + 1 }, action: "remove" }, c),
        );
        await assert.rejects(
          api.resolve({ expected: { ...cleanup, personalTask: "Different job" }, action: "remove" }, c),
        );
        await api.resolve({ session: anchor, expected: cleanup, action: "remove" }, c);
        await assert.rejects(api.resolve({ session: anchor, expected: cleanup, action: "remove" }, c));
        assert.equal((await api.notices({}, c)).length, 4);

        const agentNotice = notices.find((n) => n.id === agentJob.id)!;
        assert.equal(agentNotice.review?.text, "Edited");
        assert.equal(agentNotice.personalTask, undefined);
        await assert.rejects(api.resolve({ expected: agentNotice, action: "remove" }, c));
        assert.deepEqual(await api.notices({ session: other }, c), []);
        const notice = notices.find((n) => n.id === expected.id)!;
        assert.equal(notice.status, "confirm");
        assert.equal(notices.find((n) => n.id === notify.id)?.review, undefined);
        await assert.rejects(api.resolve({ expected: notice, action: "continue", session: other }, c));
        // Archived jobs take no active slots. Both personal continuations and
        // transfers of an agent job must acquire a new slot for this owner.
        for (let i = 0; i < 32; i++)
          await personal.add({ session: other, minutes: 30, text: `Quota ${i}`, probe: "" }, c);
        const occupied = await personal.list({}, c);
        assert.equal(occupied.length, 32);
        for (const item of [notice, agentNotice])
          await assert.rejects(api.resolve({ expected: item, action: "continue", session: anchor }, c));
        assert.equal(
          (await api.notices({ session: anchor }, c)).filter((n) => n.status === "confirm").length,
          2,
        );
        await personal.remove({ id: occupied[0].id }, c);
        await api.resolve({ expected: notice, action: "continue", session: anchor }, c);
        await assert.rejects(api.resolve({ expected: notice, action: "continue" }, c));
        const fresh = (await personal.list({}, c)).find((j) => j.id === expected.id)!;
        assert.equal(fresh.next, Date.parse(at));
        await assert.rejects(api.resolve({ expected: agentNotice, action: "continue" }, c));
        await personal.remove({ id: occupied[1].id }, c);
        assert.equal(fresh.id, expected.id);
        assert.notEqual(fresh.session, target);
        assert.equal(fresh.onArchive, "pause");
        assert.equal(
          (await (await c.get(ProjectSchedules, {})).list({ session: anchor }, c)).rows[0].schedule.session,
          fresh.session,
        );
        await api.resolve({ expected: notices.find((n) => n.id === notify.id)!, action: "restore" }, c);
        const restored = await personal.list({}, c);
        assert.ok(!restored.some((j) => j.id === extra.id));
        await assert.rejects(
          api.resolve({ expected: notices.find((n) => n.id === paused.id)!, action: "remove" }, c),
        );
        assert.equal(restored.find((j) => j.id === paused.id)?.archiveStatus, "archived");
        assert.equal(restored.find((j) => j.id === notify.id)?.enabled, false);
        await api.resolve({ expected: agentNotice, action: "continue" }, c);
        assert.ok(
          (await personal.list({}, c)).some(
            (j) => j.id === agentJob.id && j.enabled && j.session !== h.session,
          ),
        );
      }, ctx);
    } finally {
      await h.close(ctx);
    }
  } finally {
    await server.close(ctx);
  }
});
