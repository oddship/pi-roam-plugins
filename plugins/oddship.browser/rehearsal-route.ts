import { randomUUID } from "node:crypto";
import type { Route } from "playwright";

const origin = "https://fixture.invalid";
const name = "__Host-rehearsal";
const headers = {
	"content-type": "text/html; charset=utf-8",
	"cache-control": "no-store",
	"content-security-policy": "default-src 'none'; form-action 'self'; base-uri 'none'; frame-ancestors 'none'",
	"referrer-policy": "same-origin",
};
const form = `<!doctype html><title>Offline rehearsal</title>
<form method="post" action="/submit" autocomplete="off">
<label>Sample word <input name="sample" required maxlength="64"></label>
<label>Color <select name="color"><option>Blue</option><option>Green</option></select></label>
<button>Start</button></form>`;

const encoding = "application/x-www-form-urlencoded";
type Submission = { headers: { origin: string; "content-type": string; cookie: string }; body: Buffer };

// Model the wire request inside the worker. Never forward a browser header bag,
// accept an arbitrary destination or put these fields on the worker pipe.
async function submission(req: ReturnType<Route["request"]>): Promise<Submission | undefined> {
	if (
		req.url() !== `${origin}/submit` ||
		req.method() !== "POST" ||
		req.frame().url() !== `${origin}/` ||
		req.headers().origin !== origin ||
		req.headers()["content-type"] !== encoding
	)
		return;
	const body = req.postDataBuffer();
	if (!body || body.length > 1024) return;
	// Chromium may intercept before adding Cookie. Use only this profile's
	// URL-matched jar after requiring an exact same-origin top-level form POST.
	const cookies = await req.frame().page().context().cookies(req.url());
	const cookie = cookies.find((c) => c.name === name && c.httpOnly && c.secure && c.sameSite === "Strict");
	if (!cookie) return;
	return { headers: { origin, "content-type": encoding, cookie: `${name}=${cookie.value}` }, body };
}

// A mock HTTP origin. One challenge per disposable worker. No network fallback,
// query strings, diagnostics or echoed input.
export function rehearsalRoute() {
	let challenge: string | undefined;
	return async (route: Route) => {
		const req = route.request();
		const block = () => route.abort("blockedbyclient");
		if (!req.isNavigationRequest() || req.frame().parentFrame()) return block();
		const respond = (body: string, value: string) =>
			route.fulfill({
				status: 200,
				headers: {
					...headers,
					"set-cookie": `${name}=${value}; Path=/; Secure; HttpOnly; SameSite=Strict${value ? "" : "; Max-Age=0"}`,
				},
				body,
			});
		if (req.url() === `${origin}/` && req.method() === "GET") {
			challenge = randomUUID();
			return respond(form, challenge);
		}
		const post = await submission(req);
		if (!post || !challenge || post.headers.cookie !== `${name}=${challenge}`) return block();
		const fields = new URLSearchParams(post.body.toString("utf8"));
		const sample = fields.get("sample");
		if (fields.size !== 2 || !sample || sample.length > 64 || !["Blue", "Green"].includes(fields.get("color") ?? ""))
			return block();
		challenge = undefined;
		return respond("<!doctype html><title>Offline rehearsal complete</title><p>Done</p>", "");
	};
}
