// SPDX-License-Identifier: MIT
import assert from "node:assert/strict";
import test from "node:test";
import { build } from "esbuild";

// Use the same browser bundling semantics as the plugin for the vendored TS.
const result = await build({
	stdin: {
		contents: `
export * from './engine.ts';
export * from "./author.ts";
export * from "./reviews.ts";
export * from './registry.ts';
export * from './specimens.ts';
export {formMessage} from './core/form.ts';`,
		resolveDir: process.cwd(),
	},
	bundle: true,
	platform: "browser",
	format: "esm",
	write: false,
});
const { decision, plan, validateBlock, reference, prepare, renderTree, validateState, examples, registry, specimens, formMessage } = await import(
	"data:text/javascript;base64," + Buffer.from(result.outputFiles[0].contents).toString("base64")
);
function run(source, patch = {}) {
	const { program, defaults } = prepare(source);
	return renderTree(program, validateState({ ...defaults, ...patch }, defaults));
}
test("seat estimate and form lines", () => {
	const spec = examples["Seat estimate"];
	for (const [seats, plan, total] of [
		[10, "Pro", "$290"],
		[12, "Pro", "$348"],
		[12, "Basic", "$144"],
	]) {
		const form = run(spec, { seats, plan })[0].props.children[0];
		assert.equal(form.props.children[1].props.value, total);
		assert.equal(formMessage(form), `Plan: ${plan}\nSeats: ${seats}`);
	}
});
test("every registered component has a working example", () => {
	const seen = new Set();
	function visit(node) {
		if (!node || typeof node !== "object") return;
		if (node.kind === "node") seen.add(node.type);
		Object.values(node).forEach(visit);
	}
	assert.equal(Object.keys(registry).length, 88);
	for (const [name, specs] of Object.entries(specimens)) {
		for (const spec of specs.slice(1)) {
			seen.clear();
			try {
				run(spec).forEach(visit);
			} catch (error) {
				assert.fail(`${name}: ${error.message}`);
			}
			assert(seen.has(name), `${name} is missing from its sample`);
		}
	}
	const all = Object.keys(specimens);
	assert.deepEqual(new Set(all), new Set(Object.keys(registry)));
});
test("fail closed on unsupported calls, even in unused branches", () => {
	for (const spec of [
		"Text(",
		'UnknownView("missing")',
		'Button("x", UnknownAction("x"))',
		'Text(false ? Load("data.json") : "ok")',
		'Text("hello".constructor)',
		'Button("x", Eval("y"))',
	])
		assert.throws(() => run(spec), spec);
});
test("storage values must match declared scalar state", () => {
	for (const patch of [{ seats: "12" }, { extra: true }, { plan: "a".repeat(4097) }, { seats: NaN }, { plan: {} }])
		assert.throws(() => run(examples["Seat estimate"], patch));
});
test("resource limits include expanded references and nested empty lists", () => {
	assert.throws(() => run(" ".repeat(20001)), /limit/);
	assert.throws(() => run("range(0, 300).map(i => Text(fmt(i)))"), /Too many components/);
	const spec =
		"a0 = [false]\n" + Array.from({ length: 20 }, (_, i) => `a${i + 1} = [a${i},a${i}]`).join("\n") + "\nStack(a20)";
	assert.throws(() => run(spec), /nested items/);
});
test("structured state is bounded and cannot spoof interpreter output", () => {
	const source = "$items = []\nListEditor($items)";
	const { defaults } = prepare(source);
	assert.deepEqual(validateState({ items: ["one", "two"] }, defaults).items, ["one", "two"]);
	for (const items of [
		Array(201).fill("x"),
		[Infinity],
		[{ kind: "node", type: "Text" }],
		[{ kind: "action" }],
		[{ kind: "function" }],
		[JSON.parse('{"__proto__":{}}')],
		{},
	])
		assert.throws(() => validateState({ items }, defaults));
});
test("declared pure functions and explicitly supplied data", () => {
	assert.equal(run('double = n => n*2\nMetric("Total",fmt(double(4)))')[0].props.value, "8");
	const src = 'Json(Load("sample.json"))';
	assert.throws(() => run(src));
	const data = new Map([["load:sample.json", { ok: true, value: { score: 5 } }]]);
	const { program, defaults } = prepare(src, data);
	assert.equal(renderTree(program, defaults, data)[0].props.value.score, 5);
});
test("scene bounds include repeated references and aggregate surface cost", () => {
	const spec = "a0 = []\n" + Array.from({ length: 20 }, (_, i) => `a${i + 1} = [a${i},a${i}]`).join("\n");
	assert.throws(() => run(spec + "\nScene(a20)"), /expansion limit/);
	assert.throws(() => run('f=(x,z)=>x+z\ns={shape:"surface",f:f,detail:99}\nScene([s,s])'), /limit/);
});

