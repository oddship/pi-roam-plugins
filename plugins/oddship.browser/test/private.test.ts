import assert from "node:assert/strict";
import { PassThrough } from "node:stream";
import { test } from "node:test";
import { Handoffs } from "../handoff.ts";
import { encode } from "../pipe.ts";
import { pair } from "../private-pair.ts";
import { destination, encoding, privateOrigin, privateVersion, siteCookie, validate } from "../private-policy.ts";
import { launcher, service } from "../sandbox.ts";

test("closed origin and form policy on broker input and resolved redirects", () => {
	const url = `${privateOrigin}/choose`;
	const good = {
		url,
		method: "POST",
		contentType: encoding,
		body: "color=Blue",
		origin: privateOrigin,
		cookie: "__Host-sample=demo",
	};
	assert.equal(validate(good).href, url);
	assert.equal(destination(new URL("/done", url).href).origin, privateOrigin);
	for (const next of [
		"http://private.invalid/",
		"//other.invalid/",
		"https://private.invalid:8080/",
		"https://private.invalid@other.invalid/",
		"https://user@private.invalid/",
		"https://127.0.0.1/",
		"https://private.invalid./",
		"blob:https://private.invalid/x",
		"data:text/plain,none",
	])
		assert.throws(() => destination(new URL(next, url).href));
	for (const bad of [
		{ method: "PUT" },
		{ method: "GET" },
		{ origin: "" },
		{ contentType: "multipart/form-data" },
		{ body: "a".repeat(8193) },
		{ cookie: "other=a" },
		{ cookie: "__Host-sample=demo; other=a" },
		{ cookie: "__Host-sample=a\r\nX: y" },
		{ body: "raw value" },
	])
		assert.throws(() => validate({ ...good, ...bad }));
});

test("synthetic services have no public interfaces and no Web broker", () => {
	for (const mode of ["site", "synthetic-broker"] as const) {
		const args = service(false, mode);
		for (const flag of [
			"DynamicUser=yes",
			"PrivateNetwork=yes",
			"PrivateTmp=yes",
			"RuntimeMaxSec=5min",
			mode === "site" ? "RestrictAddressFamilies=AF_UNIX" : "RestrictAddressFamilies=AF_INET",
		])
			assert.ok(args.includes(`--property=${flag}`));
		assert.ok(!args.includes("/opt/oddship-browser/broker.ts"));
	}
});

test("private lease revocation closes both pipes, including pending requests; no reattachment", async (t) => {
	const child = () => ({ stdin: new PassThrough(), stdout: new PassThrough(), onFailure: () => {} });
	const worker = child(),
		broker = child();
	const leases = new Handoffs(() => pair(worker, broker), "site");
	t.after(() => leases.close());
	const scope = { agent: false, project: "A", conversation: "test" };
	const start = leases.begin("owner", scope);
	worker.stdout.write(encode({ id: 1, reply: { result: privateVersion } }));
	const id = await start;
	for (const key of ["a", "Control+c", "Meta+v"])
		await assert.rejects(leases.run("owner", scope, id, { action: "key", key }));
	leases.revoke("other", "A", id);
	leases.revoke("owner", "B", id);
	assert.ok(!worker.stdin.destroyed);
	const pending = leases.run("owner", scope, id, { action: "state" });
	worker.stdout.write(encode({ id: 1, submission: { url: `${privateOrigin}/`, method: "GET" } }));
	assert.ok(broker.stdin.readableLength > 0);
	leases.revoke("owner", "A", id);
	await assert.rejects(pending, /Unavailable/);
	await new Promise((resolve) => setImmediate(resolve));
	assert.ok(worker.stdin.destroyed && broker.stdin.destroyed);
	await assert.rejects(leases.run("owner", scope, id, { action: "state" }));
});

test("public site broker requires the filtered launcher and never inherits shared browser networking", () => {
	const args = service(false, "site-broker");
	assert.equal(launcher("site-broker"), "/opt/oddship-browser/example-filter");
	for (const property of [
		"RestrictNetworkInterfaces=eth0",
		"SystemCallFilter=~bind listen accept accept4",
		"RestrictAddressFamilies=AF_INET",
		"RestrictNamespaces=yes",
		"RuntimeMaxSec=5min",
	])
		assert.ok(args.includes(`--property=${property}`));
	assert.ok(args.some((a) => a.startsWith("--property=IPAddressDeny=")));
	assert.ok(args.includes("/opt/oddship-browser/private-broker.ts"));
	assert.ok(!args.includes("/opt/oddship-browser/broker.ts"));
});

test("host cookies accept reordered attributes but not broader scope or persistence", () => {
	const good = "__Host-test=abc; HttpOnly; SameSite=Lax; Secure; Path=/";
	assert.ok(siteCookie(good));
	assert.ok(siteCookie(`${good}; Max-Age=0`));
	for (const bad of ["Domain=private.invalid", "Max-Age=3600", "Path=/", "SameSite=None", "Secure"])
		assert.ok(!siteCookie(`${good}; ${bad}`));
	assert.ok(!siteCookie(good.replace("HttpOnly; ", "")));
});
