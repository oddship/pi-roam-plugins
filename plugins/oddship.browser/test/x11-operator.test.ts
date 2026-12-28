import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import { once } from "node:events";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ROOT_CONVERSATION as conversation, owner, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Display } from "../contract.ts";
import { pluginRoot } from "./plugin-root.ts";

it(
	"live owner hold consumes only the scoped operator socket; end closes the transport",
	{ skip: process.getuid?.() !== 0 },
	async (t) => {
		const dir = mkdtempSync("/tmp/ov-");
		t.after(() => rmSync(dir, { recursive: true, force: true }));
		const root = await pluginRoot(t);
		const source = `${root}/x11-operator.ts`;
		writeFileSync(source, readFileSync(source, "utf8").replace("/run/oddship-display-", `${dir}/`));
		const server = await testServer({ plugins: [root] }, ctx);
		t.after(() => server.close(ctx));
		const user = await owner(server, ctx);
		const things = await server.host.get(Things, {}, ctx);
		t.after(() => things.release());
		const session = sessionOf(
			(
				await makeWorkspace(
					things,
					SessionWorkspace,
					{
						workspace: await things.pi({}, ctx),
						name: "Viewer",
						input: { shared: true },
						by: { kind: "person", person: user.person },
					},
					ctx,
				)
			).workspace,
		);
		const editor = await person(server, { name: "Editor", in: [session], role: "editor" }, ctx);
		const scope = JSON.stringify([user.person, session, conversation]);
		const base = `${dir}/${createHash("sha256").update(scope).digest("hex")}`;
		mkdirSync(base, 0o700);
		let packets = 0;
		const socket = createServer((s) =>
			s.on("data", (data) => {
				assert.equal(data.toString(), '["state"]\n');
				packets++;
				s.write(Buffer.from([0, 0, 0, 4, 255, 216, 255, 217]));
			}),
		);
		socket.listen(`${base}/view`);
		await once(socket, "listening");
		t.after(() => {
			socket.close();
		});
		chmodSync(`${base}/view`, 0o600);
		for (const principal of [editor, { kind: "worker", session } as const])
			await assert.rejects(
				server.host.root(async (c) => (await c.get(Display, { session, conversation })).begin({}, c), ctx, {
					principal,
				}),
			);
		const client = await server.client(user, ctx);
		const remote = await client.get(Display, { session, conversation }, ctx);
		assert.equal(packets, 0);
		const connected = once(socket, "connection");
		const { id } = await remote.begin({}, ctx);
		const [peer] = await connected;
		const ended = once(peer, "end");
		assert.equal((await remote.request({ id, command: { action: "state" } }, ctx)).frame?.length, 4);
		assert.equal(packets, 2);
		await remote.request({ id }, ctx);
		await ended;
		await assert.rejects(remote.begin({}, ctx));
		remote.release();
		await client.close(ctx);
	},
);
