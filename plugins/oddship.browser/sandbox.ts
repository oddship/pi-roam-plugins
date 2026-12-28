import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync, lstatSync, readFileSync } from "node:fs";
import type { Readable, Writable } from "node:stream";
import { denied } from "./denied.ts";
import { allowed, concurrency, decoder, encode, limit, type Response, type WebAnswer, type WebQuery } from "./pipe.ts";
import { pair } from "./private-pair.ts";
import { localSite, privateOrigin } from "./private-policy.ts";
import type { Access, Command, Reply } from "./protocol.ts";

const runtime = "/opt/oddship-browser";
const failure =
	"Isolated Chrome unavailable. Check the reviewed Linux worker installation, systemd and Chrome sandbox.";
type Mode =
	| "browse"
	| "connect-broker"
	| "shared"
	| "rehearsal"
	| "broker"
	| "site"
	| "site-broker"
	| "synthetic-broker"
	| "example"
	| "example-broker";
export function launcher(mode: Mode) {
	return mode === "example-broker" || mode === "site-broker" || mode === "connect-broker"
		? `${runtime}/example-filter`
		: "/usr/bin/systemd-run";
}
export function service(graphical: boolean, mode: Mode = "shared") {
	const broker = mode === "broker" || mode === "example-broker" || mode === "site-broker" || mode === "connect-broker";
	const properties = [
		"DynamicUser=yes",
		"NoNewPrivileges=yes",
		"CapabilityBoundingSet=",
		...(broker
			? [
					"RestrictNetworkInterfaces=eth0",
					`IPAddressDeny=${denied.join(" ")}`,
					...(mode === "example-broker" || mode === "site-broker" || mode === "connect-broker"
						? [
								"RestrictAddressFamilies=AF_INET",
								"SystemCallFilter=~bind listen accept accept4",
								"SystemCallErrorNumber=EPERM",
							]
						: ["RestrictAddressFamilies=AF_INET AF_NETLINK"]),
					"SocketBindDeny=any",
					"RestrictNamespaces=yes",
				]
			: [
					"PrivateNetwork=yes",
					...(mode === "synthetic-broker" ? ["RestrictNamespaces=yes"] : []),
					mode === "browse"
						? "RestrictAddressFamilies=AF_UNIX AF_INET"
						: mode === "synthetic-broker"
							? "RestrictAddressFamilies=AF_INET"
							: "RestrictAddressFamilies=AF_UNIX",
				]),
		"PrivateDevices=yes",
		"PrivateIPC=yes",
		"PrivateTmp=yes",
		"ProtectHome=yes",
		"ProtectSystem=strict",
		"ProtectProc=invisible",
		"ProtectControlGroups=yes",
		"ProtectKernelTunables=yes",
		"ProtectKernelModules=yes",
		"ProtectKernelLogs=yes",
		"RestrictSUIDSGID=yes",
		// Mask host trees with empty, inaccessible mounts. InaccessiblePaths on /run
		// can hide systemd’s own inaccessible mount sources during namespace setup.
		"TemporaryFileSystem=/run:ro,mode=000 /var/lib:ro,mode=000 /var/log:ro,mode=000 /srv:ro,mode=000",
		"UMask=0077",
		"TasksMax=256",
		broker || mode === "synthetic-broker" ? "MemoryMax=256M" : "MemoryMax=1G",
		mode === "browse" || mode === "connect-broker"
			? "RuntimeMaxSec=20min"
			: mode.startsWith("site") || mode === "synthetic-broker" || mode.startsWith("example")
				? "RuntimeMaxSec=5min"
				: "RuntimeMaxSec=1h",
		"KillMode=control-group",
		"TimeoutStopSec=3s",
		"LimitCORE=0",
	];
	return [
		"--quiet",
		"--pipe",
		"--wait",
		"--collect",
		"--service-type=exec",
		`--unit=odd-browser-${randomBytes(10).toString("hex")}`,
		...properties.map((p) => `--property=${p}`),
		"--",
		"/usr/bin/env",
		"-i",
		"PATH=/usr/bin:/bin",
		"LANG=C.UTF-8",
		`${runtime}/node`,
		...(mode === "synthetic-broker" || mode === "site-broker"
			? [`${runtime}/private-broker.ts`, privateOrigin, mode]
			: broker
				? [
						`${runtime}/${mode === "connect-broker" ? "connect-broker" : mode === "example-broker" ? "example-broker" : "broker"}.ts`,
					]
				: [`${runtime}/isolated.ts`, graphical ? "graphical" : "headless"]),
		...(mode === "site"
			? [mode, privateOrigin]
			: mode === "browse" || mode === "rehearsal" || mode === "example"
				? [mode]
				: []),
	];
}
export type Transport = { stdin: Writable; stdout: Readable; onFailure: (fail: () => void) => void };
export function startRehearsal() {
	return start("rehearsal");
}
export function startSite() {
	return startPair("site");
}
export function startExample() {
	return startPair("example");
}
export function startBrowse() {
	return startPair("browse");
}
function startPair(mode: "site" | "example" | "browse") {
	const worker = start(mode);
	try {
		return pair(
			worker,
			start(
				mode === "browse"
					? "connect-broker"
					: mode === "example"
						? "example-broker"
						: localSite
							? "synthetic-broker"
							: "site-broker",
			),
			mode === "browse",
		);
	} catch {
		worker.stdin.on("error", () => {}).destroy();
		worker.stdout.destroy();
		worker.onFailure(() => {});
		throw new Error(failure);
	}
}
function start(mode: Mode = "shared"): Transport & { unit: string } {
	const broker = mode === "broker" || mode === "example-broker" || mode === "site-broker" || mode === "connect-broker";
	if (process.platform !== "linux" || process.getuid?.() !== 0 || process.geteuid?.() !== 0) throw new Error(failure);
	const graphical = existsSync(`${runtime}/graphical`);
	for (const path of [
		"/opt",
		runtime,
		`${runtime}/node`,
		`${runtime}/isolated.ts`,
		`${runtime}/enabled`,
		...(mode === "browse" || mode === "connect-broker"
			? [
					"connect-v1",
					"web-v2",
					"example-filter",
					"browse-worker.ts",
					"browse-policy.ts",
					"connect-proxy.ts",
					"connect-broker.ts",
					"tunnel.ts",
					"denied.ts",
					"public-https.ts",
				].map((name) => `${runtime}/${name}`)
			: []),
		...(mode.startsWith("example")
			? [
					"example-v1",
					"example-filter",
					"web-v2",
					"example-policy.ts",
					"example-route.ts",
					"example-broker.ts",
					"public-https.ts",
					"denied.ts",
				].map((name) => `${runtime}/${name}`)
			: []),
		...(mode.startsWith("site") || mode === "synthetic-broker"
			? [
					"site-v2",
					"public-https.ts",
					"denied.ts",
					...(!localSite ? ["example-filter", "web-v2", "site-public-origin"] : []),
					"private-broker.ts",
					"private-route.ts",
					"private-policy.ts",
					"private-https.ts",
					"private-fixture.ts",
				].map((name) => `${runtime}/${name}`)
			: []),
		...(mode === "rehearsal" ? [`${runtime}/rehearsal-route.ts`] : []),
		...(broker ? [`${runtime}/broker.ts`, `${runtime}/web-v2`] : []),
	]) {
		const s = lstatSync(path, { throwIfNoEntry: false });
		if (
			!s ||
			s.uid !== 0 ||
			s.mode & 0o022 ||
			s.isSymbolicLink() ||
			(!(path === runtime || path === "/opt") && !s.isFile())
		)
			throw new Error(failure);
	}
	// An old local test gate or a different public build is not consent for egress.
	if (
		!localSite &&
		mode.startsWith("site") &&
		readFileSync(`${runtime}/site-public-origin`, "utf8") !== `${privateOrigin}\n`
	)
		throw new Error(failure);
	const args = service(graphical, mode);
	const child = spawn(launcher(mode), args, {
		cwd: "/",
		env: { PATH: "/usr/bin:/bin", LANG: "C" },
		stdio: ["pipe", "pipe", "ignore"],
	});
	return {
		unit: `${args.find((arg) => arg.startsWith("--unit="))!.slice(7)}.service`,
		stdin: child.stdin,
		stdout: child.stdout,
		onFailure(fail) {
			child.once("error", fail);
			child.once("exit", fail);
		},
	};
}
function reviewedWeb() {
	const marker = lstatSync(`${runtime}/web-v2`, { throwIfNoEntry: false });
	return !!marker && marker.uid === 0 && !(marker.mode & 0o022) && marker.isFile();
}
type Fetch = (url: string, signal: AbortSignal) => Promise<WebAnswer["resource"]>;
// One private pipe per Web lifetime. Destroying the pipe ends all outstanding requests.
function brokerFetch(grant: AbortSignal): Fetch {
	let transport: Transport | undefined;
	let next = 0;
	const waiting = new Map<number, (value: WebAnswer["resource"]) => void>();
	function close() {
		transport?.stdin.destroy();
		transport?.stdout.destroy();
		transport = undefined;
		for (const resolve of waiting.values()) resolve(null);
		waiting.clear();
	}
	grant.addEventListener("abort", close, { once: true });
	return async (fetchUrl, signal) => {
		grant.throwIfAborted();
		if (!transport) {
			const child = start("broker");
			transport = child;
			const fail = () => {
				if (child === transport) close();
			};
			child.onFailure(fail);
			child.stdin.on("error", fail);
			const parse = decoder<WebAnswer>(({ id, resource }) => {
				waiting.get(id)?.(resource);
				waiting.delete(id);
			});
			child.stdout
				.on("error", fail)
				.on("end", fail)
				.on("close", fail)
				.on("data", (chunk: Buffer) => {
					try {
						parse(chunk);
					} catch {
						fail();
					}
				});
		}
		const child = transport;
		const id = ++next;
		return new Promise((resolve) => {
			const timeout = () => {
				if (waiting.has(id)) close();
			};
			signal.addEventListener("abort", timeout, { once: true });
			waiting.set(id, (result) => {
				signal.removeEventListener("abort", timeout);
				resolve(result);
			});
			child.stdin.write(encode({ id, fetchUrl }));
		});
	};
}
export interface Preferences {
	offline(key: string): boolean;
	setOffline(key: string, offline: boolean): void;
}
function memory(): Preferences {
	const keys = new Set<string>();
	return { offline: (key) => keys.has(key), setOffline: (key, value) => (value ? keys.add(key) : keys.delete(key)) };
}
class Session {
	private grant?: AbortController;
	private fetching = 0;
	private queue: (() => void)[] = [];
	private fetch?: Fetch;
	get online() {
		return !!this.grant;
	}
	web(enabled: boolean) {
		if (enabled) {
			if (!this.grant) {
				this.grant = new AbortController();
				this.fetch = this.override ?? brokerFetch(this.grant.signal);
			}
		} else {
			this.grant?.abort();
			this.grant = undefined;
			for (const wake of this.queue.splice(0)) wake();
		}
	}
	private async resource({ id, fetchUrl }: WebQuery) {
		const grant = this.grant;
		let resource = null;
		// Hold a bounded burst of subresources here, not in Chrome. A queued
		// request must never inherit a later grant after Stop Web.
		if (grant && this.fetching >= 8 && this.queue.length < 56)
			await new Promise<void>((wake) => this.queue.push(wake));
		if (
			grant &&
			grant === this.grant &&
			this.fetching < 8 &&
			typeof fetchUrl === "string" &&
			fetchUrl.length <= 8192
		) {
			this.fetching++;
			try {
				const result = await this.fetch!(fetchUrl, AbortSignal.any([grant.signal, AbortSignal.timeout(15000)]));
				if (grant === this.grant) resource = result;
			} catch {
				/* No host diagnostics or resolver details cross the pipe. */
			} finally {
				this.fetching--;
				this.queue.shift()?.();
			}
		}
		if (this.dead) return;
		if (this.transport.stdin.writableLength > limit) throw new Error("Browser pipe congested");
		this.transport.stdin.write(encode({ id, resource }));
	}

