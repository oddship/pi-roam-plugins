// A build-time policy, never supplied by a caller or a worker. Default: only the isolated test server. Change only in a reviewed build.
export const privateOrigin: string = "https://private.invalid";
export const localSite = privateOrigin === "https://private.invalid";
export const privateVersion = `owner-site-v2:${privateOrigin}`;
export const encoding = "application/x-www-form-urlencoded";
export type Submission = {
	url: string;
	method: string;
	cookie?: string;
	body?: string;
	origin?: string;
	contentType?: string;
};
export type Resource = { status: number; headers: { name: string; value: string }[]; body: string };
export type Query = { id: number; submission: Submission };
export type Answer = { id: number; privateResult: Resource | null };
export function destination(raw: string) {
	if (typeof raw !== "string" || raw.length > 4096) throw new Error("Blocked");
	const url = new URL(raw);
	if (
		url.origin !== privateOrigin ||
		url.protocol !== "https:" ||
		url.username ||
		url.password ||
		url.href !== raw ||
		url.hash ||
		url.pathname.startsWith("//")
	)
		throw new Error("Blocked");
	return url;
}
const hostPair = /^__Host-[a-zA-Z0-9_-]+=[a-zA-Z0-9%._~+=/-]*$/;
// Accept different attribute orders, but never Domain, duplicate attributes,
// persistent cookies, or cookies that would also be visible to page script.
export function siteCookie(value: string) {
	if (value.length > 4096) return false;
	const [pair, ...parts] = value.split(/; */);
	const attrs = new Set(parts.map((p) => p.toLowerCase()));
	if (!pair || !hostPair.test(pair) || attrs.size !== parts.length) return false;
	if (!attrs.delete("secure") || !attrs.delete("httponly") || !attrs.delete("path=/")) return false;
	if (!attrs.delete("samesite=strict") && !attrs.delete("samesite=lax")) return false;
	attrs.delete("max-age=0");
	return attrs.size === 0;
}
export function validate(q: Submission) {
	const url = destination(q.url);
	if (
		q.cookie !== undefined &&
		(typeof q.cookie !== "string" || q.cookie.length > 4096 || !q.cookie.split("; ").every((c) => hostPair.test(c)))
	)
		throw new Error("Blocked");
	if (q.method === "POST") {
		if (
			q.origin !== privateOrigin ||
			q.contentType !== encoding ||
			typeof q.body !== "string" ||
			q.body.length > 8192 ||
			!/^[a-zA-Z0-9%&=+.*_-]+$/.test(q.body)
		)
			throw new Error("Blocked");
	} else if (q.method !== "GET" || q.body !== undefined) throw new Error("Blocked");
	return url;
}

// No clipboard, shortcuts, script, arbitrary address, attachment or inspection.
export function siteInput(command: { action: string; key?: string; text?: string }) {
	return (
		(command.action === "type" &&
			typeof command.text === "string" &&
			command.text.length <= 1024 &&
			!/\p{Cc}/u.test(command.text)) ||
		["back", "forward", "reload", "state", "mouse", "scroll"].includes(command.action) ||
		(command.action === "key" &&
			[
				"Backspace",
				"Delete",
				"Home",
				"End",
				"PageUp",
				"PageDown",
				"Tab",
				"Shift+Tab",
				"Enter",
				"Space",
				"ArrowUp",
				"ArrowDown",
				"ArrowLeft",
				"ArrowRight",
				"Escape",
			].includes(command.key ?? ""))
	);
}
