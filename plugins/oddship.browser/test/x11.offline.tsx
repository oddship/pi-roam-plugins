import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync, readlinkSync } from "node:fs";
import { createRequire } from "node:module";
import { it } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	type PiRoamPrincipal,
	sessionOf,
} from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ROOT_CONVERSATION as conversation,
	ids,
	owner,
	person,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import { Display } from "../contract.ts";
import { WithDisplay } from "../web.tsx";
import { pluginRoot } from "./plugin-root.ts";

const { jpegjs } = createRequire(import.meta.url)("../node_modules/playwright-core/lib/utilsBundle.js");
it("owner UI through real Pi remote to isolated graphical Chrome", async (t) => {
	const unit = process.env.TEST_DISPLAY_UNIT!;
	assert.match(unit, /^odd-display-[0-9a-f]{20}\.service$/);
	const server = await testServer({ plugins: [await pluginRoot(t)] }, context);
	t.after(() => server.close(context));
	const user = await owner(server, context);
	const things = await server.host.get(Things, {}, context);
	t.after(() => things.release());
	const session = sessionOf(
		(
			await makeWorkspace(
				things,
				SessionWorkspace,
				{
					workspace: await things.pi({}, context),
					name: "Display",
					input: { shared: true },
					by: { kind: "person", person: user.person },
				},
				context,
			)
		).workspace,
	);
	const editor = await person(server, { name: "Editor", in: [session] }, context);
	const store = await thingsStore(server.host, context);
	process.env.ODDSHIP_DISPLAY_SCOPE = JSON.stringify([editor.person, session, conversation]);
	const start = (principal: PiRoamPrincipal, c = conversation) =>
		server.host.root(async (ctx) => (await ctx.get(Display, { session, conversation: c })).begin({}, ctx), context, {
			principal,
		});
	for (const actor of [editor, user, { kind: "worker", session } as const]) await assert.rejects(start(actor));
	await store.setOwner({ person: editor.person, owner: true }, context);
	await assert.rejects(start(editor, ids.conversation("2")));

	const client = await server.client(editor, context);
	const other = await server.client(editor, context);
	const disconnect = process.env.TEST_DISPLAY_END === "disconnect";
	const ctx = context;
	const remote = await client.get(Display, { session, conversation }, context);
	let green = false,
		blue = false,
		id = "";
	const page = await pageStandIns(
		{
			serve: [
				{
					serve: (host) =>
						host.serve(
							Display,
							() => ({
								startMobile: () => remote.startMobile({}, ctx),
								pollMobile: (args) => remote.pollMobile(args, ctx),
								cancelMobile: (args) => remote.cancelMobile(args, ctx),
								begin: async () => {
									id = (await remote.begin({}, ctx)).id;
									return { id };
								},
								request: async (args) => {
									const result = await remote.request(args, ctx);
									if (result.frame && !green) {
										const { width, height, data } = jpegjs.decode(Buffer.from(result.frame));
										assert.equal(width, 1480);
										assert.equal(height, 1100);
										const offset = (width * 400 + 400) * 4;
										blue ||= data[offset + 2] > 220 && data[offset + 1] < 30;
										green ||= data[offset + 1] > 220 && data[offset + 2] < 30;
									}
									return result;
								},
							}),
							{ admit: () => constant(allow({})) },
						),
				},
			],
		},
		context,
	);
	t.after(() => page.close(context));
	page.render(
		<WithDisplay session={session} conversation={conversation}>
			{(show) =>
				show ? (
					<button type="button" onClick={show}>
						Open
					</button>
				) : null
			}
		</WithDisplay>,
	);
	await page.user.click(await page.screen.findByRole("button", { name: "Open" }));
	await page.user.click(await page.screen.findByRole("button", { name: "View disposable display" }));
	await waitFor(() => assert.ok(blue), { timeout: 5000 });
	await assert.rejects(
		other.root(
			async (ctx) =>
				(await ctx.get(Display, { session, conversation })).request({ id, command: { action: "state" } }, ctx),
			context,
		),
	);
	await assert.rejects(remote.request({ id: "0".repeat(36), command: { action: "state" } }, ctx));
	const surface = await page.screen.findByRole("application");
	surface.getBoundingClientRect = () => new DOMRect(0, 0, 1480, 1100);
	fireEvent.pointerDown(surface, { clientX: 400, clientY: 400 });
	fireEvent.pointerUp(surface, { clientX: 400, clientY: 400 });
	for (const key of "OK7") fireEvent.keyDown(surface, { key });
	await waitFor(() => assert.ok(green), { timeout: 5000 });
	const dir = readdirSync("/tmp").find((p) => p.startsWith("systemd-private-") && p.includes(`-${unit}-`));
	assert.ok(dir);
	const tmp = `/tmp/${dir}/tmp`;
	const paths = [
		`/sys/fs/cgroup/system.slice/${unit}`,
		`/tmp/${dir}`,
		...readdirSync(tmp)
			.map((name) => `${tmp}/${name}/profile`)
			.filter((p) => existsSync(p)),
	];
	assert.equal(paths.length, 3);
	assert.ok(paths.every((p) => existsSync(p)));
	const pids = readFileSync(`${paths[0]}/cgroup.procs`, "utf8").trim().split("\n");
	const renderer = pids.find((pid) => {
		try {
			return readFileSync(`/proc/${pid}/cmdline`, "utf8").includes("--type=renderer");
		} catch {
			return false;
		}
	});
	assert.ok(renderer);
	const status = readFileSync(`/proc/${renderer}/status`, "utf8");
	assert.match(status, /^Uid:\s+[1-9]\d+/m);
	assert.match(status, /^NoNewPrivs:\s+1$/m);
	assert.match(status, /^Seccomp:\s+2$/m);
	assert.notEqual(readlinkSync(`/proc/${renderer}/ns/net`), readlinkSync("/proc/self/ns/net"));
	if (disconnect) await client.close(context);
	else await store.setOwner({ person: editor.person, owner: false }, context);
	await assert.rejects(remote.request({ id, command: { action: "state" } }, ctx));
	await page.screen.findByText("Display ended or unavailable.");
	for (let n = 0; n < 80 && paths.some((p) => existsSync(p)); n++) await delay(100);
	assert.ok(!paths.some((p) => existsSync(p)));
	if (!disconnect) await store.setOwner({ person: editor.person, owner: true }, context);
	await assert.rejects(start(editor));
	assert.deepEqual(page.errors, []);
	assert.deepEqual(server.errors, []);
});
