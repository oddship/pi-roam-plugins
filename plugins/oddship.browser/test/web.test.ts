import assert from "node:assert/strict";
import type { request } from "node:https";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import type { Route } from "playwright";
import { decoder, encode, type Request, type WebAnswer } from "../pipe.ts";
import { download, pinned, publicHttps } from "../public-https.ts";
import { SandboxPool } from "../sandbox.ts";
import { webRoutes } from "../web-route.ts";

const url = "https://www.example.org/page?q=test#hash";
const signal = new AbortController().signal;
const ok = { status: 200, body: "SGk=", headers: { "content-type": "text/plain" } };
test("deny non-public schemes, ports, credentials and local names before DNS, reject all mixed answers", async () => {
	let queries = 0;
	const lookup = async () => {
		queries++;
		return ["93.184.216.34"];
	};
	const read = async () => ok;
	for (const raw of [
		"http://example.org",
		"https://user@example.org",
		"https://example.org:444",
		"https://localhost",
		"https://127.1",
		"https://0x7f000001",
		"https://[::ffff:127.0.0.1]",
		"https://a.local",
		"https://a.ts.net",
		"https://metadata.google.internal",
		"https://fixture.invalid",
		"file:///tmp/x",
	])
		await assert.rejects(publicHttps(raw, signal, lookup, read), /HTTPS/);
	assert.equal(queries, 0);
	for (const ip of [
		"0.0.0.0",
		"10.0.0.1",
		"100.100.100.100",
		"127.0.0.1",
		"169.254.169.254",
		"172.31.0.2",
		"192.168.10.1",
		"198.19.1.1",
		"192.0.2.1",
		"203.0.113.1",
		"225.1.1.1",
		"255.255.255.255",
		"::1",
	])
		await assert.rejects(
			publicHttps(url, signal, async () => ["93.184.216.34", ip], read),
			/public/,
		);
	await publicHttps(url, signal, lookup, async (u, ip, s) => {
		const opts = pinned(u, ip, s);
		assert.equal(opts.hostname, "93.184.216.34");
		assert.equal(opts.servername, "www.example.org");
		assert.equal(opts.headers.Host, opts.servername);
		assert.equal(opts.path, "/page?q=test");
		assert.equal(opts.agent, false);
		assert.equal(opts.rejectUnauthorized, true);
		return ok;
	});
	assert.equal(queries, 1);
});
test("synthetic HTTPS responses strip cookies, restrict capture, cap data and never follow a redirect", async () => {
	function mock(statusCode: number, headers: Record<string, string>, body: string) {
		const transport = ((_: unknown, receive: (r: PassThrough) => void) => {
			const req = new PassThrough();
			req.on("finish", () => {
				const res = Object.assign(new PassThrough(), { statusCode, headers, complete: true });
				receive(res);
				res.end(body);
			});
			return req;
		}) as unknown as typeof request;
		return download(new URL(url), "93.184.216.34", signal, transport);
	}
	const resource = await mock(200, { "set-cookie": "secret", "content-type": "text/plain" }, "Hi");
	assert.equal(resource.body, ok.body);
	assert.equal(resource.headers["set-cookie"], undefined);
	assert.equal(resource.headers["access-control-allow-origin"], "");
	assert.match(resource.headers["permissions-policy"]!, /display-capture=\(\)/);
	assert.equal((await mock(302, { location: "/other" }, "")).headers.location, "https://www.example.org/other");
	await assert.rejects(mock(302, { location: "https://127.0.0.1/" }, ""));
	await assert.rejects(mock(200, {}, "x".repeat(2 * 1024 * 1024 + 1)));
	await assert.rejects(mock(200, { "content-encoding": "gzip" }, ""));
});
test("private pipe mediates GET only during a person grant, independent of pause; stop cancels in-flight traffic", async (t) => {
	const person = { project: "A", conversation: "main", agent: false };
	const agent = { ...person, agent: true };
	let reviewed = false;
	let calls = 0;
	let pending: AbortSignal | undefined;
	const stdin = new PassThrough(),
		stdout = new PassThrough();
	const routes = webRoutes((query) => stdout.write(encode(query)));
	stdin.on(
		"data",
		decoder<Request | WebAnswer>((packet) => {
			if ("resource" in packet) routes.answer(packet);
			else stdout.write(encode({ id: packet.id, reply: {} }));
		}),
	);
	const pool = new SandboxPool(
		() => ({ stdin, stdout, onFailure: () => {} }),
		() => reviewed,
		async (_, s) => {
			if (++calls === 2) {
				pending = s;
				await new Promise((resolve) => s.addEventListener("abort", resolve, { once: true }));
			}
			return ok;
		},
	);
	t.after(() => pool.close());
	async function page(method = "GET") {
		let result = "";
		await routes.route({
			request: () => ({ url: () => url, method: () => method }),
			abort: () => {
				result = "blocked";
			},
			fulfill: ({ body }: { body: Buffer }) => {
				result = body.toString();
			},
		} as unknown as Route);
		return result;
	}
	const enable = { action: "web", enabled: true } as const;
	await pool.run(agent, { action: "navigate", url: "https://fixture.invalid/" });
	await assert.rejects(pool.run(person, enable), /unavailable/);
	reviewed = true;
	await assert.rejects(pool.run(agent, enable), /reserved/);
	assert.equal(await page(), "blocked");
	assert.equal(calls, 0);
	await pool.run(person, enable);
	await pool.run({ ...person, project: "B" }, { action: "web", enabled: false });
	await assert.rejects(pool.run({ ...agent, project: "B" }, { action: "navigate", url }), /Offline/);
	await pool.run({ ...agent, conversation: "other" }, { action: "navigate", url });
	assert.equal(await page("POST"), "blocked");
	assert.equal(await page(), "Hi");
	assert.equal(calls, 1);
	await pool.run(person, { action: "pause" });
	const inFlight = page();
	await pool.run(person, { action: "web", enabled: false });
	assert.equal(pending?.aborted, true);
	assert.equal(await inFlight, "blocked");
	assert.equal(await page(), "blocked");
	assert.equal(calls, 2);
	await assert.rejects(pool.run(agent, { action: "read" }), /paused/);
	await pool.run(person, enable);
	await pool.run(person, { action: "web", enabled: false });
	pool.forget("A");
	await assert.rejects(pool.run(agent, { action: "navigate", url }), /Offline/);
});

