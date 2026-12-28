import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { test } from "node:test";
import type { Route } from "playwright";
import { rehearsalRoute } from "../rehearsal-route.ts";
import { webRoutes } from "../web-route.ts";

// jsdom's real cookie jar and successful-controls serialization, without a
// listener, Chromium process, DNS lookup, or network-capable test transport.
const { JSDOM, CookieJar } = createRequire(import.meta.url)("jsdom");
const origin = "https://fixture.invalid";
const root = `${origin}/`;
const submit = `${origin}/submit`;
const contentType = "application/x-www-form-urlencoded";
type Response = { body: string; headers?: Record<string, string> };
function profile(handle = rehearsalRoute()) {
	const jar = new CookieJar();
	const cookies = (url: string) =>
		jar
			.getCookiesSync(url)
			.map((c: { key: string; value: string; httpOnly: boolean; secure: boolean; sameSite: string }) => ({
				name: c.key,
				value: c.value,
				httpOnly: c.httpOnly,
				secure: c.secure,
				sameSite: c.sameSite === "strict" ? "Strict" : c.sameSite,
			}));
	async function request(
		url: string,
		options: {
			method?: string;
			body?: string;
			source?: string;
			type?: string;
			child?: boolean;
			jarCookies?: typeof cookies;
		} = {},
	) {
		const {
			method = "GET",
			body = "",
			source = origin,
			type = contentType,
			child = false,
			jarCookies = cookies,
		} = options;
		let response: Response | undefined;
		const frame = {
			parentFrame: () => (child ? {} : null),
			url: () => root,
			page: () => ({ context: () => ({ cookies: jarCookies }) }),
		};
		await handle({
			request: () => ({
				url: () => url,
				method: () => method,
				frame: () => frame,
				isNavigationRequest: () => true,
				headers: () => ({ origin: source, "content-type": type }),
				postDataBuffer: () => Buffer.from(body),
			}),
			abort: () => {},
			fulfill: (result: Response) => {
				response = result;
			},
		} as unknown as Route);
		const result = response as Response | undefined;
		const set = result?.headers?.["set-cookie"];
		if (set) jar.setCookieSync(set, url);
		return result;
	}
	return { jar, cookies, request };
}

test("private form: native encoding, isolated HttpOnly jars, one use and deletion", async (t) => {
	const a = profile(),
		b = profile();
	const first = await a.request(root);
	assert.ok(first);
	await b.request(root);
	assert.equal(a.cookies(root).length, 1);
	assert.equal(a.cookies("http://fixture.invalid/").length, 0);
	const { window } = new JSDOM(first.body, { url: root, cookieJar: a.jar });
	t.after(() => window.close());
	assert.equal(window.document.cookie, "");
	const form = window.document.forms[0] as HTMLFormElement;
	assert.equal(form.action, submit);
	assert.equal(form.method, "post");
	assert.equal(form.enctype, contentType);
	assert.equal(form.checkValidity(), false);
	(form.elements.namedItem("sample") as HTMLInputElement).value = "A + B & café";
	(form.elements.namedItem("color") as HTMLSelectElement).value = "Green";
	assert.ok(form.checkValidity());
	const body = new URLSearchParams(new window.FormData(form)).toString();
	assert.equal(body, "sample=A+%2B+B+%26+caf%C3%A9&color=Green");
	const post = { method: "POST", body };
	for (const override of [
		{ jarCookies: b.cookies },
		{ jarCookies: () => [] },
		{ source: "https://other.invalid" },
		{ child: true },
		{ type: "multipart/form-data" },
		{ body: "x".repeat(1025) },
		{ body: `${body}&sample=again` },
		{ method: "PUT" },
	])
		assert.ok(!(await a.request(submit, { ...post, ...override })));
	for (const url of ["https://other.invalid/submit", `${submit}?extra`, `${origin}/other`])
		assert.ok(!(await a.request(url, post)));
	const previous = a.cookies(root);
	const result = await a.request(submit, post);
	assert.ok(result?.body.includes("Done"));
	assert.ok(!JSON.stringify(result).includes("caf"));
	assert.equal(a.cookies(root).length, 0);
	assert.equal(b.cookies(root).length, 1);
	assert.ok(!(await a.request(submit, post)));
	assert.ok(!(await a.request(submit, { ...post, jarCookies: () => previous })));
	assert.ok((await b.request(submit, post))?.body.includes("Done"));
	assert.equal(b.cookies(root).length, 0);
});

test("shared fixture remains stateless and cannot submit the private form", async () => {
	const shared = profile(webRoutes(() => assert.fail("unexpected broker query")).route);
	assert.ok((await shared.request(root))?.body.includes("Offline fixture"));
	assert.equal(shared.cookies(root).length, 0);
	assert.ok(!(await shared.request(submit, { method: "POST", body: "sample=test&color=Blue" })));
});
