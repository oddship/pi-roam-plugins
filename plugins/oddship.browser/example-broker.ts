// Standalone DynamicUser service. No listener or host credentials.
import { readFileSync } from "node:fs";
import { decoder, encode, limit } from "./pipe.ts";
import { localAddresses, publicHttps } from "./public-https.ts";

const status = readFileSync("/proc/self/status", "utf8");
if (
	!process.getuid?.() ||
	!process.geteuid?.() ||
	!/^NoNewPrivs:\s+1$/m.test(status) ||
	!["CapEff", "CapPrm", "CapBnd", "CapAmb"].every((k) => new RegExp(`^${k}:\\s+0+$`, "m").test(status))
)
	process.exit(71);

import { exampleRequest, exampleUrl } from "./example-policy.ts";
import type { Query, Resource } from "./private-policy.ts";

// One fixed GET per process, not a general Web grant. Nothing from the packet
// controls the TLS destination, headers, path or request body.
let used = false;
async function serve({ id, submission }: Query) {
	if (used || !exampleRequest(submission)) process.exit(72);
	used = true;
	const result = await publicHttps(exampleUrl, AbortSignal.timeout(14000), undefined, undefined, localAddresses).catch(
		() => null,
	);
	if (!result || result.status !== 200 || !/^text\/html(?:;|$)/i.test(result.headers["content-type"] ?? ""))
		process.exit(73);
	const privateResult: Resource = {
		status: 200,
		body: result.body,
		headers: Object.entries({
			"content-type": "text/html; charset=utf-8",
			"cache-control": "no-store",
			"referrer-policy": "no-referrer",
			"permissions-policy": result.headers["permissions-policy"]!,
			"content-security-policy":
				"default-src 'none'; style-src 'unsafe-inline'; form-action 'none'; base-uri 'none'; frame-ancestors 'none'; sandbox",
		}).map(([name, value]) => ({ name, value })),
	};
	if (process.stdout.writableLength > limit) process.exit(74);
	process.stdout.write(encode({ id, privateResult }));
}
process.stdout.on("error", () => process.exit(75));
process.stdin
	.on("end", () => process.exit(0))
	.on("error", () => process.exit(76))
	.on(
		"data",
		decoder<Query>((q) => void serve(q)),
	);
