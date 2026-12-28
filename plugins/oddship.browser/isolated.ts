import { exampleUrl, exampleVersion } from "./example-policy.ts";
import { type Answer, privateOrigin, privateVersion, type Query, siteInput } from "./private-policy.ts";
// Standalone entry point in a reviewed, read-only /opt deployment. Never
// imported by a facet; load Playwright only after checking the boundary.

import { spawn } from "node:child_process";
import { lstatSync, mkdtempSync, readdirSync, readFileSync } from "node:fs";
import { Readable } from "node:stream";
import type { WebAnswer, WebQuery } from "./pipe.ts";
import { allowed, concurrency, decoder, encode, limit, type Request, type Response, rehearsalVersion } from "./pipe.ts";
import { rehearsalRoute } from "./rehearsal-route.ts";
import { webRoutes } from "./web-route.ts";

const uid = process.getuid?.();
const gid = process.getgid?.();
if (
	!uid ||
	uid !== process.geteuid?.() ||
	!gid ||
	gid !== process.getegid?.() ||
	process.getgroups?.().some((g) => g !== gid) ||
	process.stdin.isTTY ||
	process.stdout.isTTY
)
	process.exit(71);
const status = readFileSync("/proc/self/status", "utf8");
if (
	!/^NoNewPrivs:\s+1$/m.test(status) ||
	!["CapEff", "CapPrm", "CapBnd", "CapAmb"].every((k) => new RegExp(`^${k}:\\s+0+$`, "m").test(status))
)
	process.exit(72);
if (readdirSync("/sys/class/net").some((name) => name !== "lo")) process.exit(73);
for (const path of ["/opt", "/opt/google", "/opt/google/chrome", "/opt/google/chrome/chrome"]) {
	const s = lstatSync(path);
	if (s.uid !== 0 || s.mode & 0o6022 || s.isSymbolicLink()) process.exit(74);
}
process.umask(0o077);
const home = mkdtempSync("/tmp/odd-browser-");
process.chdir(home);
Object.assign(process.env, { HOME: home, TMPDIR: home, XDG_RUNTIME_DIR: home });
if (process.argv[3] === "browse") {
	await import("./browse-worker.ts");
	await new Promise(() => {});
}
const graphical = process.argv[2] === "graphical";
if (graphical) {
	// Private /tmp and network namespace isolate filesystem and abstract X sockets.
	const x = spawn(
		"/usr/bin/Xvfb",
		["-displayfd", "3", "-screen", "0", "1600x1000x24", "-nolisten", "tcp", "-noreset"],
		{ stdio: ["ignore", "ignore", "ignore", "pipe"] },
	);
	x.once("exit", () => process.exit(75));
	const deadline = setTimeout(() => process.exit(75), 5000);
	// Xvfb can write the display number and newline in separate chunks.
	let display = "";
	const channel = x.stdio[3];
	if (!(channel instanceof Readable)) process.exit(75);
	for await (const chunk of channel) {
		display += String(chunk);
		if (display.length > 6) process.exit(75);
		if (display.includes("\n")) break;
	}
	if (!/^\d+\n$/.test(display)) process.exit(75);
	clearTimeout(deadline);
	process.env.DISPLAY = `:${display.trim()}`;
}
const { BrowserEngine } = await import("./engine.ts");
const { chromium } = await import("playwright");
// Selected once by the server, never by a URL or browser command.
if (process.argv[3] === "site" && process.argv[4] !== privateOrigin) process.exit(79);
const example = process.argv[3] === "example" ? (await import("./example-route.ts")).exampleRoutes(send) : undefined;
const restricted =
	example ?? (process.argv[3] === "site" ? (await import("./private-route.ts")).privateRoutes(send) : undefined);
const web = process.argv[3] === undefined ? webRoutes(send) : undefined;
if (!web && !restricted && process.argv[3] !== "rehearsal") process.exit(79);
const engine = new BrowserEngine(
	home,
	chromium,
	undefined,
	graphical,
	restricted ? undefined : (web?.route ?? rehearsalRoute()),
	restricted?.attach,
);
let count = 0;
function send(response: Response | WebQuery | Query) {
	if (process.stdout.writableLength > limit) process.exit(76);
	process.stdout.write(encode(response));
}
async function run({ id, agent, conversation, command, picture }: Request) {
	try {
		allowed(command, agent);
		if (command.action === "paste" && command.picture && picture)
			command.picture.bytes = Uint8Array.from(Buffer.from(picture, "base64"));
		if (restricted) {
			if (agent || (command.action !== "navigate" && (example ? command.action !== "state" : !siteInput(command))))
				throw new Error();
			if (command.action === "navigate")
				command = { action: "navigate", url: example ? exampleUrl : `${privateOrigin}/` };
		}
		const reply = await engine.run({ project: "profile", conversation, agent }, command);
		if (example && command.action === "navigate") await example.verify();
		if (!web && command.action === "navigate")
			reply.result = example ? exampleVersion : restricted ? privateVersion : rehearsalVersion;
		if (restricted && reply.state) reply.state.tabs = [];
		const frame = reply.state?.frame;
		if (reply.state) delete reply.state.frame;
		send({ id, reply, frame: frame ? Buffer.from(frame).toString("base64") : undefined });
	} catch (error) {
		send({
			id,
			error: restricted
				? "Unavailable"
				: error instanceof Error
					? error.message.slice(0, 2000)
					: "Browser request failed",
		});
	} finally {
		count--;
	}
}
process.stdout.on("error", () => process.exit(77));
process.stdin
	.on("end", () => process.exit(0))
	.on("error", () => process.exit(77))
	.on(
		"data",
		decoder<Request | WebAnswer | Answer>((request) => {
			if ("privateResult" in request) return restricted?.answer(request);
			if ("resource" in request) return web?.answer(request);
			if (++count > concurrency) process.exit(78);
			void run(request);
		}),
	);
