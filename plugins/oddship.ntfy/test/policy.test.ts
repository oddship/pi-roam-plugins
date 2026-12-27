import assert from "node:assert/strict";
import { it } from "node:test";
import { Gate } from "../policy.ts";

it("mutes, deduplicates and throttles per session and across the server", () => {
	const gate = new Gate();
	assert.equal(gate.reserve("a", "OK", true, 120, 0), false);
	assert.equal(gate.reserve("a", "OK", false, 120, 0), true);
	assert.equal(gate.reserve("a", "Other", false, 120, 119999), false);
	assert.equal(gate.reserve("a", "**ok**", false, 0, 120000), false);
	assert.equal(gate.reserve("a", "Other", false, 120, 120000), true);
	assert.equal(gate.reserve("b", "Other", false, 120, 120001), true);
	assert.equal(gate.reserve("c", "OK", false, 0, 120002), true);
	assert.equal(gate.reserve("d", "OK", false, 0, 120003), false);
	assert.equal(gate.reserve("d", "OK", false, 0, 180000), true);
	assert.equal(gate.reserve("a", "ok", false, 0, 600000), true);
});
