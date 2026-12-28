import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { existsSync } from "node:fs";
import { chmod, copyFile, mkdtemp, readdir, rm, symlink } from "node:fs/promises";
import { join } from "node:path";
import { test } from "node:test";
import { setTimeout as delay } from "node:timers/promises";
import { Handoffs } from "../handoff.ts";
import { decoder } from "../pipe.ts";
import { pair } from "../private-pair.ts";
import type { Answer, Query } from "../private-policy.ts";
import { service, type Transport } from "../sandbox.ts";

// Run the checked-out sources in a disposable, read-only bind mount. No install,
// activation marker, host listener, resolver or public network required.
test("synthetic private HTTPS: sandboxed Chrome + loopback-only broker", { timeout: 45000 }, async (t) => {
	const dir = await mkdtemp("/tmp/odd-sandbox-");
	t.after(() => rm(dir, { recursive: true, force: true }));
	for (const name of await readdir("."))
		if (name.endsWith(".ts") || name === "package.json") await copyFile(name, join(dir, name));
	await symlink("/opt/oddship-browser/node_modules", join(dir, "node_modules"));
	await chmod(dir, 0o755);
	const units: string[] = [];
	const exited: Promise<unknown>[] = [];
	function launch(mode: "site" | "synthetic-broker"): Transport {
		const args = service(false, mode).map((arg) =>
			arg.endsWith(".ts") ? arg.replace("/opt/oddship-browser/", "/tmp/odd-run/") : arg,
		);
		const unit = `${args.find((x) => x.startsWith("--unit="))!.slice(7)}.service`;
		assert.match(unit, /^odd-browser-[0-9a-f]{20}\.service$/);
		units.push(unit);
		args.unshift(`--property=BindReadOnlyPaths=${dir}:/tmp/odd-run`);
		const child = spawn("/usr/bin/systemd-run", args, {
			cwd: "/",
			env: { PATH: "/usr/bin:/bin", LANG: "C" },
			stdio: ["pipe", "pipe", "ignore"],
		});
		exited.push(once(child, "exit"));
		t.after(() => {
			child.stdin.destroy();
			child.stdout.destroy();
		});
		return {
			stdin: child.stdin,
			stdout: child.stdout,
			onFailure(fail) {
				child.once("error", fail);
				child.once("exit", fail);
			},
		};
	}
	const worker = launch("site"),
		broker = launch("synthetic-broker");
	const steps: string[] = [];
	let validBody = false,
		expired = false;
	worker.stdout.on(
		"data",
		decoder<Query>((q) => {
			if ("submission" in q) {
				const { method, url } = q.submission;
				if (steps.length === 14) expired = q.submission.cookie === undefined;
				if (method === "POST") validBody = q.submission.body === "word=Sample&border=on&color=Green";
				steps.push(
					`${method}:${url.endsWith("/form") ? "form" : url.endsWith("/done") ? "done" : url.endsWith("/choose") ? "choose" : "root"}`,
				);
			}
		}),
	);
	broker.stdout.on(
		"data",
		decoder<Answer>((q) => steps.push(String(q.privateResult?.status))),
	);
	const leases = new Handoffs(() => pair(worker, broker), "site");
	t.after(() => leases.close());
	const scope = { project: "test", conversation: "main", agent: false };
	const id = await leases.begin("owner", scope);
	const paths = (await readdir("/tmp"))
		.filter((p) => p.startsWith("systemd-private-") && units.some((u) => p.includes(`-${u}-`)))
		.map((p) => join("/tmp", p));
	assert.equal(paths.length, 2);
	const groups = units.map((u) => join("/sys/fs/cgroup/system.slice", u));
	assert.ok(groups.every((p) => existsSync(p)));
	const poll = { action: "state", viewer: "test", pane: { width: 640, height: 480 }, video: true } as const;
	await assert.rejects(leases.run("other", scope, id, poll));
	await assert.rejects(leases.run("owner", { ...scope, agent: true }, id, poll));
	await assert.rejects(leases.run("owner", scope, id, { action: "read" }));
	let { state } = await leases.run("owner", scope, id, poll);
	for (let i = 0; i < 30 && !state?.frame; i++) {
		await delay(100);
		state = (await leases.run("owner", scope, id, poll)).state;
	}
	assert.deepEqual(state?.tabs, []);
	assert.ok(state?.frame?.length);
	async function keys(...keys: string[]) {
		for (const key of keys) await leases.run("owner", scope, id, { action: "key", key });
	}
	async function loaded(length: number) {
		for (let i = 0; i < 80 && steps.length < length; i++) await delay(100);
		assert.equal(steps.length, length, steps.join(","));
		await delay(250);
	}
	await keys("Tab", "Enter");
	await loaded(4);
	for (const action of ["back", "forward", "reload"] as const) await leases.run("owner", scope, id, { action });
	await loaded(10);
	await keys("Tab");
	await leases.run("owner", scope, id, { action: "type", text: "Sample" });
	await keys("Tab", "Space", "Tab", "ArrowDown", "Tab", "Enter");
	await loaded(14);
	assert.ok(validBody);
	assert.deepEqual(steps, [
		"GET:root",
		"200",
		"GET:form",
		"200",
		"GET:root",
		"200",
		"GET:form",
		"200",
		"GET:form",
		"200",
		"POST:choose",
		"303",
		"GET:done",
		"200",
	]);
	await keys("Tab", "Enter");
	await loaded(16);
	assert.ok(expired);
	assert.deepEqual(steps.slice(-2), ["GET:root", "200"]);
	leases.revoke("owner", scope.project, id);
	await assert.rejects(leases.run("owner", scope, id, { action: "state" }));
	await Promise.all(exited);
	const leftovers = () => [...paths, ...groups].some((p) => existsSync(p));
	for (let i = 0; i < 80 && leftovers(); i++) await delay(100);
	assert.ok(!leftovers());
});
