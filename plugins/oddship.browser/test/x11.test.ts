import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, ROOT_CONVERSATION, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Display } from "../contract.ts";
import { OwnerDisplay } from "../x11.ts";
import { xInput } from "../x11-input.ts";
import { localServer, pluginRoot } from "./plugin-root.ts";

it("narrows touch, pointer and keyboard messages before the pipe", () => {
	assert.deepEqual(xInput({ action: "mouse", event: "down", x: 10, y: 15, tab: "secret" }), ["mouse", 10, 15, "down"]);
	assert.deepEqual(xInput({ action: "scroll", dx: 0, dy: 80, x: 10, y: 15 }), ["scroll", 10, 15, 0, 80]);
	assert.equal(xInput({ action: "mouse", event: "click", x: 1480, y: 0 }), undefined);
	assert.equal(xInput({ action: "type", text: "\n" }), undefined);
	assert.equal(xInput({ action: "key", key: "Control+c" }), undefined);
	assert.equal(xInput({ action: "evaluate", script: "0" }), undefined);
});

it("binds a one-shot pipe to the operator-selected owner and destroys it on disconnect", async (t) => {
	const server = await testServer({ ...localServer, plugins: [await pluginRoot(t)] }, context);
	t.after(() => server.close(context));
	const user = await owner(server, context);
	const things = await server.host.get(Things, {}, context);
	t.after(() => things.release());
	const made = await makeWorkspace(
		things,
		SessionWorkspace,
		{
			workspace: await things.pi({}, context),
			name: "Display",
			input: { shared: true },
			by: { kind: "person", person: user.person },
		},
		context,
	);
	const session = sessionOf(made.workspace);
	// No inherited grant: even the real owner cannot acquire the display.
	await assert.rejects(
		server.host.root(
			async (ctx) => (await ctx.get(Display, { session, conversation: ROOT_CONVERSATION })).begin({}, ctx),
			context,
			{ principal: user },
		),
	);
	const editor = await person(server, { name: "Editor", in: [session], role: "editor" }, context);
	const worker = { kind: "worker", session } as const;
	const input = new PassThrough(),
		output = new PassThrough();
	const abort = new AbortController();
	const display = new OwnerDisplay(
		{ things, session, conversation: ROOT_CONVERSATION, owner: user.person, disconnected: abort.signal },
		input,
		output,
	);
	t.after(display.close);
	let count = 0;
	input.on("data", (data) => {
		assert.equal(data.toString(), '["state"]\n');
		if (++count === 3) {
			abort.abort();
			return;
		}
		output.write(Buffer.from([0, 0]));
		output.write(Buffer.from([0, 4, 255, 216, 255, 217]));
	});
	const begin = (principal: PiRoamPrincipal) => server.host.root((ctx) => display.begin(ctx), context, { principal });
	for (const actor of [editor, worker]) await assert.rejects(begin(actor));
	assert.equal(count, 0);
	const id = await begin(user);
	const poll = (principal: PiRoamPrincipal, handle: string = id) =>
		server.host.root((ctx) => display.request(ctx, handle, { action: "state" }), context, { principal });
	for (const actor of [editor, worker]) await assert.rejects(poll(actor));
	await assert.rejects(poll(user, "stale"));
	assert.equal((await poll(user)).state?.frame?.length, 4);
	await assert.rejects(poll(user));
	assert.ok(input.destroyed && output.destroyed);
	await assert.rejects(begin(user));
});
