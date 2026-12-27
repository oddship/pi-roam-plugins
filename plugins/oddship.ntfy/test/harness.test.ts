import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, uuidv7, Workspace } from "@earendil-works/pi-roam/v1";
import { owner, TEST_MODEL_PROVIDER, testHarness, testServer, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-roam/v1/worker";
import { Notifications } from "../contract.ts";

it("routes automatic and approved agent sends, rejects stale edits and protects Secrets", async () => {
	const root = `${import.meta.dirname}/..`;
	const t = await testServer({ plugins: [root, TEST_MODEL_PROVIDER] }, context);
	try {
		const h = await testHarness(t, { plugins: [root] }, context);
		const original = globalThis.fetch;
		try {
			const db = await thingsStore(t.host, context),
				principal = await owner(t, context);
			const workspace = db.pi;
			const rows = await db.placesIn(workspace, context);
			const row = (await Promise.all(rows.map((r) => db.thing(r.thing, context)))).find(
				(r) => r?.kind === Notifications.name,
			);
			assert.ok(row);
			const thing = row.thing;
			const calls: Request[] = [];
			globalThis.fetch = async (url, init) => {
				if (String(url).startsWith("https://example.invalid/")) {
					calls.push(new Request(url, init));
					return new Response("ok");
				}
				return original(url, init);
			};
			await t.host.root(
				async (ctx) => {
					const settings = await ctx.get(Notifications.contract, { workspace, thing });
					const here = await ctx.get(Workspace, { workspace: h.workspace });
					const name = here.info.value.name;
					await settings.save!({ url: "https://example.invalid/test", token: "tk_mock" }, ctx);
					await assert.rejects(async () =>
						settings.save!({ url: "https://example.invalid/test", token: "" }, ctx),
					);
					const session = sessionOf(h.workspace);
					const settle = async () => {
						await until((await h.harness(context)).active, (active) => !active, context);
					};
					const mark = (state: string) =>
						fauxAssistantMessage(
							[
								fauxToolCall("codemode", {
									code: `return await tools.oddship__ntfy__settings__outcome({state:'${state}'})`,
								}),
							],
							{ stopReason: "toolUse" },
						);
					const ask = async (reply = "Success 🎉\nprivate", state = "done") => {
						h.respond([...(state ? [mark(state)] : []), fauxAssistantMessage([fauxText(reply)])]);
						assert.equal((await h.ask("test", context)).status, "done");
						await settle();
					};
					await ask("Deployment is underway.", "");
					await ask("Everything looks good. Would you like anything else?", "");
					await ask("Checking a detail.", "silent");
					assert.equal(calls.length, 0);
					const harness = await h.harness(context);
					h.respond([fauxAssistantMessage([fauxText("Internal summary")])]);
					const sub = await harness.submit(
						undefined,
						{ text: "status", requestId: uuidv7(), author: { kind: "agent", session, name: "Peer" } },
						context,
					);
					await (await harness.durable.submission(sub, context))!.wait(context);
					await settle();
					assert.equal(calls.length, 0);
					await ask();
					assert.equal(calls.length, 1);
					const request = calls[0]!;
					assert.equal(request.headers.get("authorization"), "Bearer tk_mock");
					assert.equal(
						request.headers.get("title"),
						`=?UTF-8?B?${Buffer.from(`Pi · ${name}`).toString("base64")}?=`,
					);
					assert.equal(await request.text(), "Done · Success 🎉");
					assert.equal(request.redirect, "error");
					await settings.disable!(ctx);
					await ask();
					assert.equal(calls.length, 1);
					await settings.save!({ url: "https://example.invalid/test", token: "" }, ctx);
					await ask();
					assert.equal(calls.length, 1);
					await settings.setRule!({ session, muted: false, seconds: 120 }, ctx);
					await ask("Another result");
					assert.equal(calls.length, 1);
					const script = async (code: string) => {
						h.respond([
							fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
							fauxAssistantMessage([fauxText("Done")]),
						]);
						assert.equal((await h.ask("run", context)).status, "done");
						await settle();
						return h.results().at(-1)?.text ?? "";
					};
					assert.match(h.sections().get("ntfy") ?? "", /propose/);
					assert.match(h.sections().get("ntfy") ?? "", /first nonblank/);
					const prefix = "tools.oddship__ntfy__settings__";
					const pending = await script(`return await ${prefix}propose({alias:'deploy'})`);
					assert.match(pending, /pending.*true/s);
					const proposal = settings.destinations!.value.find((r) => r.alias === "deploy");
					assert.ok(proposal?.pending);
					assert.match(proposal.url, /^https:\/\/ntfy.sh\/[a-f0-9]{48}$/);
					assert.equal(calls.length, 1);
					const configure = {
						alias: "deploy",
						url: "https://example.invalid/deploy",
						token: "tk_deploy",
						revision: proposal.revision,
						automatic: false,
						manual: true,
					};
					await settings.configure!(configure, ctx);
					await assert.rejects(async () => settings.configure!(configure, ctx));
					await settings.setRule!({ session, muted: true, seconds: 0 }, ctx);
					const muted = await script(`return await ${prefix}send({alias:'deploy',message:'Muted'})`);
					assert.match(muted, /sent.*false/s);
					assert.equal(calls.length, 1);
					await settings.setRule!({ session, muted: false, seconds: 0 }, ctx);
					const report = await script(
						`return {list:await ${prefix}list({}),ok:await ${prefix}send({alias:'deploy',message:'Ready'}),blocked:await ${prefix}send({alias:'default',message:'Denied'})}`,
					);
					assert.match(report, /sent.*true.*sent.*false/s);
					assert.doesNotMatch(report, /example.invalid|tk_deploy/);
					assert.match(h.sections().get("ntfy") ?? "", /__send/);
					assert.equal(calls.length, 2);
					assert.equal(calls[1]!.url, configure.url);
					assert.equal(calls[1]!.headers.get("authorization"), "Bearer tk_deploy");
					assert.equal(await calls[1]!.text(), "Ready");
					const saved = settings.destinations!.value.find((r) => r.alias === "deploy")!;
					await assert.rejects(async () =>
						settings.configure!(
							{ ...configure, revision: saved.revision, token: "", url: "https://example.invalid/other" },
							ctx,
						),
					);
					await settings.configure!(
						{ ...configure, revision: saved.revision, token: "", automatic: true, manual: false },
						ctx,
					);
					await ask("Please approve the release.", "needs_input");
					assert.equal(calls.length, 4);
					assert.equal(await calls[2]!.text(), "Needs your input · Please approve the release.");
					assert.equal(calls[2]?.headers.has("Authorization") && calls[3]?.headers.has("Authorization"), false);
					assert.equal(
						calls
							.slice(2)
							.find((r) => r.url === configure.url)
							?.headers.get("authorization"),
						"Bearer tk_deploy",
					);
					assert.doesNotMatch(h.sections().get("ntfy") ?? "", /__send/);
				},
				context,
				{ principal },
			);
		} finally {
			globalThis.fetch = original;
			await h.close(context);
		}
	} finally {
		await t.close(context);
	}
});

import { upgrade } from "../server.ts";

it("migrates the single destination without enabling manual sends", () => {
	assert.deepEqual(upgrade({ url: "", key: "" }), []);
	assert.deepEqual(upgrade({ url: "https://example.invalid/old", key: "opaque" }), [
		{
			url: "https://example.invalid/old",
			key: "opaque",
			alias: "default",
			manual: false,
			automatic: true,
			pending: false,
			revision: "initial",
		},
	]);
});
