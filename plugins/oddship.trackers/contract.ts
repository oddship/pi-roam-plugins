import { arr, editor, type IdOf, method, obj, str, viewer } from "@earendil-works/pi-roam/v1";
import { trackers } from "./plugin.ts";
export const messages = trackers.messages({
	en: { title: "Tracker", view: "History", read: "Read history", write: "Log entries", manage: "Import and remove" },
});
export const view = trackers.view("history");
const label = str({ min: 1, max: 60 });
export const entry = obj({
	date: str({ min: 10, max: 10 }),
	person: label,
	metric: label,
	value: str({ min: 1, max: 20 }),
	detail: str({ max: 80 }),
});
export const rows = arr(entry, { max: 5000 });
export const tracker = trackers.thing("tracker", {
	version: 1,
	make: { atLeast: editor },
	state: { history: rows },
	methods: { log: method(entry), merge: method(obj({ entries: rows })), remove: method(entry) },
	ticks: {
		read: { label: messages.message("read"), gives: ["history"], atLeast: viewer },
		write: { label: messages.message("write"), gives: ["read", "log"], atLeast: editor },
		manage: { label: messages.message("manage"), gives: ["read", "merge", "remove"], for: "people", atLeast: editor },
	},
});
export const id = str<IdOf<typeof tracker>>();
