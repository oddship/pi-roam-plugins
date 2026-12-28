import { useCallback, useEffect, useRef, useState } from "react";
import styles from "./pane.module.css";
import type { Command, Reply } from "./protocol.ts";
import { Screen } from "./screen.tsx";
import { type Run, useBrowser } from "./use-browser.ts";
import { xInput } from "./x11-input.ts";

type Mobile = {
	start: () => Promise<string>;
	poll: (id: string) => Promise<{ phase: string; device?: string; link?: string; viewer?: string }>;
	cancel: (id: string) => Promise<void>;
};
type Props = {
	mobile?: Mobile;
	begin: () => Promise<string>;
	request: (id: string, command?: Command) => Promise<Reply>;
};
// Mount only in the initiating owner's private tree, keyed by connection.
export function X11View({ begin, request, mobile }: Props) {
	const [phase, setPhase] = useState<"ready" | "review" | "login" | "waiting" | "starting" | "active" | "ended">(
		"ready",
	);
	const [device, setDevice] = useState("");
	const attempt = useRef<
		{ id?: string; link?: string; cancel: Mobile["cancel"]; timer?: number; outside?: boolean } | undefined
	>(undefined);
	const root = useRef<HTMLDivElement>(null);
	const lease = useRef<{ id?: string; send: Props["request"] } | undefined>(undefined);
	const stop = useCallback(() => {
		const pending = attempt.current;
		attempt.current = undefined;
		if (pending) {
			window.clearTimeout(pending.timer);
			pending.link = undefined;
			if (pending.id) void pending.cancel(pending.id).catch(() => {});
		}
		const current = lease.current;
		lease.current = undefined;
		if (current?.id) void current.send(current.id).catch(() => {});
	}, []);
	const end = useCallback(() => {
		stop();
		setPhase("ended");
	}, [stop]);
	useEffect(() => {
		const hide = () => {
			if (document.hidden && !attempt.current?.outside) end();
		};
		document.addEventListener("visibilitychange", hide);
		window.addEventListener("pagehide", end);
		const observer = new IntersectionObserver(([entry]) => {
			if (!entry.isIntersecting && lease.current) end();
		});
		observer.observe(root.current!);
		return () => {
			observer.disconnect();
			window.removeEventListener("pagehide", end);
			document.removeEventListener("visibilitychange", hide);
			stop();
		};
	}, [end, stop]);
	async function start() {
		if (lease.current || attempt.current || document.hidden) return;
		const current: { id?: string; send: Props["request"] } = { send: request };
		lease.current = current;
		setPhase("starting");
		try {
			const id = await begin();
			if (lease.current !== current) {
				void request(id).catch(() => {});
				return;
			}
			current.id = id;
			setPhase("active");
		} catch {
			end();
		}
	}
	async function authorize(api: Mobile) {
		if (lease.current || attempt.current || document.hidden || !window.isSecureContext || window.top !== window.self)
			return end();
		const current: NonNullable<(typeof attempt)["current"]> = { cancel: api.cancel };
		attempt.current = current;
		setPhase("starting");
		try {
			const id = await api.start();
			if (attempt.current !== current) {
				await api.cancel(id);
				return;
			}
			current.id = id;
			async function poll() {
				if (attempt.current !== current) return;
				try {
					if (!document.hidden) {
						const status = await api.poll(id);
						if (attempt.current !== current) return;
						if (status.link) {
							if (!/^https:\/\/login\.tailscale\.com\/a\/[a-zA-Z0-9_-]{8,256}$/.test(status.link)) return end();
							if (!status.device || !/^pixel-web-[0-9a-f]{12}$/.test(status.device)) return end();
							setDevice(status.device);
							current.link = status.link;
							setPhase("login");
						}
						if (status.phase === "checking") {
							current.link = undefined;
							setPhase("waiting");
						}
						if (status.viewer) {
							if (document.hidden) return end();
							attempt.current = undefined;
							lease.current = { id: status.viewer, send: request };
							setPhase("active");
							return;
						}
					}
					current.timer = window.setTimeout(() => void poll(), 1000);
				} catch {
					end();
				}
			}
			await poll();
		} catch {
			end();
		}
	}
	function signIn() {
		const current = attempt.current;
		if (!current?.link || document.hidden) return end();
		const link = current.link;
		current.link = undefined;
		current.outside = true;
		setPhase("waiting");
		try {
			window.open(link, "_blank", "noopener,noreferrer");
		} catch {
			end();
		}
	}
	const run: Run = async (command) => {
		const current = lease.current;
		if (!current?.id) throw new Error("Ended");
		if (!xInput(command)) return {};
		try {
			return await current.send(current.id, command);
		} catch {
			end();
			throw new Error("Ended");
		}
	};
	return (
		<div ref={root} className={styles.pane}>
			<div className={styles.row}>
				<strong>Private display · Owner only</strong>
				{device && (
					<span>
						{phase === "ended" ? "Verify cleanup of" : "Verify device"} <code>{device}</code>
					</span>
				)}
				{phase === "ended" ? (
					<output>Display ended or unavailable.</output>
				) : (
					<>
						<span>No sign-ins inside the display. Viewing ends on hide or after five minutes.</span>
						{phase === "ready" ? (
							<>
								<button type="button" onClick={() => void start()}>
									View disposable display
								</button>
								{mobile && (
									<button type="button" onClick={() => setPhase("review")}>
										Review Pixel sign-in…
									</button>
								)}
							</>
						) : (
							<>
								{phase === "review" && mobile && (
									<>
										<span>
											Verify no host exit. Approve one temporary device via Pixel 11. Sign in only with the
											admin-reviewed restricted account. This device inherits its tailnet access.
										</span>
										<button type="button" onClick={() => void authorize(mobile)}>
											Approve this run
										</button>
									</>
								)}
								{phase === "starting" && <output>Starting…</output>}
								{phase === "login" && (
									<button type="button" onClick={signIn}>
										Sign in at Tailscale ↗
									</button>
								)}
								{phase === "waiting" && (
									<output>Return here after sign-in. Waiting for the verified Pixel connection…</output>
								)}
								{phase === "active" && (
									<span>Check exact egress and unchanged host networking before browsing.</span>
								)}
								<button type="button" onClick={phase === "review" ? () => setPhase("ready") : end}>
									{phase === "active" ? "End display" : "Cancel"}
								</button>
							</>
						)}
					</>
				)}
			</div>
			{phase === "active" && <Desktop run={run} />}
		</div>
	);
}
function Desktop({ run }: { run: Run }) {
	const { pane, video, state, act } = useBrowser(run, true);
	return (
		<>
			<div className={styles.row}>
				<button
					type="button"
					disabled={!state?.frame}
					onClick={() => {
						const field = pane.current?.querySelector("textarea");
						if (!field) return;
						field.blur();
						field.inputMode = "text";
						field.focus({ preventScroll: true });
						field.onblur = () => {
							field.inputMode = "none";
						};
					}}
				>
					Keyboard
				</button>
				<span>English (US) text only</span>
			</div>
			<div className={styles.pane} ref={pane}>
				{state?.frame ? (
					<Screen
						hover
						video={video}
						jpeg={state.frame}
						viewport={state.viewport}
						mode={undefined}
						action={(command) => {
							void act({ ...command, tab: state.active });
						}}
						paste={() => {}}
					>
						{null}
					</Screen>
				) : (
					<span>Waiting for display…</span>
				)}
			</div>
		</>
	);
}

export function displayAdapter(
	begin: Props["begin"],
	send: (id: string, command?: Command) => Promise<{ reply: string; frame?: Uint8Array }>,
): Props {
	return {
		begin,
		request: async (id, command) => {
			const result = await send(id, command);
			const reply: Reply = JSON.parse(result.reply);
			if (reply.state) reply.state.frame = result.frame as Uint8Array<ArrayBuffer> | undefined;
			return reply;
		},
	};
}
