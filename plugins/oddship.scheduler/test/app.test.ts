import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as wait } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import {
  BROWSER_SKIP,
  DESKTOP,
  PHONE,
  openPage,
  owner,
  testHarness,
  TEST_MODEL_PROVIDER,
} from "@earendil-works/pi-roam/v1/testing";
import { AgentJobs } from "../agent.ts";
import { Schedules } from "../contract.ts";

const folder = fileURLToPath(new URL("../", import.meta.url));
test(
  "Scheduler is listed, drills into both creators and confirms destructive actions",
  { skip: BROWSER_SKIP || process.platform === "win32" },
  async () => {
    const page = await openPage(
      { as: owner, plugins: [folder, TEST_MODEL_PROVIDER], viewport: DESKTOP },
      ctx,
    );
    const b = page.browser;
    const check = async (expression: string) => {
      for (let i = 0; i < 80; i++) {
        if (await b.evaluate(expression)) return;
        await wait(100);
      }
      assert.fail(`${expression}: ${await b.text("body")} ${b.errors.join("; ")}`);
    };
    const shot = async (name: string) => {
      if (process.env.PI_ROAM_SHOTS) await b.screenshot(join(process.env.PI_ROAM_SHOTS, `${name}.png`));
    };
    try {
      const h = await testHarness(page.server, { plugins: [folder] }, ctx);
      try {
        const dir = join(page.server.dataDir, "oddship.scheduler", "probes");
        mkdirSync(dir, { recursive: true });
        writeFileSync(join(dir, "clear"), "#!/bin/sh\nexit 3\n", { mode: 0o700 });
        await h.host.root(
          async (c) =>
            (await c.get(AgentJobs, {})).schedule(
              { minutes: 60, text: "Review pending changes", probe: "clear", call: "agent" },
              c,
            ),
          ctx,
        );
        const client = await page.server.client(page.as, ctx);
        await client.root(
          async (c) =>
            (await c.get(Schedules, {})).add(
              {
                session: h.session,
                minutes: 30,
                text: `Inspect the batch ${"a".repeat(180)}`,
                probe: "clear",
              },
              c,
            ),
          ctx,
        );
        await page.open("/?app=pi.chrome.plugins");
        await check(`!!document.querySelector('[data-chrome-plugins]')`);
        for (const type of ["keyDown", "keyUp"])
          await b.call("Input.dispatchKeyEvent", {
            type,
            modifiers: 2,
            key: "k",
            code: "KeyK",
            windowsVirtualKeyCode: 75,
          });
        await check(`!!document.querySelector('[data-command-menu]')`);
        await b.type("[data-command-menu] input", "Switch app");
        await check(`!!document.querySelector('[data-command-row^="Switch app"]')`);
        await b.click('[data-command-row^="Switch app"]');
        await check(`!!document.querySelector('[data-command-row="Scheduler"]')`);
        await b.click('[data-command-row="Scheduler"]');
        await check(`document.querySelectorAll('[data-job]').length===2`);
        assert.match(await b.text("[data-schedules]"), /Personal/);
        assert.match(await b.text("[data-schedules]"), /Agent/);
        await shot("desktop");
        await b.evaluate(
          `Array.from(document.querySelectorAll('[data-job]')).find(el=>el.textContent.includes('Review pending changes')).focus()`,
        );
        await b.enter();
        await check(`document.querySelector('[data-run]')!==null`);
        assert.ok(!(await b.text("[data-schedules]")).includes(h.session));
        await b.click("[data-technical]");
        await check(`document.body.innerText.includes('${h.session}')`);
        await b.click("[data-technical]");
        await b.click("[data-run]");
        await check(`document.body.innerText.includes('quiet')`);
        await b.click("[data-enabled]");
        await check(`document.body.innerText.includes('Paused')`);
        await shot("detail");
        await b.click("[data-delete]");
        await check(`document.body.innerText.includes('Delete schedule?')`);
        const review = await b.text("[data-delete-review]");
        assert.ok(
          review.includes("Review pending changes") &&
            review.includes(h.session) &&
            review.includes("Schedule ID:"),
        );
        await wait(300);
        await shot("delete-review");
        await b.escape();
        await check(`!document.body.innerText.includes('Delete schedule?')`);
        await check(`document.activeElement?.hasAttribute('data-delete')`);
        await b.click("[data-enabled]");
        await check(`document.body.innerText.includes('Active')`);
        await b.click("[data-back]");
        await check(`document.querySelectorAll('[data-job]').length===2`);
        await check(`document.activeElement?.hasAttribute('data-job')`);
        await b.colorScheme("dark");
        await b.size(PHONE);
        await wait(500);
        await shot("phone");
        await b.evaluate(
          `Array.from(document.querySelectorAll('[data-job]')).find(el=>el.textContent.includes('Inspect the batch')).click()`,
        );
        await check(`!!document.querySelector('[data-delete]')`);
        await b.click("[data-delete]");
        await check(`document.querySelector('[data-delete-review]')?.textContent.includes('a'.repeat(180))`);
        await wait(300);
        await shot("long-delete");
        await check(
          `Array.from(document.querySelectorAll('button')).some(el=>el.innerText==='Delete'&&el.getBoundingClientRect().bottom<=innerHeight)`,
        );
        await b.escape();
        await b.click("[data-back]");
        await check(`!!document.querySelector('[data-job]')`);
        for (const width of [390, 320]) {
          await b.size({ ...PHONE, width });
          await wait(200);
          assert.equal(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth`), true);
        }
        await b.evaluate(
          `Array.from(document.querySelectorAll('[data-job]')).find(el=>el.textContent.includes('Review pending changes')).setAttribute('data-agent-row','')`,
        );
        const first = await b.box("[data-agent-row]");
        await b.call("Input.dispatchTouchEvent", {
          type: "touchStart",
          touchPoints: [{ x: first.x + 24, y: first.y + 24 }],
        });
        await b.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
        await check(`document.querySelector('[data-delete]')!==null`);
        await b.click("[data-delete]");
        await check(`document.body.innerText.includes('Delete schedule?')`);
        await b.evaluate(
          `Array.from(document.querySelectorAll('button')).find(el=>el.innerText==='Delete').click()`,
        );
        await check(`document.querySelectorAll('[data-job]').length===1`);
        await b.click("[data-job]");
        await check(`!!document.querySelector('[data-delete]')`);
        await shot("narrow");
        assert.equal(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth`), true);
        await b.click("[data-back]");
        await check(`!!document.querySelector('[data-create]')`);
        await b.click("[data-create]");
        await check(`!!document.querySelector('[data-session-choice="${h.session}"]')`);
        await shot("picker");
        await b.type("[data-search-sessions]", "not-in-list");
        await check(`document.body.innerText.includes('No matching recent sessions')`);
        await b.click("[data-manual]");
        await check(`!!document.querySelector('[name=session]')`);
        await b.type("[name=session]", h.session);
        await b.evaluate(
          `Array.from(document.querySelectorAll('button')).find(el=>el.innerText==='Use this ID').click()`,
        );
        await check(`document.body.innerText.includes('Change session')`);
        await b.evaluate(
          `Array.from(document.querySelectorAll('button')).find(el=>el.innerText==='Change session').click()`,
        );
        await check(`!!document.querySelector('[data-session-choice="${h.session}"]')`);
        await b.type("[data-search-sessions]", h.session.slice(-6));
        await b.click("[data-session-choice]");
        await b.type("[name=text]", "Create a reminder");
        await b.type("[name=probe]", "clear");
        await check(`document.querySelector('[data-preview]')?.textContent.includes('Upcoming runs')`);
        await b.enter();
        await check(`document.querySelectorAll('[data-job]').length===2`);
        await client.root(async (c) => {
          const personal = await c.get(Schedules, {});
          for (let n = 0; n < 8; n++)
            await personal.add(
              { session: h.session, text: "Check changes", minutes: 15 + n, probe: "clear" },
              c,
            );
        }, ctx);
        await b.size({ width: 360, height: 750, phone: false });
        await b.reload();
        await check(`document.querySelectorAll('[data-job]').length===10`);
        await b.call("Emulation.setPageScaleFactor", { pageScaleFactor: 1.5 });
        await wait(200);
        assert.equal(await b.evaluate(`document.documentElement.scrollWidth<=innerWidth`), true);
        await b.call("Emulation.setPageScaleFactor", { pageScaleFactor: 1 });
        await client.root(async (c) => {
          const personal = await c.get(Schedules, {});
          for (const { id } of await personal.list({}, c)) await personal.remove({ id }, c);
        }, ctx);
        await b.reload();
        await check(`document.body.innerText.includes('No schedules in sessions you can manage')`);
        assert.deepEqual(b.errors, []);
      } finally {
        await h.close(ctx);
      }
    } finally {
      await page.close(ctx);
    }
  },
);
