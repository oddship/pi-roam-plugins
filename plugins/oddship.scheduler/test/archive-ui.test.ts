import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { setTimeout as wait } from "node:timers/promises";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as ctx, Workspace, withTicks } from "@earendil-works/pi-roam/v1";
import { Things, makeWorkspace } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, PHONE, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { Schedules, ArchiveActions } from "../contract.ts";
const folder = fileURLToPath(new URL("../", import.meta.url));

test(
  "archived personal cleanup reviews exact task, cancels, then deletes only that job",
  { skip: BROWSER_SKIP },
  async () => {
    const page = await openPage({ as: owner, plugins: [folder], viewport: { ...PHONE, width: 320 } }, ctx);
    const { browser: b, server } = page;
    try {
      const { pi, session } = await server.host.root(async (c) => {
        const things = await c.get(Things, {});
        const pi = await things.pi({}, c);
        const session = (
          await makeWorkspace(
            things,
            SessionWorkspace,
            {
              workspace: pi,
              name: "Example session",
              input: {},
              by: { kind: "person", person: page.as.person },
            },
            c,
          )
        ).workspace;
        return { pi, session };
      }, ctx);
      const client = await server.client(page.as, ctx);
      const task = "Review the synthetic queue";
      const job = await client.root(async (c) => {
        const personal = await c.get(Schedules, {});
        await personal.add({ session, minutes: 60, text: task, probe: "" }, c);
        const [job] = await personal.list({}, c);
        await personal.enable({ id: job.id, enabled: false }, c);
        await withTicks(await c.get(Workspace, { workspace: pi }), "move")!.archiveWorkspace(
          { workspace: session, archived: true },
          c,
        );
        return job;
      }, ctx);
      const notices = () => client.root(async (c) => (await c.get(ArchiveActions, {})).notices({}, c), ctx);
      for (let i = 0; i < 144 && !(await notices()).length; i++) await wait(500);
      assert.equal((await notices()).length, 1);
      const check = async (expression: string) => {
        for (let i = 0; i < 75; i++) {
          if (await b.evaluate(expression)) return;
          await wait(100);
        }
        assert.fail(`${expression}: ${await b.text("body")} ${b.errors.join("; ")}`);
      };
      await page.open("/?app=oddship.scheduler.app");
      await check(`!!document.querySelector('[data-remove-archived]')`);
      await b.click("[data-remove-archived]");
      await check(`document.body.innerText.includes('Delete archived schedule?')`);
      const review = await b.text("[data-archived-review]");
      for (const text of [session, task, job.id]) assert.ok(review.includes(text));
      await wait(250);
      if (process.env.PI_ROAM_SHOTS)
        await b.screenshot(join(process.env.PI_ROAM_SHOTS, "archive-cleanup-320.png"));
      assert.equal(await b.evaluate("document.documentElement.scrollWidth<=innerWidth"), true);
      await b.escape();
      await check(`document.activeElement?.hasAttribute('data-remove-archived')`);
      assert.equal((await notices()).length, 1);
      await b.click("[data-remove-archived]");
      await check(`document.body.innerText.includes('Delete archived schedule?')`);
      await b.evaluate(
        `Array.from(document.querySelectorAll('button')).find(el=>el.innerText==='Delete').click()`,
      );
      await check(`!document.querySelector('[data-remove-archived]')`);
      assert.deepEqual(await notices(), []);
      await server.host.root(
        async (c) =>
          assert.deepEqual(await (await c.get(Things, {})).archivedOf({ workspaces: [session] }, c), [
            { workspace: session, archived: true },
          ]),
        ctx,
      );
      assert.deepEqual(b.errors, []);
    } finally {
      await page.close(ctx);
    }
  },
);
