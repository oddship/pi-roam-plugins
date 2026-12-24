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
  openPage,
  BROWSER_SKIP,
  DESKTOP,
  PHONE,
  owner,
  person,
  TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { Schedules, ProjectSchedules } from "../contract.ts";
const folder = fileURLToPath(new URL("../", import.meta.url));
test("project rail, session tab and authorized project boundaries", { skip: BROWSER_SKIP }, async () => {
  const page = await openPage({ as: owner, plugins: [folder, TEST_MODEL_PROVIDER], viewport: DESKTOP }, ctx);
  const { server, browser: b } = page;
  try {
    const { project, anchor, target, other } = await server.host.root(async (r) => {
      const things = await r.get(Things, {});
      const by = { kind: "person", person: page.as.person } as const;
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
    const client = await server.client(page.as, ctx);
    const guest = await server.client(await person(server, { name: "Guest", in: [project] }, ctx), ctx);
    await assert.rejects(
      guest.root(async (c) => (await c.get(ProjectSchedules, {})).counts({ sessions: [anchor] }, c), ctx),
    );
    await client.root(async (c) => {
      const personal = await c.get(Schedules, {});
      const scoped = await c.get(ProjectSchedules, {});
      for (const session of [anchor, target, other])
        await personal.add({ session, minutes: 60, text: "Check updates", probe: "" }, c);
      const jobs = await personal.list({}, c);
      const id = jobs.find((j) => j.session === target)!.id;
      await scoped.act({ session: anchor, id, action: "pause" }, c);
      await assert.rejects(scoped.act({ session: other, id, action: "remove" }, c));
      await assert.rejects(scoped.act({ session: "" as SessionId, id, action: "resume" }, c));
      const counts = await scoped.counts({ sessions: [anchor, other] }, c);
      assert.deepEqual(counts.sessions, [
        { session: anchor, count: 2 },
        { session: other, count: 1 },
      ]);
      assert.equal(counts.projects.find((p) => p.project === project)?.count, 2);
      assert.deepEqual(
        (await scoped.list({ session: anchor }, c)).rows.map((row) => row.sessionName).sort(),
        ["First", "Second"],
      );
    }, ctx);
    const check = async (expression: string) => {
      for (let i = 0; i < 100; i++) {
        if (await b.evaluate(expression)) return;
        await wait(100);
      }
      assert.fail(`${expression}: ${await b.text("body")} ${b.errors.join("; ")}`);
    };
    await page.open(`/at/w/${anchor}?app=pi.coding.app`);
    await check(`!!document.querySelector('[data-coding-add]')`);
    await check(`document.querySelector('[data-schedule-count="${project}"]')?.textContent==='2'`);
    await b.click("[data-coding-add]");
    const item = '[data-coding-add-item="oddship.scheduler.schedules"]';
    await check(`!!document.querySelector('${item}')`);
    await b.click(item);
    await check(`document.querySelectorAll('[data-schedules-pane] [data-job]').length===2`);
    await check(`document.body.innerText.includes('Scheduler · 2')`);
    assert.match(await b.text("[data-schedules-pane]"), /Paused/);
    if (process.env.PI_ROAM_SHOTS) await b.screenshot(join(process.env.PI_ROAM_SHOTS, "project.png"));
    await b.evaluate(`document.querySelector('[data-job]').focus()`);
    await b.enter();
    await check(`!!document.querySelector('[data-run]')`);
    await b.click("[data-policy] button");
    await check(`document.body.innerText.includes('Continue')`);
    await b.evaluate(
      `Array.from(document.querySelectorAll('[role=option],[role=menuitemradio]')).find(el=>el.textContent.includes('Continue'))?.click()`,
    );
    await check(`!!document.querySelector('[data-approve]')`);
    await b.size({ ...PHONE, width: 320 });
    await wait(500);
    const policyFits = async (label: string) => {
      await check(`document.querySelector('[data-policy] button')?.textContent.includes('${label}')`);
      await wait(250);
      if (process.env.PI_ROAM_SHOTS)
        await b.screenshot(join(process.env.PI_ROAM_SHOTS, `policy-320-${label}.png`));
      assert.deepEqual(
        await b.evaluate(
          `Array.from(document.querySelectorAll('[data-policy], [data-policy] *')).filter(el=>el.textContent&&el.clientWidth>0&&el.scrollWidth>el.clientWidth+1&&['hidden','clip','auto'].includes(getComputedStyle(el).overflowX)).map(el=>[el.textContent,el.clientWidth,el.scrollWidth])`,
        ),
        [],
      );
    };
    await policyFits("Continue");
    await b.size(DESKTOP);
    await wait(400);
    await b.click("[data-approve]");
    await check(`document.body.innerText.includes('Authorize this schedule?')`);
    await b.escape();
    await check(`!!document.querySelector('[data-approve]')`);
    await b.click("[data-delete]");
    await check(`document.body.innerText.includes('Delete schedule?')`);
    await b.escape();
    await b.click("[data-pane-back]");
    await check(`!!document.querySelector('[data-job]')`);
    await b.click("[data-job]");
    await check(`!!document.querySelector('[data-delete]')`);
    await b.click("[data-delete]");
    await check(`document.body.innerText.includes('Delete schedule?')`);
    await b.evaluate(
      `Array.from(document.querySelectorAll('button')).find(el=>el.innerText==='Delete').click()`,
    );
    await check(
      `document.querySelector('[data-schedule-count="${project}"]')?.textContent==='1' && document.body.innerText.includes('Scheduler · 1') && document.querySelectorAll('[data-job]').length===1`,
    );
    await b.colorScheme("dark");
    await b.size({ ...PHONE, width: 320 });
    await wait(500);
    await check(`!!document.querySelector('[data-schedules-pane] [data-job]')`);
    if (process.env.PI_ROAM_SHOTS) await b.screenshot(join(process.env.PI_ROAM_SHOTS, "project-phone.png"));
    assert.equal(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth`), true);
    const first = await b.box("[data-job]");
    await b.call("Input.dispatchTouchEvent", {
      type: "touchStart",
      touchPoints: [{ x: first.x + 32, y: first.y + 20 }],
    });
    await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await check(`!!document.querySelector('[data-enabled]')`);
    await policyFits("Pause");
    await b.click("[data-enabled]");
    await check(`document.body.innerText.includes('Active')`);
    await b.click("[data-policy] button");
    await check(`document.body.innerText.includes('Notify')`);
    await wait(400);
    await b.evaluate(
      `Array.from(document.querySelectorAll('[role=option]')).filter(el=>el.getBoundingClientRect().width>0&&el.textContent.includes('Notify')).at(-1).setAttribute('data-test-notify','')`,
    );
    await b.click("[data-test-notify]");
    await check(`document.body.innerText.includes('Pause and show a reassignment notice')`);
    await policyFits("Notify");
    await b.click("[data-pane-back]");
    await client.root(async (c) => {
      await withTicks(await c.get(Workspace, { workspace: project }), "move")!.archiveWorkspace(
        { workspace: target, archived: true },
        c,
      );
    }, ctx);
    await check(`!document.querySelector("[data-policy]")`);
    await wait(15500);
    await check(`!!document.querySelector('[data-archive-notice]')`);
    if (process.env.PI_ROAM_SHOTS) await b.screenshot(join(process.env.PI_ROAM_SHOTS, "archive-notice.png"));
    await b.click("[data-archive-notice] button");
    await check(`document.body.innerText.includes('Restore session for review?')`);
    await b.escape();
    assert.deepEqual(b.errors, []);
  } finally {
    await page.close(ctx);
  }
});
