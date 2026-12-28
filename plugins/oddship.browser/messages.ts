import { browserPlugin } from "./plugin.ts";

export const messages = browserPlugin.messages({
	en: {
		title: "Browser",
		tools: "Browser tools",
		note: "Control the shared browser in this session. Pausing Pi blocks browser tools, not other people. Never enter secrets.",
		hidden: "Agents cannot control the browser.",
		denied: "Browser requires permission to message this session and a working folder on This device.",
		error: (reason: string) => reason,
		tool: (label: string) => label,
	},
});
