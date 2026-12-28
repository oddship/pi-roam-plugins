import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { decoder, encode, limit, type Request } from "../pipe.ts";
import type { Access, Command } from "../protocol.ts";
import { SandboxPool, service } from "../sandbox.ts";

const person: Access = { project: "A", conversation: "main", agent: false };
function fixture(loadedAt = 0) {
	const workers: { stdin: PassThrough; stdout: PassThrough; messages: Request[] }[] = [];
	const pool = new SandboxPool(
		() => {
			const stdin = new PassThrough(),
				stdout = new PassThrough();
			const messages: Request[] = [];
			stdin.on(
				"data",
				decoder<Request>((m) => messages.push(m)),
			);
			workers.push({ stdin, stdout, messages });
			return { stdin, stdout, onFailure: () => {} };
		},
		undefined,
		undefined,
		undefined,
		loadedAt,
	);
	return { pool, workers };
}

test("unit uses a unique transient identity, private networking, fixed entry point and explicit display mode", () => {
	const first = service(false),
		second = service(true);
	for (const property of [
		"DynamicUser=yes",
		"PrivateNetwork=yes",
		"PrivateTmp=yes",
		"PrivateIPC=yes",
		"TemporaryFileSystem=/run:ro,mode=000 /var/lib:ro,mode=000 /var/log:ro,mode=000 /srv:ro,mode=000",
		"ProtectHome=yes",
		"RestrictAddressFamilies=AF_UNIX",
		"NoNewPrivileges=yes",
		"CapabilityBoundingSet=",
		"KillMode=control-group",
		"RuntimeMaxSec=1h",
	])
		assert.ok(first.includes(`--property=${property}`));
	assert.ok(first.includes("--pipe"));
	assert.deepEqual(first.slice(-3), ["/opt/oddship-browser/node", "/opt/oddship-browser/isolated.ts", "headless"]);
	assert.equal(second.at(-1), "graphical");
	const privateArgs = service(false, "rehearsal");
	assert.deepEqual(privateArgs.slice(-3), ["/opt/oddship-browser/isolated.ts", "headless", "rehearsal"]);
	assert.deepEqual(
		privateArgs.slice(0, -1).filter((x) => !x.startsWith("--unit=")),
		first.filter((x) => !x.startsWith("--unit=")),
	);
	assert.notEqual(
		first.find((a) => a.startsWith("--unit=")),
		second.find((a) => a.startsWith("--unit=")),
	);
});
test("agent and live viewer share one private pipe, frames and paste survive fragmented and out-of-order replies", async () => {
	const { pool, workers } = fixture();
	const a = pool.run({ ...person, agent: true }, { action: "read" });
	const b = pool.run(person, { action: "state", viewer: "pane" });
	const c = pool.run(person, { action: "paste", picture: { type: "image/png", bytes: Uint8Array.of(255, 0) } });
	assert.equal(workers.length, 1);
	const w = workers[0]!;
	assert.deepEqual(w.messages[0], { id: 1, agent: true, conversation: "main", command: { action: "read" } });
	assert.equal(w.messages[2]?.picture, "/wA=");
	const frame = encode({
		id: 2,
		reply: {
			state: {
				tabs: [],
				active: "",
				fitPane: true,
				viewport: { width: 100, height: 100 },
				control: "idle",
				revision: 4,
			},
		},
		frame: "AP8=",
	});
	for (const byte of frame) w.stdout.write(Buffer.of(byte));
	w.stdout.write(Buffer.concat([encode({ id: 3, reply: {} }), encode({ id: 1, reply: { result: "Hello" } })]));
	assert.deepEqual((await b).state?.frame, Uint8Array.of(0, 255));
	assert.equal((await a).result, "Hello");
	await c;
	pool.close();
});
test("other sessions get separate transports, archive and bad packets cancel pending work", async () => {
	const { pool, workers } = fixture();
	const a = pool.run(person, { action: "state" });
	const b = pool.run({ ...person, project: "B" }, { action: "tabs" });
	assert.equal(workers.length, 2);
	pool.forget("A");
	await assert.rejects(a, /unavailable/);
	assert.ok(workers[0]?.stdin.destroyed);
	assert.equal(workers[1]?.stdin.destroyed, false);
	const header = Buffer.alloc(4);
	header.writeUInt32BE(limit + 1);
	workers[1]?.stdout.write(header);
	await assert.rejects(b, /unavailable/);
	assert.ok(workers[1]?.stdin.destroyed);
	const fresh = pool.run(person, { action: "read" });
	assert.equal(workers.length, 3);
	pool.close();
	await assert.rejects(fresh);
	await assert.rejects(pool.run(person, { action: "read" }));
});
test("privileged, remote and agent-only violations never allocate a unit", async () => {
	const { pool, workers } = fixture();
	for (const action of ["install", "profile", "upload", "download"])
		await assert.rejects(pool.run(person, { action } as Command), /Unavailable/);
	for (const action of ["state", "pause", "resume", "fit"])
		await assert.rejects(pool.run({ ...person, agent: true }, { action } as Command), /reserved/);
	await assert.rejects(pool.run({ ...person, machine: "remote" } as Access, { action: "read" }), /local/);
	assert.equal(workers.length, 0);
});

