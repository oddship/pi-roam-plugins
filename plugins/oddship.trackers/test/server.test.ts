import assert from "node:assert/strict";
import { it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { kindServer, within } from "@earendil-works/pi-roam/v1/testing";
import { tracker } from "../contract.ts";
import { check, csv, merge, parse, summary } from "../model.ts";
import { trackers } from "../plugin.ts";
import server from "../server.ts";

const row = { person: "Alex", metric: "Wordle", value: "4", date: "2026-03-01", detail: "#123 hard" };
it("checks dates, formulas, weight and scores", () => {
	for (const r of [{ date: "2026-02-29" }, { person: "=A1" }, { value: "7" }, { metric: "Weight (kg)", value: "0" }])
		assert.throws(() => check({ ...row, ...r }));
	assert.throws(() => parse(csv([row, { ...row, detail: "comma,here" }])));
});
it("merges repeated imports; excludes misses from the rolling mean", () => {
	const failed = { ...row, date: "2026-03-07", value: "X" };
	const data = merge([row], parse(csv([failed, row])));
	assert.deepEqual(data, [row, failed]);
	assert.deepEqual(summary(data, failed.date), {
		start: row.date,
		end: failed.date,
		days: 2,
		logged: 2,
		mean: "4.00",
		misses: 1,
		loggedOnEnd: true,
	});
	assert.equal(summary(data, "2026-03-08").loggedOnEnd, false);
	assert.equal(summary(data, "2026-03-08").mean, "—");
});
it("editor logs, merges and removes; viewer cannot change history", async (t) => {
	const k = await kindServer(
		{ name: trackers.name, root: fileURLToPath(new URL("../", import.meta.url)), server },
		tracker,
		context,
	);
	t.after(() => k.close());
	const thing = await k.thingIn(k.pi);
	for (const role of ["editor", "viewer"] as const) {
		const ann = await k.person(role);
		await k.role(k.pi, thing, { kind: "person", person: ann.person }, role);
		await k.holding(ann, k.pi, thing, async (ref, ctx) => {
			if (role === "editor") {
				await ref.log!(row, ctx);
				const second = { ...row, value: "5" };
				await ref.merge!({ entries: [row, second] }, ctx);
				await until(ref.history!, (v) => v.length === 2, within("merged", ctx));
				await ref.remove!(second, ctx);
			} else {
				assert.equal(ref.log, undefined);
				assert.equal(ref.merge, undefined);
				assert.equal(ref.remove, undefined);
			}
			await until(ref.history!, (v) => v.length === 1 && v[0]?.value === "4", within("history", ctx));
		});
	}
});
