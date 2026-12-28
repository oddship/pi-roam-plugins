import assert from "node:assert/strict";
import { copyFile, mkdtemp, readdir, rm } from "node:fs/promises";
import { test } from "node:test";
import { setTimeout as sleep } from "node:timers/promises";
import { BACKGROUND_CONTEXT as ctx } from "@earendil-works/pi-roam/v1";
import { DESKTOP, openPage, owner, PHONE, targetPath, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { tracker } from "../contract.ts";

test("log and reopen in desktop and mobile layouts", async () => {
	const root = await mkdtemp("/tmp/tracker-test-");
	for (const file of await readdir(".")) if (/\.(tsx?|json|md)$/.test(file)) await copyFile(file, `${root}/${file}`);
	const page = await openPage({ plugins: [root], viewport: DESKTOP, as: owner }, ctx);
	const { server, browser: b, as } = page;
	async function wait(expr) {
		for (let i = 0; i < 100; i++) {
			if (await b.evaluate(`Boolean(${expr})`)) return;
			await sleep(100);
		}
		assert.fail(`${expr}: ${await b.evaluate("document.body.innerText")} ${b.errors}`);
	}
	async function button(label) {
		const expr = `[...document.querySelectorAll('button')].find(el=>el.innerText.trim()===${JSON.stringify(label)})`;
		await wait(expr);
		await b.evaluate(`(${expr}).focus()`);
		await b.enter();
	}
	try {
		const db = await thingsStore(server.host, ctx);
		const thing = await db.make(
			{ workspace: db.pi, kind: tracker.name, name: "Scores", input: {}, by: { kind: "person", person: as.person } },
			ctx,
		);
		const path = targetPath([db.pi], { kind: "thing", workspace: db.pi, thing });
		await page.open(path);
		await button("Log entry");
		await button("Wordle");
		await b.evaluate(
			`document.querySelectorAll('form input').forEach((el,i)=>{const v=['Alex','Wordle','2026-03-01','4','#123 hard'][i];Object.getOwnPropertyDescriptor(HTMLInputElement.prototype,'value').set.call(el,v);el.dispatchEvent(new Event('input',{bubbles:true}))})`,
		);
		await sleep(100);
		await button("Save entry");
		await wait(`document.body.innerText.includes('#123 hard')`);
		await page.open(path);
		await wait(`document.body.innerText.includes('#123 hard')`);
		const rows =
			"date,person,metric,value,detail\n" +
			[3, 5, 4, 2, 4, 3, 5].map((n, i) => `2026-03-0${i + 2},Alex,Wordle,${n},#${124 + i} hard`).join("\n");
		await b.evaluate(
			`document.querySelector('summary').click();const field=document.querySelector('input[type=file]');const transfer=new DataTransfer();transfer.items.add(new File([${JSON.stringify(rows)}],'sample.csv',{type:'text/csv'}));field.files=transfer.files;field.dispatchEvent(new Event('change',{bubbles:true}));true`,
		);
		await button("Import rows");
		await wait(`document.body.innerText.includes('#130 hard')`);
		await b.evaluate(`document.querySelector('summary').click();document.querySelector('input[type=range]').focus()`);
		await b.call("Input.dispatchKeyEvent", { type: "keyDown", key: "ArrowLeft", windowsVirtualKeyCode: 37 });
		await wait(`document.querySelector('input[type=range] + output').innerText.includes('#129 hard')`);
		for (const size of [DESKTOP, PHONE]) {
			await b.size(size);
			await b.colorScheme(size.phone ? "dark" : "light");
			await sleep(450);
			assert.ok(await b.evaluate("document.documentElement.scrollWidth<=innerWidth"));
			await b.screenshot(`/tmp/tracker-${size.width}.png`);
		}
		assert.deepEqual(b.errors, []);
	} finally {
		await page.close(ctx);
		await rm(root, { recursive: true });
	}
});
