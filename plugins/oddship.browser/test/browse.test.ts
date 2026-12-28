import assert from "node:assert/strict";
import { test } from "node:test";
import { browseInput } from "../browse-policy.ts";
import { localAddresses, resolvePublic } from "../public-https.ts";
import { launcher, service } from "../sandbox.ts";
import { destination } from "../tunnel.ts";

test("CONNECT rejects credentials, syntax confusion, alternate ports, literals and reserved names", async () => {
	for (const a of [
		"a.b:80",
		"a.b:0443",
		"a.b:443/path",
		"a.b:443#",
		"a.b:443\n",
		"a.b@x.y:443",
		"127.1:443",
		"0x7f000001:443",
		"[::1]:443",
		"169.254.169.254:443",
		"localhost:443",
	])
		assert.throws(() => destination(a));
	for (const name of ["metadata.google.internal", "device.local", "host.ts.net", "home.lan"]) {
		assert.ok(!browseInput({ action: "navigate", url: `https://${name}` }));
		await assert.rejects(
			resolvePublic(destination(`${name}:443`), new AbortController().signal, localAddresses, async () =>
				assert.fail(),
			),
			/HTTPS/,
		);
	}
	const url = destination("www.iana.org:443");
	assert.equal(url, "https://www.iana.org/");
	for (const addr of [
		"10.0.0.2",
		"100.100.100.100",
		"169.254.169.254",
		"168.63.129.16",
		"127.0.0.1",
		"172.31.0.1",
		"192.168.1.1",
		"93.184.216.35",
	])
		await assert.rejects(
			resolvePublic(
				url,
				new AbortController().signal,
				() => new Set(["93.184.216.35"]),
				async () => ["93.184.216.34", addr],
			),
			/public/,
		);
});
test("only the private namespace gets a loopback proxy; broker requires the filtered launcher", () => {
	const worker = service(false, "browse"),
		broker = service(false, "connect-broker");
	assert.ok(worker.includes("--property=PrivateNetwork=yes"));
	assert.ok(worker.includes("--property=RestrictAddressFamilies=AF_UNIX AF_INET"));
	assert.ok(service(false).includes("--property=RestrictAddressFamilies=AF_UNIX"));
	assert.equal(launcher("connect-broker"), "/opt/oddship-browser/example-filter");
	assert.ok(broker.includes("--property=SystemCallFilter=~bind listen accept accept4"));
	assert.ok(broker.includes("--property=RestrictAddressFamilies=AF_INET"));
	for (const args of [worker, broker]) assert.ok(args.includes("--property=RuntimeMaxSec=20min"));
});
