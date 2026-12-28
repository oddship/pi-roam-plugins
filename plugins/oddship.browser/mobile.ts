import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { lstatSync } from "node:fs";
import type { Duplex } from "node:stream";

// Only the separately reviewed, root-installed candidate. Never execute a checkout.
export function mobile(scope: string, close: () => void) {
	const dir = "/opt/oddship-mobile";
	for (const name of [
		"/opt",
		dir,
		...["mobile.py", "mobile_worker.py", "operator_display.py", "x11.py"].map((n) => `${dir}/${n}`),
	]) {
		const s = lstatSync(name);
		if (
			process.getuid?.() !== 0 ||
			s.uid !== 0 ||
			s.mode & 0o022 ||
			!(name === dir || name === "/opt" ? s.isDirectory() : s.isFile())
		)
			throw new Error("Unavailable");
	}
	const child = spawn("/usr/bin/python3", ["-I", "-B", `${dir}/mobile.py`], {
		env: { PATH: "/usr/bin:/bin", LANG: "C.UTF-8" },
		cwd: "/",
		stdio: ["pipe", "pipe", "ignore", "pipe"],
	});
	const transport = child.stdio[3] as Duplex;
	let phase = "starting";
	let link: string | undefined;
	let device: string | undefined;
	let tail = "";
	const deadline = setTimeout(close, 320000).unref();
	const idle = setTimeout(close, 190000).unref();
	for (const stream of [child, child.stdin!, child.stdout!, transport]) stream.on("error", close);
	child.once("exit", close);
	transport.once("close", close);
	child.stdout!.setEncoding("utf8").on("data", (chunk: string) => {
		tail += chunk;
		if (tail.length > 512) return close();
		while (tail.includes("\n")) {
			const line = tail.slice(0, tail.indexOf("\n"));
			tail = tail.slice(line.length + 1);
			const challenge = /^(pixel-web-[0-9a-f]{12}) (https:\/\/login\.tailscale\.com\/a\/[a-zA-Z0-9_-]{8,256})$/.exec(
				line,
			);
			if (phase === "starting" && challenge) {
				device = challenge[1];
				link = challenge[2];
				phase = "login";
			} else if (phase === "login" && line === "CHECKING") {
				phase = "checking";
				link = undefined;
			} else if (phase === "checking" && line === "READY") phase = "ready";
			else return close();
		}
	});
	child.stdin!.write(`${scope}\n`);
	return {
		id: randomUUID(),
		transport,
		poll() {
			idle.refresh();
			const once = link;
			link = undefined;
			return { phase, device, link: once };
		},
		attach() {
			clearTimeout(deadline);
			clearTimeout(idle);
		},
		stop() {
			clearTimeout(deadline);
			clearTimeout(idle);
			link = undefined;
			tail = "";
			child.stdin!.destroy();
			transport.destroy();
			child.stdout!.destroy();
			child.kill("SIGTERM");
		},
	};
}
