import { readdirSync, readFileSync } from "node:fs";
import { decoder, encode, limit } from "./pipe.ts";
import { fixture } from "./private-fixture.ts";
import { exchange } from "./private-https.ts";
import { localSite, privateOrigin, type Query } from "./private-policy.ts";

const status = readFileSync("/proc/self/status", "utf8");
if (
	!process.getuid?.() ||
	!process.geteuid?.() ||
	!/^NoNewPrivs:\s+1$/m.test(status) ||
	!["CapEff", "CapPrm", "CapBnd", "CapAmb"].every((k) => new RegExp(`^${k}:\\s+0+$`, "m").test(status)) ||
	process.argv[2] !== privateOrigin ||
	process.argv[3] !== (localSite ? "synthetic-broker" : "site-broker") ||
	(localSite && readdirSync("/sys/class/net").some((name) => name !== "lo"))
)
	process.exit(71);
process.umask(0o077);
process.stdout.on("error", () => process.exit(72));
const ready = localSite ? fixture() : undefined;
let active = false,
	remaining = 100;
async function serve({ id, submission }: Query) {
	if (active || --remaining < 0) process.exit(73);
	active = true;
	const peer = (await ready)?.peer;
	const privateResult = await exchange(peer, submission, AbortSignal.timeout(8000)).catch(() => null);
	active = false;
	if (process.stdout.writableLength > limit) process.exit(74);
	process.stdout.write(encode({ id, privateResult }));
}
process.stdin
	.on("end", () => process.exit(0))
	.on("error", () => process.exit(75))
	.on(
		"data",
		decoder<Query>((q) => void serve(q)),
	);
