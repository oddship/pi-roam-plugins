// Opt-in only on a reviewed, disposable host. No fixture server or port.
import assert from "node:assert/strict";
import { test } from "node:test";
import { SandboxPool } from "../sandbox.ts";

test("offline fixture: shared input, live VP9, pause, separate session storage", async (t) => {
	const pool = new SandboxPool();
	t.after(() => pool.close());
	const person = { project: "one", agent: false, conversation: "main" };
	const agent = { ...person, agent: true },
		other = { ...agent, project: "two" };
	const url = "https://fixture.invalid/";
	await pool.run(agent, { action: "navigate", url });
	await pool.run(agent, { action: "fill", selector: "#name", text: "Example" });
	await pool.run(person, { action: "click", selector: "button" });
	const read = await pool.run(agent, { action: "read" });
	assert.match(String(read.result), /Done/);
	assert.match(String(read.result), /Example/);
	const end = Date.now() + 15000;
	let gotFrame = false;
	while (Date.now() < end) {
		const { state } = await pool.run(person, {
			action: "state",
			viewer: "test",
			pane: { width: 800, height: 600 },
			video: true,
		});
		assert.equal(state?.error, undefined);
		if (state?.frame) {
			assert.deepEqual([...state.frame.slice(0, 3)], [0, 80, 86]);
			gotFrame = true;
			break;
		}
	}
	assert.ok(gotFrame, "missing live VP9 frame");
	await pool.run(agent, { action: "evaluate", script: 'localStorage.example="one"' });
	await pool.run(person, { action: "pause" });
	await assert.rejects(pool.run(agent, { action: "read" }), /paused/);
	await pool.run(other, { action: "navigate", url });
	assert.equal(
		(await pool.run(other, { action: "evaluate", script: 'localStorage.getItem("example")' })).result,
		null,
	);
	await pool.run(person, { action: "resume" });
	assert.equal((await pool.run(agent, { action: "evaluate", script: "localStorage.example" })).result, "one");
});
