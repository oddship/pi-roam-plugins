import { test } from "node:test";
import assert from "node:assert/strict";
import { fileURLToPath } from "node:url";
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
import { Schedules } from "../contract.ts";

const folder = fileURLToPath(new URL("../", import.meta.url));
test(
  "personal timing choices, previews, saved calendar and session destination",
  { skip: BROWSER_SKIP },
  async () => {
    const page = await openPage(
      { as: owner, plugins: [folder, TEST_MODEL_PROVIDER], viewport: DESKTOP },
      ctx,
    );
    const b = page.browser;
    async function check(expr: string) {
      for (let i = 0; i < 120; i++) {
        if (await b.evaluate(expr)) return;
        await wait(100);
      }
      assert.fail(`${expr}: ${await b.text("body")} ${b.errors.join("; ")}`);
    }
    async function pick(row: string, value: string) {
      const button = `[data-${row}] button`;
      await b.evaluate(`document.querySelector('${button}').scrollIntoView({block: "center"})`);
      await b.click(button);
      const option = `Array.from(document.querySelectorAll('[role=option],[role=menuitemradio]')).find(el=>el.textContent.includes('${value}'))`;
      await check(`!!${option}`);
      await b.evaluate(`${option}.click()`);
      await check(`document.querySelector('${button}')?.textContent.includes('${value}')`);
      await wait(300);
      assert.deepEqual(
        await b.evaluate(
          `Array.from(document.querySelectorAll('${button},${button} *')).filter(el=>el.textContent&&el.clientWidth>0&&el.scrollWidth>el.clientWidth+1&&['hidden','clip','auto'].includes(getComputedStyle(el).overflowX)).map(el=>el.textContent)`,
        ),
        [],
      );
    }
    async function fill(name: string, value: string) {
      await b.evaluate(
        `(() => {const el=document.querySelector('[name=${name}]');Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,${JSON.stringify(value)});el.dispatchEvent(new Event('input',{bubbles:true}))})()`,
      );
    }
    try {
      const harness = await testHarness(page.server, { plugins: [folder] }, ctx);
      try {
        await page.open("/?app=oddship.scheduler.app");
        await check(`!!document.querySelector('[data-create]')`);
        await b.click("[data-create]");
        const session = `[data-session-choice="${harness.session}"]`;
        await check(`!!document.querySelector('${session}')`);

        await b.type("[name=name]", "Morning report");
        await b.type("[name=text]", "Prepare the report");
        await b.size({ ...PHONE, width: 320 });
        await b.colorScheme("dark");
        await wait(400);
        await pick("busy", "Coalesce");
        await pick("timing", "Once");
        await fill("at", "2001-01-01T09:00");
        await check(`document.querySelector('[data-preview]').textContent.includes('future')`);
        await pick("timing", "Wait");
        await check(
          `document.querySelector('[name=until]') && document.querySelector('[name=probe]').required && document.querySelector('form button[type=submit]').disabled`,
        );
        await pick("timing", "Calendar");
        await fill("zone", "No/Such");
        await check(`document.querySelector('[data-preview]').textContent.includes('IANA')`);
        await b.evaluate(`document.querySelector('${session}').click()`);
        await pick("timing", "Interval");
        await check(`document.querySelectorAll('[data-preview] span').length===3`);
        await pick("timing", "Once");
        await fill("at", "2099-01-01T09:00");
        await check(`document.querySelectorAll('[data-preview] span').length===1`);
        await pick("timing", "Calendar");
        await fill("zone", "Europe/Berlin");
        await check(`document.querySelectorAll('[data-preview] span').length===3`);
        await b.evaluate(
          `(() => {const submit=document.querySelector('form button[type=submit]');submit.click();submit.click()})()`,
        );
        await check(`document.querySelector('[data-job]')?.textContent.includes('Morning report')`);
        const client = await page.server.client(page.as, ctx);
        const rows = await client.root(async (c) => (await c.get(Schedules, {})).list({}, c), ctx);
        assert.equal(rows.length, 1);
        const [s] = rows;
        assert.equal(s.name, "Morning report");
        assert.equal(s.minutes, 1);
        assert.equal(s.cron, "0 9 * * 1-5");
        assert.equal(s.zone, "Europe/Berlin");
        assert.equal(s.whenBusy, "coalesce");
        assert.equal(s.at, undefined);
        assert.equal(s.until, undefined);
        await b.click("[data-job]");
        await check(
          `document.querySelector('[data-open-session]')?.closest('a')?.href.includes('${harness.session}')`,
        );
        await b.click("[data-back]");
        await check(`document.activeElement?.hasAttribute('data-job')`);
      } finally {
        await harness.close(ctx);
      }
    } finally {
      await page.close(ctx);
    }
  },
);