	private next = 0;
	private pending = new Map<
		number,
		{ resolve: (r: Reply) => void; reject: (e: Error) => void; timer: NodeJS.Timeout }
	>();
	private transport: Transport;
	private dead = false;
	private remove: () => void;
	private override?: Fetch;
	constructor(transport: Transport, remove: () => void, fetch?: Fetch) {
		this.override = fetch;
		this.transport = transport;
		this.remove = remove;
		const fail = () => this.close();
		const parse = decoder<Response | WebQuery>((packet) => {
			if ("fetchUrl" in packet) {
				void this.resource(packet).catch(fail);
				return;
			}
			const { id, error, reply, frame } = packet;
			const p = this.pending.get(id);
			if (!p) throw new Error("Unknown response");
			if (frame !== undefined) {
				if (typeof frame !== "string" || !reply?.state) throw new Error("Invalid frame");
				reply.state.frame = Uint8Array.from(Buffer.from(frame, "base64"));
			}
			if (!reply && typeof error !== "string") throw new Error("Invalid reply");
			clearTimeout(p.timer);
			this.pending.delete(id);
			if (reply) p.resolve(reply);
			else p.reject(new Error(error));
		});
		transport.onFailure(fail);
		transport.stdin.on("error", fail);
		transport.stdout
			.on("error", fail)
			.on("close", fail)
			.on("end", fail)
			.on("data", (data: Buffer) => {
				try {
					parse(data);
				} catch {
					fail();
				}
			});
	}
	close() {
		if (this.dead) return;
		this.dead = true;
		this.web(false);
		this.remove();
		// EOF terminates the worker; systemd kills any remaining children as a group.
		this.transport.stdin.destroy();
		this.transport.stdout.destroy();
		for (const p of this.pending.values()) {
			clearTimeout(p.timer);
			p.reject(new Error(failure));
		}
		this.pending.clear();
	}
	async run({ agent, conversation }: Access, command: Command): Promise<Reply> {
		if (this.dead) throw new Error(failure);
		if (this.pending.size >= concurrency && command.action === "pause") {
			this.close();
			throw new Error(failure);
		}
		if (this.pending.size >= concurrency && command.action !== "pause") throw new Error("Browser is busy");
		const id = ++this.next;
		const image = command.action === "paste" ? command.picture : undefined;
		const data = encode({
			id,
			agent,
			conversation,
			command: image ? ({ ...command, picture: { type: image.type, bytes: new Uint8Array() } } as Command) : command,
			picture: image ? Buffer.from(image.bytes).toString("base64") : undefined,
		});
		return new Promise((resolve, reject) => {
			const timer = setTimeout(() => this.close(), 60000).unref();
			this.pending.set(id, { resolve, reject, timer });
			try {
				this.transport.stdin.write(data);
			} catch {
				this.close();
			}
		});
	}
}
export class SandboxPool {
	private sessions = new Map<string, Session>();
	private launch: () => Transport;
	private closed = false;
	// A worker can time out while the pane is paused. Never implicitly resume
	// an agent, even when the next call needs an entirely new profile.
	private paused = new Map<string, symbol>();
	private resumed = new Set<string>();
	private loadedAt: number;
	private privateNavigation: boolean;
	private reviewed: () => boolean;
	private fetch?: Fetch;
	private preferences: Preferences;
	constructor(
		launch: () => Transport = start,
		reviewed = reviewedWeb,
		fetch?: Fetch,
		preferences: Preferences = memory(),
		loadedAt = 0,
		privateNavigation = false,
	) {
		this.loadedAt = loadedAt;
		this.privateNavigation = privateNavigation;
		this.preferences = preferences;
		this.reviewed = reviewed;
		this.fetch = fetch;
		this.launch = launch;
	}
	async run(scope: Access, command: Command, requireExisting = false): Promise<Reply> {
		if (this.closed || scope.machine) throw new Error("Only local isolated sessions are supported");
		allowed(command, scope.agent);
		const key = scope.project;
		// Pause state cannot be recovered from a previous server facet. Require
		// manual resume for pre-existing sessions and unknown ID formats.
		if (this.loadedAt && !this.resumed.has(key) && !this.paused.has(key)) {
			const uuid = /^([a-f0-9]{8})-([a-f0-9]{4})-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.exec(key);
			if (!uuid || Number.parseInt(`${uuid[1]}${uuid[2]}`, 16) <= this.loadedAt) this.paused.set(key, Symbol());
		}
		const pause = this.paused.get(key);
		if (pause && scope.agent) throw new Error("Pi is paused in this browser. Wait for a person to resume it.");
		let session = this.sessions.get(scope.project);
		if (requireExisting && !session) throw new Error(failure);
		if (command.action === "web") {
			if (command.enabled && (!session || !this.reviewed()))
				throw new Error("Web is unavailable. Check the reviewed Web worker installation.");
			if (!command.enabled) session?.web(false);
			this.preferences.setOffline(key, !command.enabled);
			if (command.enabled) session?.web(true);
			return {};
		}
		const online = session?.online ?? (this.reviewed() && !this.preferences.offline(key));
		if ((command.action === "navigate" || command.action === "new") && command.url) {
			const url = new URL(command.url);
			if (url.href !== "about:blank" && url.origin !== "https://fixture.invalid") {
				if (!online && !this.privateNavigation)
					throw new Error("Offline. A person can enable Web for this session.");
				if (url.protocol !== "https:" || url.port || url.username || url.password)
					throw new Error("Use a public HTTPS address.");
			}
		}
		if (!session) {
			if (this.sessions.size >= 4) throw new Error("Isolated browser limit reached");
			session = new Session(this.launch(), () => this.sessions.delete(scope.project), this.fetch);
			session.web(online);
			this.sessions.set(scope.project, session);
			if (pause && command.action !== "pause") {
				const fresh = session;
				void fresh.run(scope, { action: "pause" }).catch(() => fresh.close());
			}
		}
		if (command.action === "pause") this.paused.set(key, Symbol());
		const reply = await session.run(scope, command);
		if (reply.state) reply.state.web = session.online;
		if (command.action === "resume" && this.paused.get(key) === pause) {
			this.resumed.add(key);
			this.paused.delete(key);
		}
		if (scope.agent && this.paused.has(key)) throw new Error("Pi is paused in this browser.");
		return reply;
	}
	forget(key: string) {
		this.resumed.delete(key);
		this.paused.delete(key);
		this.sessions.get(key)?.close();
	}
	close() {
		this.closed = true;
		this.paused.clear();
		this.resumed.clear();
		for (const session of this.sessions.values()) session.close();
	}
}
