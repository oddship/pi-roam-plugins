import assert from "node:assert/strict";
import { test } from "node:test";
import { exampleRequest, exampleUrl } from "../example-policy.ts";
import { launcher, service } from "../sandbox.ts";

test("only a fixed example GET can reach the isolated smoke-test broker", () => {
	const q = { url: exampleUrl, method: "GET" };
	assert.ok(exampleRequest(q));
	for (const change of [
		{ method: "POST" },
		{ cookie: "x" },
		{ body: "" },
		{ url: "https://example.org/?x" },
		{ url: "https://localhost/" },
		{ url: "https://example.org.evil.invalid/" },
	])
		assert.ok(!exampleRequest({ ...q, ...change }));
	const worker = service(false, "example"),
		broker = service(false, "example-broker");
	for (const args of [worker, broker]) assert.ok(args.includes("--property=RuntimeMaxSec=5min"));
	assert.ok(worker.includes("--property=PrivateNetwork=yes"));
	assert.ok(worker.includes("--property=RestrictAddressFamilies=AF_UNIX"));
	assert.ok(broker.includes("--property=RestrictNetworkInterfaces=eth0"));
	assert.ok(broker.includes("--property=SystemCallFilter=~bind listen accept accept4"));
	assert.ok(broker.includes("/opt/oddship-browser/example-broker.ts"));
	assert.ok(!broker.includes("/opt/oddship-browser/broker.ts"));
});

test("the example broker requires the eth0 filter launcher", () => {
	assert.equal(launcher("example-broker"), "/opt/oddship-browser/example-filter");
	for (const mode of ["example", "shared", "broker", "site", "synthetic-broker", "rehearsal"] as const)
		assert.equal(launcher(mode), "/usr/bin/systemd-run");
});
