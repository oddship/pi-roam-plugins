import { admin, arr, bool, int, method, nul, obj, opt, SessionId, str, viewer } from "@earendil-works/pi-roam/v1";
import { messages } from "./messages.ts";
import { ntfyPlugin } from "./plugin.ts";

const url = str({ max: 2048 });
const V1 = ntfyPlugin.thing("settings", {
	version: 1,
	seed: { name: "ntfy notifications", input: {} },
	input: obj({}),
	state: { url, authenticated: bool() },
	methods: {
		save: method(obj({ url, token: str({ max: 4096 }) })),
		disable: method(),
		notify: method(obj({ name: str({ max: 1024 }), line: str({ max: 4096 }) })),
	},
	ticks: {
		edit: {
			label: messages.message("edit"),
			for: "people",
			atLeast: admin,
			gives: ["url", "authenticated", "save", "disable"],
		},
		use: { label: messages.message("use"), for: "agents", atLeast: viewer, gives: ["notify"] },
	},
});

export const Alias = str({ pattern: "^[a-z][a-z0-9_-]{0,39}$", max: 40, min: 1 });
export const flags = { alias: Alias, automatic: bool(), manual: bool() };
export const PublicList = arr(obj(flags));
export const Proposal = obj({ alias: Alias, url: opt(url) });
export const Send = obj({ alias: Alias, message: str({ min: 1, max: 1000, pattern: "^[^\\r\\n\\u2028\\u2029]+$" }) });
const rows = arr(obj({ ...flags, url, pending: bool(), authenticated: bool(), revision: str() }));
const V2 = V1.evolve(
	(e) =>
		e
			.addState("destinations", rows)
			.addState("aliases", PublicList)
			.addMethod("configure", obj({ ...flags, url, token: str({ max: 4096 }), revision: str() }), nul())
			.addMethod("removeTopic", obj({ alias: Alias, revision: str() }), nul())
			.addMethod("propose", Proposal, nul())
			.addMethod(
				"send",
				obj({ alias: Alias, message: str({ min: 1, max: 1000 }), name: str({ max: 1024 }) }),
				bool(),
			)
			.addTick("manage", { label: messages.message("edit"), gives: ["destinations", "configure", "removeTopic"] })
			.addTick("tools", { label: messages.message("use"), gives: ["aliases", "propose", "send"] }),
	{ for: { manage: "people", tools: "agents" }, atLeast: { manage: admin, tools: viewer } },
);

const V3 = V2.evolve(
	(e) => e.addState("linked", bool()).addTick("links", { label: messages.message("use"), gives: ["linked"] }),
	{ for: { links: "agents" }, atLeast: { links: viewer } },
);
export const Rule = obj({ session: SessionId, muted: bool(), seconds: int({ min: 0, max: 86400 }) });
export const Notifications = V3.evolve(
	(e) =>
		e
			.addState("rules", arr(Rule))
			.addMethod("setRule", Rule, nul())
			.addTick("control", { label: messages.message("edit"), gives: ["rules", "setRule"] }),
	{ for: { control: "people" }, atLeast: { control: admin } },
);
