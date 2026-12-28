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
import type { Command } from "../protocol.ts";
import { pluginRoot } from "./plugin-root.ts";

test("real owner CONNECT RPC: public HTTPS, input and owner revocation", async (t) => {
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
				`if(mode!=="browse" && mode!=="connect-broker")throw new Error();const args=service(false,mode).map(arg=>arg.startsWith(runtime+"/")?arg.replace(runtime+"/","/tmp/odd-run/"):arg);args.unshift("--property=BindReadOnlyPaths=${dir}:/tmp/odd-run");process.getBuiltinModule("node:fs").appendFileSync("${root}/units",args.find(x=>x.startsWith("--unit=")).slice(7)+".service\\n");`,
			),
	);
	for (const name of ["enabled", "connect-v1", "web-v2"]) await writeFile(join(dir, name), "");
	await copyFile("/opt/oddship-browser/node", join(dir, "node"));
	await copyFile("/opt/oddship-browser/example-filter", join(dir, "example-filter"));
	// Only in the disposable worker: exercise native script, cookie and form
	// behavior without sending any synthetic input to a public service.
	const worker = join(dir, "browse-worker.ts");
	const source = await readFile(worker, "utf8");
	const before = "const cdp = await context.newCDPSession(page);";
	assert.ok(source.includes(before));
	await writeFile(
		worker,
		source.replace(
			before,
			`await context.route('https://sample.invalid/**',async route=>{
 const req=route.request();const path=new URL(req.url()).pathname;
 if(path==='/')return route.fulfill({contentType:'text/html',headers:{'set-cookie':'sample=yes; Secure; HttpOnly; SameSite=Strict; Path=/'},body:'<form method="post" action="/check"><input name="word"></form><script>document.querySelector("input").focus()</script>'});
 const ok=path==='/check'&&req.method()==='POST'&&req.postData()==='word=Sample'&&(await req.allHeaders()).cookie==='sample=yes';
 return route.fulfill({contentType:'text/html',body:ok?'<script>history.replaceState(null,"","/success")</script>':'failed'});
 });${before}`,
		),
	);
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
		async (ctx) => (await ctx.get(Browser, { session })).beginBrowse({ conversation }, ctx),
		context,
		{ principal },
	);
	const poll = (as = principal, command: Command = { action: "state" }) =>
		server.host.root(
			async (ctx) => (await ctx.get(Browser, { session })).browse({ conversation, id, command }, ctx),
			context,
			{ principal: as },
		);
	await assert.rejects(poll(user), /unavailable or expired/);
	assert.deepEqual(JSON.parse((await poll()).reply).state.tabs, []);
	await assert.rejects(poll(principal, { action: "evaluate", script: "1" }));
	await assert.rejects(poll(principal, { action: "navigate", url: "https://169.254.169.254/" }));
	for (const url of ["https://example.org/", "https://www.iana.org/"]) {
		await poll(principal, { action: "navigate", url });
		await delay(1600);
		const response = await poll();

		assert.equal(JSON.parse(response.reply).state.tabs[0]?.url, url);
		assert.ok(response.frame && response.frame.length > 4500);
	}
	await poll(principal, { action: "back" });
	assert.equal(JSON.parse((await poll()).reply).state.tabs[0]?.url, "https://example.org/");
	await poll(principal, { action: "forward" });
	await poll(principal, { action: "reload" });
	await delay(800);
	await poll(principal, { action: "mouse", event: "click", x: 84, y: 153 });
	async function waitForUrl(expected: string) {
		for (let i = 0; i < 30; i++) {
			await delay(150);
			const url = JSON.parse((await poll()).reply).state.tabs[0]?.url;
			if (url === expected) return;
		}
		assert.fail("Navigation did not reach expected page");
	}
	await waitForUrl("https://www.iana.org/domains");
	await poll(principal, { action: "navigate", url: "https://sample.invalid/" });
	await delay(300);
	await poll(principal, { action: "type", text: "Sample" });
	await poll(principal, { action: "key", key: "Enter" });
	await waitForUrl("https://sample.invalid/success");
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
