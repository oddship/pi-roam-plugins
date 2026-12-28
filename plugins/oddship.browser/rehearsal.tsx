import { useEffect, useEffectEvent, useRef, useState } from "react";
import { browseInput, browserUrl } from "./browse-policy.ts";
import { copies } from "./keys.ts";
import styles from "./pane.module.css";
import { localSite, privateOrigin, siteInput } from "./private-policy.ts";

import type { Command, Reply } from "./protocol.ts";
import { Screen } from "./screen.tsx";
import { type Run, useBrowser } from "./use-browser.ts";

// Host chrome, never HTML supplied by the worker. No share, clipboard,
// attachment, diagnostic or agent-control paths in this tree.
type Props = {
	display?: () => void;
	begin: () => Promise<string>;
	browse?: { begin: () => Promise<string>; request: (id: string, command?: Command) => Promise<Reply> };
	https?: {
		site?: () => Promise<string>;
		begin: () => Promise<string>;
		request: (id: string, command?: Command, site?: string) => Promise<Reply>;
	};
	request: (id: string, command?: Command) => Promise<Reply>;
	back: () => void;
};
export function Rehearsal(props: Props) {
	// Never reuse a lease ref: late starts and failed polls belong to the old test.
	const [attempt, setAttempt] = useState(0);
	return <Attempt key={attempt} {...props} choose={() => setAttempt((n) => n + 1)} />;
}
function Attempt({ display, browse, begin, https, request, back, choose }: Props & { choose: () => void }) {
	const [failed, setFailed] = useState(false);
	const [phase, setPhase] = useState<"review" | "starting" | "active" | "ended">("review");
	const [mode, setMode] = useState<"browse" | "site" | "example" | "offline">("offline");
	const browsing = mode === "browse";
	const example = mode === "example",
		site = mode === "site";
	function transmit(channel: typeof mode, id: string, command?: Command) {
		return channel === "browse"
			? browse!.request(id, command)
			: channel === "offline"
				? request(id, command)
				: https!.request(id, command, channel === "site" ? privateOrigin : undefined);
	}
	const current = useRef<string | undefined>(undefined);
	const live = useRef(false);
	function stop() {
		live.current = false;
		const id = current.current;
		current.current = undefined;
		if (id) void transmit(mode, id).catch(() => {});
	}
	function end() {
		stop();
		setPhase("ended");
	}
	const onHide = useEffectEvent(end);
	const dispose = useEffectEvent(stop);
	const root = useRef<HTMLDivElement>(null);
	// Closing a pane may only hide it; the server deadline is independent.
	useEffect(() => {
		const hide = () => {
			if (document.hidden && live.current) onHide();
		};
		document.addEventListener("visibilitychange", hide);
		const observer =
			typeof IntersectionObserver !== "undefined"
				? new IntersectionObserver(([entry]) => {
						if (!entry.isIntersecting && live.current) onHide();
					})
				: undefined;
		observer?.observe(root.current!);
		return () => {
			document.removeEventListener("visibilitychange", hide);
			observer?.disconnect();
			dispose();
		};
	}, []);
	async function start(channel: typeof mode = "offline") {
		if (live.current) return;
		live.current = true;
		setMode(channel);
		setPhase("starting");
		try {
			const id = await (channel === "browse"
				? browse!.begin
				: channel === "site"
					? https!.site!
					: channel === "example"
						? https!.begin
						: begin)();
			if (!live.current) {
				void transmit(channel, id).catch(() => {});
				return;
			}
			current.current = id;
			setPhase("active");
		} catch {
			if (live.current) setFailed(true);
			end();
		}
	}
	const run: Run = async (command) => {
		const id = current.current;
		if (!id) throw new Error("Ended");
		if (
			(browsing && !browseInput(command)) ||
			(site && !siteInput(command)) ||
			(example && command.action !== "state")
		)
			return {};
		try {
			return await transmit(mode, id, command);
		} catch {
			end();
			throw new Error("Ended");
		}
	};
	return (
		<div className={styles.pane} ref={root}>
			<div className={phase === "review" ? `${styles.row} ${styles.tests}` : styles.row}>
				<strong>
					{browsing
						? "Private · Owner only"
						: site
							? `Owner site · ${privateOrigin}`
							: example
								? "Owner test · Public HTTPS · example.org"
								: phase === "review"
									? browse
										? "Private browser"
										: "Owner tests"
									: "Owner rehearsal · Offline"}
				</strong>
				{phase === "review" ? (
					<>
						{display && (
							<button type="button" onClick={display}>
								Private operator display…
							</button>
						)}
						{browse && (
							<>
								<span>
									Only you can view this temporary Chrome tab through Browser. Scripts, cookies and forms use
									this host’s public HTTPS connection, even with shared Web stopped. No secrets or sign-ins.
								</span>
								<span>Ends when hidden or after 20 minutes. Shared tabs and Pi pause stay unchanged.</span>
								<button className={styles.primary} type="button" onClick={() => void start("browse")}>
									Start private browsing
								</button>
							</>
						)}
						<details open={!browse}>
							<summary>Connection tests</summary>
							<div className={`${styles.row} ${styles.tests}`}>
								<span>Tests end after five minutes. Shared tabs stay open.</span>
								{https ? (
									<>
										<span>
											Public HTTPS · One read-only request from this host, even with shared Web stopped.
										</span>
										<button type="button" onClick={() => void start("example")}>
											Load example.org
										</button>
									</>
								) : (
									<span>example.org unavailable: this Browser version has no HTTPS test connection.</span>
								)}
								<span>Offline sample form · Never enter secrets.</span>
								<button type="button" onClick={() => void start()}>
									Start offline rehearsal
								</button>
								{https?.site && (
									<>
										<span>
											{localSite
												? "Local HTTPS test only."
												: "Public site: forms and cookies go to this site even with shared Web stopped."}
										</span>
										<button type="button" onClick={() => void start("site")}>
											Open {privateOrigin}
										</button>
									</>
								)}
							</div>
						</details>
					</>
				) : (
					!browsing &&
					phase !== "ended" && (
						<span>{example ? "Read only. Links are disabled." : "Sample text only. Never enter secrets."}</span>
					)
				)}
				{phase === "active" && mode === "offline" && https && <span>End rehearsal to choose example.org.</span>}
				{phase === "starting" && <span>Starting…</span>}
				{phase === "ended" && (
					<>
						<output>
							{browsing
								? failed
									? "Private browser unavailable. Check owner access and the CONNECT installation."
									: "Private browsing ended."
								: failed
									? example
										? "HTTPS test could not start. Check owner access and host HTTPS test support. Shared Web is not required."
										: "Could not start. Check owner access and host test support."
									: site
										? "Site ended or unavailable."
										: example
											? "HTTPS test ended. It stops on hide, timeout or lost access."
											: "Rehearsal ended or unavailable."}
						</output>
						<button type="button" onClick={choose}>
							{browse ? "Start again" : "Choose another test"}
						</button>
					</>
				)}
				{phase === "active" || phase === "starting" ? (
					<button type="button" onClick={end}>
						{browsing ? "End private browsing" : site ? "End site" : example ? "End HTTPS test" : "End rehearsal"}
					</button>
				) : (
					<button type="button" onClick={back}>
						Back to shared browser
					</button>
				)}
			</div>
			{phase === "active" && <Fixture run={run} site={site} browsing={browsing} />}
		</div>
	);
}
function Fixture({ run, site, browsing }: { run: Run; site: boolean; browsing: boolean }) {
	const { pane, video, videoProblem, state, act, pendingSize } = useBrowser(run, browsing);
	return (
		<>
			{browsing && (
				<Address
					current={state?.tabs[0]?.url ?? ""}
					go={async (url) => (await act({ action: "navigate", url, tab: state?.active }))?.result !== false}
				/>
			)}
			{(site || browsing) && (
				<div className={styles.row}>
					{(["back", "forward", "reload"] as const).map((action) => (
						<button
							type="button"
							disabled={!state?.active}
							key={action}
							onClick={() => void act({ action, tab: state?.active })}
						>
							{action[0]!.toUpperCase() + action.slice(1)}
						</button>
					))}
					{browsing && (
						<button
							type="button"
							onClick={() => {
								const field = pane.current?.querySelector("textarea");
								if (field) {
									field.blur();
									field.inputMode = "text";
									field.focus({ preventScroll: true });
									field.onblur = () => {
										field.inputMode = "none";
									};
								}
							}}
						>
							Keyboard
						</button>
					)}
				</div>
			)}
			<div className={styles.pane} ref={pane}>
				{videoProblem ? (
					<span role="alert">Video unavailable</span>
				) : state?.frame ? (
					<Screen
						key={state.active}
						hover
						video={video}
						jpeg={browsing ? state.frame : undefined}
						viewport={state.viewport}
						pendingSize={pendingSize}
						mode={undefined}
						action={(command) => {
							if (
								command.action === "annotate" ||
								command.action === "inspect" ||
								(command.action === "key" && copies(command.key))
							)
								return;
							void act({ ...command, tab: state.active });
						}}
						paste={() => {}}
					>
						{null}
					</Screen>
				) : (
					<span>Waiting for page…</span>
				)}
			</div>
		</>
	);
}
function Address({ current, go }: { current: string; go: (url: string) => Promise<boolean> }) {
	const [draft, setDraft] = useState<string>();
	const [invalid, setInvalid] = useState(false);
	const [loading, setLoading] = useState(false);
	const [failed, setFailed] = useState(false);
	return (
		<>
			<form
				className={styles.bar}
				onSubmit={(event) => {
					event.preventDefault();
					if (loading) return;
					const raw = (draft ?? current).trim();
					const url = browserUrl(raw.includes("://") ? raw : `https://${raw}`);
					if (!url) {
						setInvalid(true);
						return;
					}
					setInvalid(false);
					setDraft(undefined);
					event.currentTarget.querySelector("input")?.blur();
					setLoading(true);
					setFailed(false);
					void go(url)
						.then((ok) => setFailed(!ok))
						.finally(() => setLoading(false));
				}}
			>
				<input
					style={{ fontSize: 16 }}
					aria-label="Private HTTPS address"
					inputMode="url"
					autoComplete="off"
					autoCapitalize="off"
					spellCheck={false}
					placeholder="Enter a public HTTPS address"
					value={draft ?? current}
					onFocus={(e) => e.currentTarget.select()}
					onChange={(e) => {
						setDraft(e.target.value);
						setFailed(false);
						setInvalid(false);
					}}
					onKeyDown={(e) => {
						if (e.key === "Escape") {
							setDraft(undefined);
							setInvalid(false);
							e.currentTarget.blur();
						}
					}}
				/>
				<button type="submit" className={styles.primary} disabled={loading}>
					{loading ? "Loading…" : "Go"}
				</button>
			</form>
			{failed && <span role="alert">Could not open this page. Check the address or try another public site.</span>}
			{invalid && <span role="alert">Use a public HTTPS domain without credentials or a custom port.</span>}
			{draft !== undefined && current && <span className={styles.status}>Viewing {new URL(current).origin}</span>}
		</>
	);
}
