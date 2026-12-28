import { bytes, method, obj, opt, Server, SessionId, str } from "@earendil-works/pi-roam/v1";
import { ConversationKey, toolSwitches } from "@earendil-works/pi-roam/v1/harness";
import { browserPlugin } from "./plugin.ts";
import { Command } from "./protocol.ts";

export const BROWSER_SWITCHES = [
	"new",
	"navigate",
	"select",
	"close",
	"back",
	"forward",
	"reload",
	"tabs",
	"read",
	"screenshot",
	"resize",
	"click",
	"fill",
	"type",
	"key",
	"mouse",
	"scroll",
	"evaluate",
	"diagnostics",
	"inspect",
] as const;
export const BrowserToolsKind = browserPlugin.thing("tools", toolSwitches(BROWSER_SWITCHES, "Browser tools"));

export const Browser = browserPlugin.remote("browser", {
	version: 6,
	params: { session: SessionId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		beginBrowse: method(obj({ conversation: ConversationKey }), obj({ id: str() })),
		browse: method(
			obj({ conversation: ConversationKey, id: str({ min: 36, max: 36 }), command: opt(Command) }),
			obj({ reply: str(), frame: opt(bytes()) }),
		),
		beginSite: method(obj({ conversation: ConversationKey, origin: str({ max: 300 }) }), obj({ id: str() })),
		beginExample: method(obj({ conversation: ConversationKey }), obj({ id: str() })),
		privateInput: method(
			obj({
				site: opt(str({ max: 300 })),
				conversation: ConversationKey,
				id: str({ min: 36, max: 36 }),
				command: opt(Command),
			}),
			obj({ reply: str(), frame: opt(bytes()) }),
		),
		beginHandoff: method(obj({ conversation: ConversationKey }), obj({ id: str() })),
		// Omitting command ends this lease, without touching shared tabs.
		handoff: method(
			obj({ conversation: ConversationKey, id: str({ min: 36, max: 36 }), command: opt(Command) }),
			obj({ reply: str(), frame: opt(bytes()) }),
		),
		/** Answers the `Reply` as JSON, and its state's frame beside it: bytes cross a link as they are, never as base64. */
		run: method(obj({ conversation: ConversationKey, command: Command }), obj({ reply: str(), frame: opt(bytes()) })),
	},
});

// A separate hold: losing this viewer's connection revokes its one-shot transport.
export const Display = browserPlugin.remote("display", {
	version: 2,
	params: { session: SessionId, conversation: ConversationKey },
	hostAddress: () => Server(),
	admission: obj({}),
	state: {},
	methods: {
		begin: method(obj({}), obj({ id: str() })),
		startMobile: method(obj({}), obj({ id: str() })),
		pollMobile: method(
			obj({ id: str({ min: 36, max: 36 }) }),
			obj({ phase: str(), device: opt(str()), link: opt(str()), viewer: opt(str()) }),
		),
		cancelMobile: method(obj({ id: str({ min: 36, max: 36 }) }), obj({})),
		request: method(
			obj({ id: str({ min: 36, max: 36 }), command: opt(Command) }),
			obj({ reply: str(), frame: opt(bytes()) }),
		),
	},
});
