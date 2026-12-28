import { readFileSync, readlinkSync } from "node:fs";
import { Socket } from "node:net";

// Only the trusted parent can supply this one-shot grant and matching inherited
// descriptors. Never open a path, spawn a process or look up a unit for a viewer.
export function inheritedDisplay() {
	const spec = process.env.ODDSHIP_DISPLAY_V1;
	delete process.env.ODDSHIP_DISPLAY_V1;
	if (!spec || process.platform !== "linux") return;
	const match = /^(\d+):(\d+):(\d+):(\d+)$/.exec(spec);
	if (!match) return;
	const [, w, wi, r, ri] = match;
	function correct(fd: string, inode: string, mode: number) {
		return (
			Number(fd) > 2 &&
			readlinkSync(`/proc/self/fd/${fd}`) === `pipe:[${inode}]` &&
			(Number.parseInt(/^flags:\s*(\d+)$/m.exec(readFileSync(`/proc/self/fdinfo/${fd}`, "utf8"))?.[1] ?? "3", 8) &
				3) ===
				mode
		);
	}
	let input: Socket | undefined;
	try {
		if (wi === ri || !correct(w, wi, 1) || !correct(r, ri, 0)) return;
		input = new Socket({ fd: Number(w), readable: false, writable: true });
		const output = new Socket({ fd: Number(r), readable: true, writable: false });
		const write = input;
		const close = () => {
			write.destroy();
			output.destroy();
		};
		for (const stream of [write, output]) {
			stream.on("error", close);
			stream.once("close", close);
		}
		return { input: write, output, close };
	} catch {
		input?.destroy();
		return;
	}
}
