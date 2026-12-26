// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

// Bundle just our TS. Use Pi's actual schema validators, not the browser host stubs.
const result = await build({
	stdin: { contents: `export { default as worker } from './worker.ts';
		export { readCard } from './compact.ts'; export * from './analysis.ts';`, resolveDir: process.cwd() },
	bundle: true, write: false, platform: "node", format: "esm",
	plugins: [{ name: "host", setup(b) {
		b.onResolve({ filter: /^@earendil-works\/pi-roam\// }, ({ path }) => ({ path: import.meta.resolve(path), external: true }));
	} }],
});
const { worker, readCard, analysis, decimal, pivot, crossTab } = await import(
	"data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
);
let extension;
worker.setup({}, { contribute(_, [entry]) { extension = entry; } });
async function author(kind, input) {
	const tool = extension.tools.find(t => t.name === `oddship__genui__${kind}`);
	const { structuredOutput: output } = await tool.execute(input);
	assert.equal(output.ok, true, output.error);
	assert.equal(output.fence, "```genui\n" + JSON.stringify({ kind, ...input }) + "\n```");
	return readCard(output.fence.split("\n")[1]);
}

test("compact tools validate and round trip without sending DSL", async () => {
	const title = "Weekly review";
	const inputs = {
		decision: { title, questions: [{ prompt: "When?", options: ["Today", "Tomorrow"] }] },
		plan: { title, steps: [{ id: "a", text: "Prepare report" }] },
		research: { title, findings: [{ claim: "Costs rose", support: "Direct", evidence: "Up 2%", source: "Sample ledger" }] },
	};
	for (const [kind, input] of Object.entries(inputs)) assert.equal((await author(kind, input)).kind, "review");
	for (const input of [{ kind: "plan", ...inputs.plan, extra: true }, { kind: "decision", title, questions: [] },
		{ kind: "research", title, findings: [{}] }, { kind: "unknown" }]) assert.throws(() => readCard(JSON.stringify(input)));
	assert.throws(() => readCard(" ".repeat(20001)));
});

test("money pivots preserve cents including large, negative, cancelling and missing values", async () => {
	const data = { title: "Sales", dimensions: ["Region", "Channel"], measure: "Revenue", currency: "USD",
		rows: [["East", "Shop", "9999999999999999.99"], ["East", "Shop", "-9999999999999999.99"],
			["West", "Web", "0.10"], ["West", "Web", "0.20"], ["West", "Shop", "-0.09"]] };
	const { rows } = (await author("analysis", data)).data;
	assert.equal(decimal(pivot(rows, 0).total), "0.21");
	const { cells } = crossTab(rows, 0, 1);
	assert.equal(cells.get("East").get("Shop"), 0n);
	assert.equal(cells.get("East").get("Web"), undefined);
	assert.equal(cells.get("West").get("Web"), 30n);
	assert.equal(crossTab(Array.from({ length: 13 }, (_, i) => ["East", String(i), "0"]), 0, 1), null);
	for (const amount of [0.1, "0.001", "1e2", "", "-", "1,200"]) assert.throws(() => analysis({ ...data, rows: [["a", "b", amount]] }));
});

test("media names cannot select a remote URL, hidden path, another upload or arbitrary file", async () => {
	await author("media", { source: "working", path: "assets/demo.webm" });
	await author("media", { source: "uploads", path: "picture.png" });
	for (const path of ["/a.png", "../a.jpg", "https://example.org/a.png", "a.svg", "a.html", "a\\b.png", ".hidden/a.png", "dir/%2f.png"])
		assert.throws(() => readCard(JSON.stringify({ kind: "media", source: "working", path })));
	assert.throws(() => readCard('{"kind":"media","source":"uploads","path":"other/a.png"}'));
});
