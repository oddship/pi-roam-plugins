import assert from "node:assert/strict";
import { it } from "node:test";
import { firstLine, publish, topic } from "../push.ts";

it("rejects insecure, credential-bearing and ambiguous URLs", () => {
	for (const url of [
		"http://example.org/topic",
		"https://user:pass@example.org/topic",
		"https://example.org/",
		"https://example.org/topic?auth=x",
		"https://example.org/topic#part",
	])
		assert.throws(() => topic(url));
});
it("limits Unicode safely and omits blank previews", () => {
	assert.equal(firstLine("\r\n Done\r\nprivate"), "Done");
	assert.equal(firstLine("  "), "");
	assert.equal(firstLine("🎉".repeat(1100)), "🎉".repeat(1000));
});
it("rejects failed posts without including response contents", async () => {
	await assert.rejects(
		publish(
			"https://example.org/topic",
			"dummy",
			"Title",
			"Hello",
			async () => new Response("private", { status: 403 }),
		),
		{ message: "ntfy HTTP 403" },
	);
});

import { generateTopic } from "../generate.ts";

it("generates random topics without changing servers", () => {
	const first = generateTopic("");
	assert.match(first, /^https:\/\/ntfy\.sh\/[0-9a-f]{48}$/);
	assert.notEqual(first, generateTopic(""));
	for (const path of ["/base/", "/base/old"])
		assert.match(generateTopic(`https://host:8443${path}`), /^https:\/\/host:8443\/base\/[0-9a-f]{48}$/);
	assert.throws(() => generateTopic("http://host/"));
});

import { notificationTitle, preview, sessionLink } from "../push.ts";

it("uses a stable session arrival link under relay paths and rejects unsafe addresses", async () => {
	const link = sessionLink("https://example.org/pi/org/server/", "session-1");
	assert.equal(link, "https://example.org/pi/org/server/at/w/session-1");
	for (const base of [
		"http://example.org",
		"https://localhost",
		"https://example.org/?token=x",
		"https://abc@example.org",
		undefined,
	])
		assert.equal(sessionLink(base, "session-1"), undefined);
	await publish(
		"https://example.invalid/topic",
		"",
		"Session",
		"**All good**",
		async (url, init) => {
			const req = new Request(url, init);
			assert.equal(req.headers.get("Click"), link);
			assert.equal(await req.text(), "All good");
			return new Response("ok");
		},
		{ link },
	);
});
it("uses concise distinct titles and plain first-line previews", () => {
	assert.equal(notificationTitle("Deploy", true), "Pi alert · Deploy");
	assert.equal(notificationTitle("Deploy", false), "Pi · Deploy");
	assert.ok(notificationTitle("Word ".repeat(60), false).endsWith("…"));
	assert.equal(preview("## **Ready**: [build](https://example.invalid) `passed`\nprivate"), "Ready: build passed");
	assert.equal(Array.from(preview("🎉".repeat(300))).length, 210);
});
