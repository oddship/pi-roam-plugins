// Standalone DynamicUser service. No listener or host credentials.
import { readFileSync } from "node:fs";
import { decoder, encode, limit, type WebQuery } from "./pipe.ts";
import { publicHttps } from "./public-https.ts";

const status = readFileSync("/proc/self/status", "utf8");
if (
	!process.getuid?.() ||
	!process.geteuid?.() ||
	!/^NoNewPrivs:\s+1$/m.test(status) ||
	!["CapEff", "CapPrm", "CapBnd", "CapAmb"].every((k) => new RegExp(`^${k}:\\s+0+$`, "m").test(status))
)
	process.exit(71);
let active = 0;
async function serve({ id, fetchUrl }: WebQuery) {
	if (++active > 8) process.exit(72);
	const resource = await publicHttps(fetchUrl, AbortSignal.timeout(14000)).catch(() => null);
	active--;
	if (process.stdout.writableLength > limit) process.exit(73);
	process.stdout.write(encode({ id, resource }));
}
process.stdout.on("error", () => process.exit(74));
process.stdin
	.on("end", () => process.exit(0))
	.on("error", () => process.exit(75))
	.on(
		"data",
		decoder<WebQuery>((q) => void serve(q)),
	);
