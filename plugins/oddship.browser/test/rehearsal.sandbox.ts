// Opt-in only on a reviewed disposable host with a matching immutable worker.
import assert from "node:assert/strict";
import { lstat, readdir } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, type PiRoamPrincipal, sessionOf } from "@earendil-works/pi-roam/v1";
import { Project } from "@earendil-works/pi-roam/v1/coding";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { owner, person, ROOT_CONVERSATION, testServer } from "@earendil-works/pi-roam/v1/testing";
import { browserScope, handoffOwner } from "../access.ts";
import { Handoffs } from "../handoff.ts";
import { decoder, type Response, type WebQuery } from "../pipe.ts";
import type { Command } from "../protocol.ts";
import { startRehearsal } from "../sandbox.ts";
import { localServer, pluginRoot } from "./plugin-root.ts";

async function present(path: string) {
	try {
		return (await lstat(path)).isDirectory();
	} catch (error) {
		if ((error as NodeJS.ErrnoException).code === "ENOENT") return false;
		throw error;
	}
}

test("owner-only private worker: native submission, denial during lease and PrivateTmp teardown", async (t) => {
	const server = await testServer({ ...localServer, plugins: [await pluginRoot(t)] }, context);
	t.after(() => server.close(context));
	const user = await owner(server, context);
	const by = { kind: "person", person: user.person } as const;
	const things = await server.host.get(Things, {}, context);
	t.after(() => things.release());
	const project = await makeWorkspace(
		things,
		Project,
		{ workspace: await things.pi({}, context), name: "Synthetic", input: { folder: server.home }, by },
		context,
	);
	const session = sessionOf(
		(
			await makeWorkspace(
				things,
				SessionWorkspace,
				{ workspace: project.workspace, name: "Form", input: { shared: true }, by },
				context,
			)
		).workspace,
	);
	const editor = await person(server, { name: "Synthetic editor", in: [session], role: "editor" }, context);
	const worker = { kind: "worker", session } as const;
	let unit = "",
		submitted = false,
		web = false;
	const leases = new Handoffs(() => {
		const transport = startRehearsal();
		unit = transport.unit;
		// Observe only the fixed success marker before the server strips tab metadata.
		transport.stdout.on(
			"data",
			decoder<Response | WebQuery>((packet) => {
				if ("fetchUrl" in packet) web = true;
				else if (
					packet.reply?.state?.tabs.some(
						(tab) => tab.url === "https://fixture.invalid/submit" && tab.title === "Offline rehearsal complete",
					)
				)
					submitted = true;
			}),
		);
		return transport;
	});
	t.after(() => leases.close());
	const scope = (principal: PiRoamPrincipal) =>
		server.host.root((ctx) => browserScope(things, session, ROOT_CONVERSATION, ctx), context, { principal });
	const identity = (principal: PiRoamPrincipal) => server.host.root(handoffOwner, context, { principal });
	const access = await scope(user);
	assert.deepEqual(await scope(editor), access);
	const id = await leases.begin(await identity(user), access);
	const run = async (principal: PiRoamPrincipal, command?: Command) => {
		const current = await scope(principal);
		return leases.run(await identity(principal), current, id, command);
	};
	// Only inspect this test's server-generated unit, never a path from Chrome.
	assert.match(unit, /^odd-browser-[0-9a-f]{20}\.service$/);
	const roots = (await readdir("/tmp")).filter(
		(name) => name.startsWith("systemd-private-") && name.includes(`-${unit}-`),
	);
	assert.equal(roots.length, 1, "expected a systemd PrivateTmp backing directory");
	const root = join("/tmp", roots[0]!);
	const tmp = join(root, "tmp");
	const homes = (await readdir(tmp, { withFileTypes: true })).filter(
		(entry) => entry.isDirectory() && /^odd-browser-\w{6}$/.test(entry.name),
	);
	assert.equal(homes.length, 1);
	const profile = join(tmp, homes[0]!.name, "profile");
	assert.ok(await present(profile));
	const group = join("/sys/fs/cgroup/system.slice", unit);
	assert.ok(await present(group));
	const poll = { action: "state" } as const;
	for (const actor of [editor, worker]) {
		for (const command of [poll, { action: "type", text: "blocked" } as const, undefined])
			await assert.rejects(run(actor, command), /permission to message/);
	}
	await assert.rejects(leases.run(editor.person, access, id, poll), /Unavailable/);
	await run(user, { action: "key", key: "Tab" });
	await run(user, { action: "type", text: "A + B" });
	await run(user, { action: "key", key: "Enter" });
	const deadline = Date.now() + 15000;
	while (!submitted && Date.now() < deadline) {
		const { state } = await run(user, poll);
		assert.deepEqual(state?.tabs, []);
		assert.equal(state?.web, false);
		await delay(100);
	}
	assert.ok(submitted, "missing accepted cookie-bound POST");
	assert.ok(!web);
	await run(user);
	await assert.rejects(run(user, poll), /Unavailable/);
	const end = Date.now() + 15000;
	while (Date.now() < end && ((await present(root)) || (await present(group)))) await delay(100);
	assert.ok(!(await present(group)), "worker cgroup remained");
	assert.ok(!(await present(root)), "PrivateTmp remained");
	assert.ok(!(await present(profile)), "Chrome profile remained");
});
