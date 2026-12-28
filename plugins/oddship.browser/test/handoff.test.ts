import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { Handoffs } from "../handoff.ts";
import { decoder, encode, type Request, rehearsalVersion } from "../pipe.ts";
import type { Command } from "../protocol.ts";

const scope = { project: "A", conversation: "main", agent: false };
function fixture() {
	const workers: { stdin: PassThrough; stdout: PassThrough; messages: Request[] }[] = [];
	const pool = new Handoffs(() => {
		const stdin = new PassThrough(),
			stdout = new PassThrough();
		const messages: Request[] = [];
		stdin.on(
			"data",
			decoder<Request>((m) => messages.push(m)),
		);
		workers.push({ stdin, stdout, messages });
		return { stdin, stdout, onFailure: () => {} };
	});
	async function start() {
		const begin = pool.begin("owner", scope);
		const worker = workers.at(-1)!;
		assert.deepEqual(worker.messages[0].command, { action: "navigate", url: "https://fixture.invalid/" });
		worker.stdout.write(encode({ id: 1, reply: { result: rehearsalVersion } }));
		return { id: await begin, worker };
	}
	return { pool, workers, start };
}

test("isolates leases; rejects other viewers, agent, tools and Web even with the id; filters replies", async (t) => {
	const { pool, start, workers } = fixture();
	t.after(() => pool.close());
	const { id, worker } = await start();
	const other = await start();
	assert.notEqual(other.id, id);
	assert.equal(workers.length, 2);
	const poll = { action: "state" } as const;
	await assert.rejects(pool.run("other", scope, id, poll));
	await assert.rejects(pool.run("other", scope, id));
	for (const changed of [{ project: "B" }, { conversation: "sub" }, { agent: true }])
		await assert.rejects(pool.run("owner", { ...scope, ...changed }, id, poll));
	for (const command of [
		{ action: "web", enabled: true },
		{ action: "navigate", url: "https://example.invalid/" },
		{ action: "screenshot" },
		{ action: "read" },
		{ action: "evaluate", script: "0" },
		{ action: "annotate", x: 1, y: 1, width: 1, height: 1 },
		{ action: "paste", text: "sample" },
		{ action: "key", key: "Control+c" },
	] satisfies Command[])
		await assert.rejects(pool.run("owner", scope, id, command));
	assert.equal(worker.messages.length, 1);
	const waiting = pool.run("owner", scope, id, poll);
	worker.stdout.write(
		encode({
			id: 2,
			frame: "AQI=",
			reply: {
				copied: "discard",
				result: "discard",
				state: {
					tabs: [{ id: "1", title: "discard", url: "discard" }],
					active: "1",
					viewport: { width: 100, height: 100 },
					fitPane: true,
					revision: 1,
					control: "idle",
				},
			},
		}),
	);
	const reply = await waiting;
	assert.deepEqual(reply.state?.frame, Uint8Array.of(1, 2));
	assert.equal(reply.state?.web, false);
	assert.ok(!JSON.stringify(reply).includes("discard"));
	const pending = pool.run("owner", scope, id, poll);
	await pool.run("owner", scope, id);
	await assert.rejects(pending, /Unavailable/);
	assert.ok(worker.stdin.destroyed);
	assert.ok(!other.worker.stdin.destroyed);
	await assert.rejects(pool.run("owner", scope, id, poll));
	pool.forget(scope.project);
	assert.ok(other.worker.stdin.destroyed);
});

test("expiry and worker loss never re-open a profile", async (t) => {
	t.mock.timers.enable({ apis: ["setTimeout"] });
	const { pool, start, workers } = fixture();
	t.after(() => pool.close());
	const a = await start();
	t.mock.timers.tick(300000);
	assert.ok(a.worker.stdin.destroyed);
	const b = await start();
	b.worker.stdout.emit("end");
	for (const { id } of [a, b]) await assert.rejects(pool.run("owner", scope, id, { action: "state" }));
	assert.equal(workers.length, 2);
});

test("refuses an older worker that ignores the rehearsal argument before accepting input", async () => {
	const { pool, workers } = fixture();
	const pending = pool.begin("owner", scope);
	const worker = workers[0]!;
	worker.stdout.write(encode({ id: 1, reply: {} }));
	await assert.rejects(pending, /Unavailable/);
	assert.ok(worker.stdin.destroyed);
	assert.equal(worker.messages.length, 1);
});
