import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as ctx, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ROOT_CONVERSATION as conversation, owner, person, testServer } from "@earendil-works/pi-roam/v1/testing";
import { Display } from "../contract.ts";
import { pluginRoot } from "./plugin-root.ts";

for (const attach of [true, false])
	it(
		`only initiating owner connection gets a single mock challenge and can ${attach ? "attach" : "cancel"}`,
		{ skip: process.getuid?.() !== 0 },
		async (t) => {
			const dir = mkdtempSync("/tmp/ov-");
			t.after(() => rmSync(dir, { recursive: true, force: true }));
			const root = await pluginRoot(t);
			const source = `${root}/mobile.ts`;
			writeFileSync(source, readFileSync(source, "utf8").replace("/opt/oddship-mobile", dir));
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
			for (const file of ["mobile_worker.py", "x11.py", "operator_display.py"]) writeFileSync(`${dir}/${file}`, "");
			writeFileSync(
				`${dir}/mobile.py`,
				`import os,sys,time,json
from pathlib import Path
if json.loads(sys.stdin.readline())!=${scope}:sys.exit(1)
print('pixel-web-0123456789ab','/'.join(['https:', '', 'login.tailscale.com','a','synthetic']),flush=True)
while not Path('${dir}/attach').exists():time.sleep(.01)
print('CHECKING',flush=True)
print('READY',flush=True)
while os.read(3,128):os.write(3,bytes([0,0,0,4,255,216,255,217]))
`,
			);
			for (const principal of [editor, { kind: "worker", session } as const])
				await assert.rejects(
					server.host.root(
						async (c) => (await c.get(Display, { session, conversation })).startMobile({}, c),
						ctx,
						{
							principal,
						},
					),
				);
			const client = await server.client(user, ctx);
			const second = await server.client(user, ctx);
			t.after(async () => {
				await client.close(ctx);
				await second.close(ctx);
			});
			const other = await second.get(Display, { session, conversation }, ctx);
			const remote = await client.get(Display, { session, conversation }, ctx);
			const { id } = await remote.startMobile({}, ctx);
			await assert.rejects(other.startMobile({}, ctx));
			await assert.rejects(other.pollMobile({ id }, ctx));
			await assert.rejects(other.cancelMobile({ id }, ctx));
			async function wait(id: string, phase: string) {
				for (let i = 0; i < 100; i++) {
					const status = await remote.pollMobile({ id }, ctx);
					if (status.phase === phase) return status;
					await new Promise((resolve) => setTimeout(resolve, 20));
				}
				throw new Error("timeout");
			}
			assert.ok((await wait(id, "login")).link?.endsWith("/synthetic"));
			assert.equal((await remote.pollMobile({ id }, ctx)).link, undefined);
			if (attach) {
				writeFileSync(`${dir}/attach`, "");
				const { viewer } = await wait(id, "ready");
				assert.ok(viewer);
				await assert.rejects(other.request({ id: viewer, command: { action: "state" } }, ctx));
				assert.equal((await remote.request({ id: viewer, command: { action: "state" } }, ctx)).frame?.length, 4);
				await remote.request({ id: viewer }, ctx);
			} else await remote.cancelMobile({ id }, ctx);
			await assert.rejects(remote.pollMobile({ id }, ctx));
			other.release();
			remote.release();
		},
	);