test("Stop Web drains a burst without passing queued requests to a later grant", async (t) => {
	const stdin = new PassThrough(),
		stdout = new PassThrough();
	const answers: WebAnswer[] = [];
	stdin.on(
		"data",
		decoder<WebAnswer>((packet) => answers.push(packet)),
	);
	const calls: AbortSignal[] = [];
	const pool = new SandboxPool(
		() => ({ stdin, stdout, onFailure: () => {} }),
		() => true,
		async (_, signal) => {
			calls.push(signal);
			await new Promise((resolve) => signal.addEventListener("abort", resolve, { once: true }));
			return ok;
		},
	);
	t.after(() => pool.close());
	const person = { project: "A", conversation: "main", agent: false };
	const open = pool.run(person, { action: "tabs" });
	stdout.write(encode({ id: 1, reply: {} }));
	await open;
	const grant = (enabled: boolean) => pool.run(person, { action: "web", enabled });
	await grant(true);
	for (let id = 1; id <= 11; id++) stdout.write(encode({ id, fetchUrl: url }));
	assert.equal(calls.length, 8);
	await Promise.all([grant(false), grant(true)]);
	await new Promise((resolve) => setImmediate(resolve));
	assert.equal(calls.length, 8);
	assert.ok(calls.every((s) => s.aborted));
	assert.equal(answers.filter((a) => a.resource === null).length, 11);
});

test("reviewed sessions start Web on first agent navigation; explicit offline survives a fresh pool", async (t) => {
	const key = "session-A";
	const person = { project: key, conversation: "main", agent: false };
	const agent = { ...person, agent: true };
	const offline = new Set<string>();
	const prefs = {
		offline: (k: string) => offline.has(k),
		setOffline: (k: string, v: boolean) => (v ? offline.add(k) : offline.delete(k)),
	};
	function fresh() {
		const pool = new SandboxPool(
			() => {
				const stdin = new PassThrough(),
					stdout = new PassThrough();
				stdin.on(
					"data",
					decoder<Request>((p) => stdout.write(encode({ id: p.id, reply: {} }))),
				);
				return { stdin, stdout, onFailure: () => {} };
			},
			() => true,
			async () => ok,
			prefs,
		);
		t.after(() => pool.close());
		return pool;
	}
	const a = fresh();
	await a.run(agent, { action: "navigate", url });
	await a.run(person, { action: "web", enabled: false });
	a.close();
	const b = fresh();
	await assert.rejects(b.run(agent, { action: "navigate", url }), /Offline/);
	await b.run({ ...agent, project: "session-B" }, { action: "navigate", url });
	await b.run(person, { action: "tabs" });
	await b.run(person, { action: "web", enabled: true });
	await b.run(agent, { action: "navigate", url });
});
