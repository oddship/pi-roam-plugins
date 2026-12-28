import { arr, bool, defineFacet, int, obj, opt, str, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { chord } from "@earendil-works/pi-roam/v1/worker";
import {
	answered,
	defineTool,
	getThingWith,
	makeAsAgents,
	thingTools,
} from "@earendil-works/pi-roam/v1/worker/harness";
import { entry, id, rows, tracker } from "./contract.ts";
import { summary } from "./model.ts";
export default defineFacet((_host, self) => {
	thingTools(self, tracker, {
		description: "Trackers: dated measurements and Wordle scores. One sharing boundary per tracker.",
		tools: ({ here }) => [
			defineTool({
				name: "make",
				description:
					"Make an empty tracker in this session or specified workspace. Choose a private place for sensitive history.",
				parameters: obj({ name: str({ min: 1, max: 100 }), workspace: opt(WorkspaceId) }),
				structuredOutputSchema: obj({ tracker: id }),
				execute: async ({ workspace, name }, _api, c) =>
					answered({
						tracker: await chord((ctx) => makeAsAgents(here, workspace, tracker, { name, input: {} }, ctx), c),
					}),
			}),
			defineTool({
				name: "log",
				description:
					"Log one requested entry in tracker from workspace things. date YYYY-MM-DD, person, metric (Weight (kg), Wordle or custom with unit), value as decimal string or Wordle 1–6/X, detail e.g. #123 hard or empty. No commas or quotes. Exact repeats ignored.",
				parameters: obj({ tracker: id, row: entry }),
				structuredOutputSchema: obj({ ok: bool() }),
				execute: async ({ tracker: t, row }, _api, c) => {
					await chord(async (ctx) => (await getThingWith(tracker, t, "write", ctx)).log(row, ctx), c);
					return answered({ ok: true });
				},
			}),
			defineTool({
				name: "series",
				description:
					"List the available person and metric labels on a tracker to avoid splitting a history. Use only in the intended audience.",
				parameters: obj({ tracker: id }),
				structuredOutputSchema: obj({ series: arr(obj({ person: str(), metric: str() })) }),
				replay: "safe",
				execute: async ({ tracker: t }, _api, c) =>
					answered(
						await chord(async (ctx) => {
							const data = (await getThingWith(tracker, t, "read", ctx)).history.value;
							return {
								series: [
									...new Map(
										data.map(({ person, metric }) => [JSON.stringify([person, metric]), { person, metric }]),
									).values(),
								],
							};
						}, c),
					),
			}),
			defineTool({
				name: "review",
				description:
					"Read one person and metric in tracker. Seven days ending on end YYYY-MM-DD. For opted-in reminders check loggedOnEnd. Recent returns up to 30 entries through end. Mean excludes X.",
				parameters: obj({ tracker: id, person: str(), metric: str(), end: str() }),
				structuredOutputSchema: obj({
					start: str(),
					end: str(),
					logged: int(),
					days: int(),
					mean: str(),
					misses: int(),
					loggedOnEnd: bool(),
					recent: rows,
				}),
				replay: "safe",
				execute: async ({ tracker: t, person, metric, end }, _api, c) =>
					answered(
						await chord(async (ctx) => {
							const data = (await getThingWith(tracker, t, "read", ctx)).history.value.filter(
								(r) => r.person === person && r.metric === metric && r.date <= end,
							);
							return { ...summary(data, end), recent: data.slice(-30) };
						}, c),
					),
			}),
		],
	});
});