test("synthetic tile samples have deterministic changed regions", async () => {
	const { tileSample } = await import("../tiles.ts");
	const { pixelDiff, changedRegions, formatPixelShare } = await import("../diffRegions.ts");
	const { width, height, data } = tileSample("tile:day");
	const diff = pixelDiff(data, tileSample("tile:edit").data, width, height, 8);
	assert.equal(diff.changed, 2 * 24 * 24);
	assert.equal(formatPixelShare(diff.changed, diff.total), "2%");
	assert.equal(changedRegions(diff.mask, width, height).regions.length, 2);
	assert.equal(tileSample("unknown"), null);
});

test("authoring guide and catalog examples validate and round-trip as one ui block", () => {
	const guide = reference();
	for (const name of Object.keys(registry)) assert.ok(guide.includes(`${name}(`));
	assert.ok(guide.includes("Set(") && guide.includes("fmt("));
	const sample = guide.split("```ui\n")[1].split("\n```")[0];
	for (const source of [sample, '$n = 2\nStepper($n, 1, 10)\nMetric("Total", fmt(5 * $n))', ...Object.values(examples)]) {
		assert.deepEqual(validateBlock(source), { ok: true, fence: `\`\`\`ui\n${source}\n\`\`\`` });
	}
});

test("authoring rejects invalid, data-dependent, over-budget and fence-breaking blocks", () => {
	for (const source of ["", "Card(", "Unknown()", 'Json(Load("sample.json"))', " ".repeat(20001),
		'range(0, 300).map(i => Text(fmt(i)))', 'Text("ok")\r  ```\rText("outside")', 'Text("\0")']) {
		const result = validateBlock(source);
		assert.equal(result.ok, false);
		assert.ok(result.error.length > 0 && result.error.length <= 1500);
		assert.ok(!("fence" in result));
	}
});

function reviewReply(result, patch = {}) {
	assert.ok(result.ok, result.error);
	const [card] = run(result.fence.slice(6, -4), patch);
	const button = card.props.children.find(n => n.type === "Button" && n.props.action[0].type === "send");
	return button?.props.action[0].text;
}

test("decisions require an answer, accept deferrals alone and combine notes", () => {
	const result = decision({ title: "Report", questions: [
		{ prompt: "When?", options: ["Now", "Tomorrow"], recommendation: { option: "Now", reason: "Fresh data" } },
		{ prompt: "Formats?", options: ["CSV", "JSON"], multiple: true },
	] });
	assert.equal(reviewReply(result, { q1: ["CSV"] }), undefined);
	assert.equal(reviewReply(result, { q0: "Now", q1: ["CSV", "Decide later"] }), undefined);
	assert.equal(reviewReply(result, { note0: "Friday", q1: ["Need more information"] }),
		"Decisions: Report\n1. When? Friday\n2. Formats? Need more information");
	assert.equal(reviewReply(result, { q0: "Tomorrow", note0: "at noon", q1: ["CSV", "JSON"] }),
		"Decisions: Report\n1. When? Tomorrow — at noon\n2. Formats? CSV, JSON");
});

test("plan edits and exclusions are explicit; missing prerequisites block drafting", () => {
	const result = plan({ title: "Report", steps: [
		{ id: "a", text: "Prepare" }, { id: "b", text: "Review", previous: "Read", dependsOn: ["a"] },
		{ id: "c", text: "Archive", dependsOn: ["b"] },
	] });
	assert.equal(reviewReply(result, { keep0: false }), undefined);
	assert.equal(reviewReply(result, { keep1: false }), undefined);
	assert.equal(reviewReply(result, { edit1: "  " }), undefined);
	assert.equal(reviewReply(result, { edit1: "Verify", note1: "twice", keep2: false }),
		"Plan feedback: Report\nInclude a: Prepare\nInclude b: Verify — twice\nExclude c: Archive");
});

test("review labels are data, and ambiguous or impossible structures fail closed", () => {
	const title = 'Test "), Send("no") + $q0';
	assert.equal(reviewReply(plan({ title, steps: [{ id: "a", text: title }] })), `Plan feedback: ${title}\nInclude a: ${title}`);
	for (const options of [["A", "a"], ["A", "Decide later"], ["A", "Line\nbreak"]])
		assert.equal(decision({ title, questions: [{ prompt: "Pick", options }] }).ok, false);
	assert.equal(decision({ title, questions: [{ prompt: "Pick", options: ["A", "B"], recommendation: { option: "C", reason: "Better" } }] }).ok, false);
	for (const steps of [[{ id: "a", text: "A", dependsOn: ["a"] }], [{ id: "a", text: "A" }, { id: "a", text: "B" }]])
		assert.equal(plan({ title, steps }).ok, false);
});
