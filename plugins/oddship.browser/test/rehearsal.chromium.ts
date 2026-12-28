import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { chromium } from "playwright";
import { rehearsalRoute } from "../rehearsal-route.ts";

test("sandboxed Chromium: native private cookie and form POST, expiry and disposable profile", async () => {
	assert.ok(process.getuid?.() && process.geteuid?.(), "Requires an unprivileged disposable Linux user");
	const root = await mkdtemp(join(tmpdir(), "odd-form-"));
	try {
		const context = await chromium.launchPersistentContext(root, {
			channel: "chromium",
			chromiumSandbox: true,
			serviceWorkers: "block",
			acceptDownloads: false,
		});
		try {
			const url = "https://fixture.invalid/";
			const page = context.pages()[0]!;
			const handle = rehearsalRoute();
			let encoded = false;
			await context.route("**/*", async (route) => {
				const req = route.request();
				if (req.method() === "POST") encoded = req.postData() === "sample=A+%2B+B+%26+caf%C3%A9&color=Green";
				await handle(route);
			});
			await page.goto(url);
			const cookies = await context.cookies(url);
			assert.equal(cookies.length, 1);
			const cookie = cookies[0]!;
			assert.ok(
				cookie.name === "__Host-rehearsal" &&
					cookie.secure &&
					cookie.httpOnly &&
					cookie.sameSite === "Strict" &&
					cookie.domain === "fixture.invalid" &&
					cookie.path === "/",
			);
			assert.ok(await page.evaluate(() => document.cookie === ""));
			await page.getByLabel("Sample word").fill("A + B & café");
			await page.getByLabel("Color").selectOption("Green");
			await page.getByRole("button").click();
			assert.ok(encoded);
			assert.equal(page.url(), `${url}submit`);
			assert.equal(await page.title(), "Offline rehearsal complete");
			assert.equal((await context.cookies(url)).length, 0);
			assert.ok(existsSync(join(root, "Default")));
		} finally {
			await context.close();
		}
	} finally {
		await rm(root, { recursive: true, force: true });
	}
	assert.ok(!existsSync(root));
});
