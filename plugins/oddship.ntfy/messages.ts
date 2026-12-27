import { ntfyPlugin } from "./plugin.ts";
export const messages = ntfyPlugin.messages({
	en: {
		title: "ntfy notifications",
		edit: "Configure notifications",
		use: "Send notifications",
		note: "These settings apply to all sessions inheriting them. Subscribe in ntfy using the URL shown for each topic. Anyone who knows a public topic can read or send messages. A random name is not access control.",
		url: "HTTPS topic URL",
		token: "Access token (optional, stored in Secrets)",
		generate: "Generate topic",
		invalid: "Enter an HTTPS server or topic URL without credentials, query or fragment.",
	},
});
