import { Buffer } from "node:buffer";
export function topic(raw: string) {
	const url = new URL(raw);
	if (
		url.protocol !== "https:" ||
		url.username ||
		url.password ||
		url.search ||
		url.hash ||
		!/^\/(?:[\w.-]+\/)*[\w-]{1,64}$/.test(url.pathname)
	)
		throw new Error("Invalid HTTPS topic URL");
	return url.href;
}
export function firstLine(text: string) {
	return Array.from(text.trimStart().split(/[\r\n\u2028\u2029]/, 1)[0] ?? "")
		.slice(0, 1000)
		.join("")
		.trim();
}
// Use the public page base, never a join/invite URL or a sign-in token.
export function sessionLink(base: string | undefined, session: string) {
	if (!base || !session || !/^[-a-zA-Z0-9_]+$/.test(session)) return undefined;
	try {
		const url = new URL(base);
		if (
			url.protocol !== "https:" ||
			url.username ||
			url.password ||
			url.search ||
			url.hash ||
			url.hostname === "localhost" ||
			/^(127\.|0\.0\.0\.0$|\[::1\]$)/.test(url.hostname)
		)
			return undefined;
		return `${url.href.replace(/\/+$/, "")}/at/w/${session}`;
	} catch {
		return undefined;
	}
}
function compact(text: string, max: number) {
	const characters = Array.from(text);
	if (characters.length <= max) return text;
	const short = characters.slice(0, max - 1).join("");
	const space = short.lastIndexOf(" ");
	return `${(space > short.length * 0.72 ? short.slice(0, space) : short).trimEnd()}…`;
}
export function preview(text: string) {
	const line = firstLine(text);
	const plain = line
		.replace(/^\s*(?:#{1,6}|[-+*>])\s+/, "")
		.replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
		.replace(/(\*\*|__|~~|`+)(.+?)\1/g, "$2")
		.replace(/\s+/g, " ")
		.trim();
	return compact(plain || line, 210);
}
export function notificationTitle(name: string, manual: boolean) {
	const label = firstLine(name).replace(/\s+/g, " ");
	const prefix = manual ? "Pi alert" : "Pi";
	return label ? `${prefix} · ${compact(label, 52)}` : manual ? "Pi alert" : "Pi Roam";
}
export async function publish(
	url: string,
	token: string,
	name: string,
	line: string,
	send: typeof fetch = fetch,
	options: { link?: string; manual?: boolean } = {},
) {
	const body = options.manual ? firstLine(line) : preview(line);
	if (!body) return;
	const title = notificationTitle(name, !!options.manual);
	const response = await send(topic(url), {
		method: "POST",
		redirect: "error",
		signal: AbortSignal.timeout(3500),
		headers: {
			...(options.link ? { Click: options.link } : {}),
			...(token ? { Authorization: `Bearer ${token}` } : {}),
			Title: `=?UTF-8?B?${Buffer.from(title).toString("base64")}?=`,
			"Content-Type": "text/plain; charset=utf-8",
		},
		body,
	});
	await response.body?.cancel();
	if (!response.ok) throw new Error(`ntfy HTTP ${response.status}`);
}
