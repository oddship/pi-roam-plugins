import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdtemp, readdir, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/pi-roam/v1";
import { makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ROOT_CONVERSATION as conversation,
	owner,
	person,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { Browser } from "../contract.ts";
import { localSite, privateOrigin as origin } from "../private-policy.ts";
import { pluginRoot } from "./plugin-root.ts";

test("real owner RPC: loss of ownership revokes a live Chrome lease even if session access remains", async (t) => {
	assert.ok(localSite);
	const root = await pluginRoot(t);
	const dir = await mkdtemp("/tmp/odd-site-test-");
	t.after(() => rm(dir, { recursive: true, force: true }));
	for (const name of await readdir(root))
		if (name.endsWith(".ts") || name === "package.json") await copyFile(join(root, name), join(dir, name));
	await symlink("/opt/oddship-browser/node_modules", join(dir, "node_modules"));
	await chmod(dir, 0o755);
	// Redirect only the isolated test server's runtime to the disposable read-only checkout.
	const file = join(root, "sandbox.ts");
	const original = await readFile(file, "utf8");
	assert.ok(
		original.includes('const runtime = "/opt/oddship-browser";') &&
			original.includes("const args = service(graphical, mode);"),
	);
	await writeFile(
		file,
		original
			.replace('const runtime = "/opt/oddship-browser";', `const runtime = "${dir}";`)
			.replace(
				"const args = service(graphical, mode);",
				`if(mode!=="site" && mode!=="synthetic-broker")throw new Error();const args=service(false,mode).map(arg=>arg.startsWith(runtime+"/")?arg.replace(runtime+"/","/tmp/odd-run/"):arg);args.unshift("--property=BindReadOnlyPaths=${dir}:/tmp/odd-run");process.getBuiltinModule("node:fs").appendFileSync("${root}/units",args.find(x=>x.startsWith("--unit=")).slice(7)+".service\\n");`,
			),
	);
	for (const name of ["enabled", "site-v2"]) await writeFile(join(dir, name), "");
	await copyFile("/opt/oddship-browser/node", join(dir, "node"));
	const server = await testServer({ plugins: [root] }, context);
	t.after(() => server.close(context));
	const user = await owner(server, context),
		things = await server.host.get(Things, {}, context);
	t.after(() => things.release());
	const session = sessionOf(
		(
			await makeWorkspace(
				things,
				SessionWorkspace,
				{
					workspace: await things.pi({}, context),
					name: "Site",
					input: { shared: true },
					by: { kind: "person", person: user.person },
				},
				context,
			)
		).workspace,
	);
	const principal = await person(server, { name: "Synthetic", in: [session] }, context);
	const store = await thingsStore(server.host, context);
	const change = (owner: boolean) => store.setOwner({ person: principal.person, owner }, context);
	await change(true);
	const { id } = await server.host.root(
		async (ctx) => (await ctx.get(Browser, { session })).beginSite({ conversation, origin }, ctx),
		context,
		{ principal },
	);
	const poll = (as = principal) =>
		server.host.root(
			async (ctx) =>
				(await ctx.get(Browser, { session })).privateInput(
					{ conversation, id, site: origin, command: { action: "state" } },
					ctx,
				),
			context,
			{ principal: as },
		);
	await assert.rejects(poll(user), /unavailable or expired/);
	assert.deepEqual(JSON.parse((await poll()).reply).state.tabs, []);
	const units = (await readFile(join(root, "units"), "utf8")).trim().split("\n");
	assert.equal(units.length, 2);
	for (const unit of units) assert.match(unit, /^odd-browser-[0-9a-f]{20}\.service$/);
	const paths = (await readdir("/tmp"))
		.filter((p) => p.startsWith("systemd-private-") && units.some((u) => p.includes(`-${u}-`)))
		.map((p) => join("/tmp", p));
	assert.equal(paths.length, 2);
	const homes = (
		await Promise.all(
			paths.map(async (p) =>
				(
					await readdir(join(p, "tmp"))
				)
					.filter((name) => name.startsWith("odd-browser-"))
					.map((name) => join(p, "tmp", name, "profile")),
			),
		)
	).flat();
	assert.equal(homes.length, 1);
	const tracked = [...homes, ...paths, ...units.map((u) => join("/sys/fs/cgroup/system.slice", u))];
	assert.ok(tracked.every((p) => existsSync(p)));
	await change(false);
	await assert.rejects(poll(), /permission/);
	for (let i = 0; i < 80 && tracked.some((p) => existsSync(p)); i++) await delay(100);
	assert.ok(!tracked.some((p) => existsSync(p)));
	await change(true);
	await assert.rejects(poll(), /unavailable or expired/);
});
