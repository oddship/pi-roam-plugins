import { siteInput } from "./private-policy.ts";
import type { Command } from "./protocol.ts";
export const browseVersion = "owner-connect-v1";
export function browserUrl(raw: string) {
	try {
		const u = new URL(raw);
		if (
			raw.length <= 8192 &&
			u.protocol === "https:" &&
			!u.port &&
			!u.username &&
			!u.password &&
			u.hostname.includes(".") &&
			!/^[\d.]+$/.test(u.hostname) &&
			!u.hostname.startsWith("[") &&
			!/\.(?:localhost|local|internal|home|lan|arpa|onion|ts\.net)$/.test(u.hostname)
		)
			return u.href;
	} catch {}
	return "";
}
export function browseInput(c: Command) {
	return c.action === "navigate" ? !!browserUrl(c.url) : siteInput(c);
}
