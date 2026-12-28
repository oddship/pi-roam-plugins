import { defineFacet, invalid } from "@earendil-works/pi-roam/v1";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { rows, tracker } from "./contract.ts";
import { type Entry, key, merge } from "./model.ts";
import { trackers } from "./plugin.ts";

const data = trackers.thingValue(tracker, "entries", { version: 1, schema: rows, empty: [] });
export default defineFacet((host) => {
	thingServer(host, tracker, {
		values: [data],
		implement: ({ thing, self }) => {
			const store = data.at(self, thing);
			const append = (old: readonly Entry[], add: readonly Entry[]) => {
				try {
					return merge(old, add);
				} catch (e) {
					throw invalid("args", String(e));
				}
			};
			return {
				history: () => store.value,
				log: (row, ctx) => store.update((old) => append(old, [row]), ctx),
				merge: ({ entries }, ctx) => store.update((old) => append(old, entries), ctx),
				remove: (row, ctx) => store.update((old) => old.filter((r) => key(r) !== key(row)), ctx),
			};
		},
	});
});