test("pause suppresses in-flight results and survives worker loss until human resume", async () => {
	const { pool, workers } = fixture();
	const agent = { ...person, agent: true };
	const pending = pool.run(agent, { action: "read" });
	const pause = pool.run(person, { action: "pause" });
	workers[0]!.stdout.write(encode({ id: 1, reply: { result: "late" } }));
	await assert.rejects(pending, /paused/);
	workers[0]!.stdout.write(encode({ id: 2, reply: {} }));
	await pause;
	workers[0]!.stdout.emit("end");
	await assert.rejects(pool.run(agent, { action: "tabs" }), /paused/);
	assert.equal(workers.length, 1);
	const resume = pool.run(person, { action: "resume" });
	assert.deepEqual(
		workers[1]!.messages.map((m) => m.command.action),
		["pause", "resume"],
	);
	for (const id of [1, 2]) workers[1]!.stdout.write(encode({ id, reply: {} }));
	await resume;
	const ok = pool.run(agent, { action: "tabs" });
	workers[1]!.stdout.write(encode({ id: 3, reply: {} }));
	await ok;
	pool.close();
});

test(
	"standalone worker rejects a direct root launch before loading Playwright",
	{ skip: process.geteuid?.() !== 0 },
	() => {
		const path = fileURLToPath(new URL("../isolated.ts", import.meta.url));
		const result = spawnSync(process.execPath, [path, "headless"], { env: { LANG: "C" }, timeout: 5000 });
		assert.equal(result.status, 71);
		assert.equal(result.stdout.length, 0);
	},
);

test("network broker is a separate unprivileged restricted service", () => {
	const args = service(false, "broker");
	assert.equal(args.at(-1), "/opt/oddship-browser/broker.ts");
	for (const property of [
		"DynamicUser=yes",
		"NoNewPrivileges=yes",
		"CapabilityBoundingSet=",
		"RestrictNetworkInterfaces=eth0",
		"RestrictAddressFamilies=AF_INET AF_NETLINK",
		"SocketBindDeny=any",
	])
		assert.ok(args.includes(`--property=${property}`));
	const deny = args.find((x) => x.startsWith("--property=IPAddressDeny="));
	for (const cidr of ["127.0.0.0/8", "169.254.0.0/16", "100.64.0.0/10", "10.0.0.0/8"]) assert.ok(deny?.includes(cidr));
});

test("reload pauses older and unknown sessions until a person resumes, not new sessions", async () => {
	const { pool, workers } = fixture(2);
	const older = { ...person, project: "00000000-0001-7000-8000-000000000000" };
	for (const scope of [older, person])
		await assert.rejects(pool.run({ ...scope, agent: true }, { action: "tabs" }), /paused/);
	assert.equal(workers.length, 0);
	const resume = pool.run(older, { action: "resume" });
	for (const id of [1, 2]) workers[0]!.stdout.write(encode({ id, reply: {} }));
	await resume;
	const tabs = pool.run({ ...older, agent: true }, { action: "tabs" });
	workers[0]!.stdout.write(encode({ id: 3, reply: {} }));
	await tabs;
	const fresh = pool.run(
		{ ...older, project: "00000000-0003-7000-8000-000000000000", agent: true },
		{ action: "tabs" },
	);
	workers[1]!.stdout.write(encode({ id: 1, reply: {} }));
	await fresh;
	pool.close();
});
