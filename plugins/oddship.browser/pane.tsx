import {
	AddIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CloseIcon,
	CodeIcon,
	ComputerIcon,
	DrawIcon,
	RefreshIcon,
} from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef, useState } from "react";
import { readPicture, writeCopied } from "./clipboard.ts";
import { copies } from "./keys.ts";
import styles from "./pane.module.css";
import { type Annotation, type BrowserState, type Command, type Panel, pasteLimit, type Reply } from "./protocol.ts";
import { bounds, type InTab, Screen } from "./screen.tsx";
import { type Run, useBrowser } from "./use-browser.ts";

type BrowserProps = {
	review?: () => void;
	run: Run;
	send: (annotations: Annotation[], message: string) => Promise<void>;
};
type Note = { id: number; tab: string; annotation: Annotation };
type Tool = "annotate" | "elements" | Panel;
type Action = (command: Command) => Promise<Reply | undefined>;
const copyMs = 2000;

function target(value: string) {
	if (/^(https?:\/\/|about:blank$)/i.test(value)) return value;
	return /^(localhost|127\.0\.0\.1|\[::1\])(?:[:/?#]|$)/i.test(value) ? `http://${value}` : `https://${value}`;
}

function Navigation({ state, act }: { state: BrowserState; act: Action }) {
	const strip = useRef<HTMLElement>(null);
	const count = state.tabs.length;
	useLayoutEffect(() => {
		const nav = strip.current!;
		if (!count || !state.active) return;
		const reveal = () => {
			const item = nav.querySelector('[aria-current="true"]')?.parentElement;
			if (!item) return;
			const box = item.getBoundingClientRect();
			const bounds = nav.getBoundingClientRect();
			if (box.left < bounds.left) nav.scrollLeft += box.left - bounds.left;
			else if (box.right > bounds.right) nav.scrollLeft += box.right - bounds.right;
		};
		reveal();
		const observer = new ResizeObserver(reveal);
		observer.observe(nav);
		return () => observer.disconnect();
	}, [state.active, count]);
	return (
		<>
			<nav ref={strip} className={styles.tabs} aria-label="Browser tabs">
				{state.tabs.map((t, index) => (
					<div key={t.id} data-active={t.id === state.active}>
						<button
							type="button"
							title={t.url}
							onKeyDown={(event) => {
								const positions: Record<string, number> = {
									Home: 0,
									End: count - 1,
									ArrowLeft: (index + count - 1) % count,
									ArrowRight: (index + 1) % count,
								};
								if (!Object.hasOwn(positions, event.key)) return;
								const tabs = strip.current!.querySelectorAll<HTMLButtonElement>("button[aria-current]");
								event.preventDefault();
								tabs[positions[event.key]].focus();
							}}
							aria-current={t.id === state.active}
							onClick={() => act({ action: "switch", tab: t.id })}
						>
							{t.title || (t.url === "about:blank" ? "New tab" : t.url)}
						</button>
						<button
							type="button"
							aria-label={`Close ${t.title || "tab"}`}
							onClick={() => act({ action: "close", tab: t.id })}
						>
							<CloseIcon size={14} />
						</button>
					</div>
				))}
				<button type="button" title="New tab" aria-label="New tab" onClick={() => act({ action: "new" })}>
					<AddIcon />
				</button>
			</nav>
			<Address key={state.active} state={state} act={act} />
		</>
	);
}

function Address({ state, act }: { state: BrowserState; act: Action }) {
	const tab = state.tabs.find((t) => t.id === state.active);
	const [draft, setDraft] = useState<string>();
	return (
		<form
			className={styles.bar}
			onSubmit={async (e) => {
				e.preventDefault();
				if (!draft?.trim()) return;
				const url = target(draft.trim());
				if (await act(tab ? { action: "navigate", tab: tab.id, url } : { action: "new", url })) setDraft(undefined);
			}}
		>
			<button
				type="button"
				disabled={!tab}
				title="Back"
				aria-label="Back"
				onClick={() => act({ action: "back", tab: state.active })}
			>
				<ChevronLeftIcon />
			</button>
			<button
				type="button"
				disabled={!tab}
				title="Forward"
				aria-label="Forward"
				onClick={() => act({ action: "forward", tab: state.active })}
			>
				<ChevronRightIcon />
			</button>
			<button
				type="button"
				disabled={!tab}
				title="Reload"
				aria-label="Reload"
				onClick={() => act({ action: "reload", tab: state.active })}
			>
				<RefreshIcon size={17} />
			</button>
			<input
				aria-label="Address"
				placeholder="Enter a URL"
				autoComplete="off"
				spellCheck={false}
				inputMode="url"
				value={draft ?? (tab?.url === "about:blank" ? "" : (tab?.url ?? ""))}
				onChange={(e) => setDraft(e.target.value)}
				onFocus={(e) => e.target.select()}
				onKeyDown={(e) => {
					if (e.key === "Escape") {
						setDraft(undefined);
						e.currentTarget.blur();
					}
				}}
			/>
			<button type="submit" disabled={!draft?.trim()}>
				Go
			</button>
		</form>
	);
}

const presets = { Desktop: [1280, 800], Tablet: [768, 1024], Mobile: [390, 844] };
function Responsive({ state, act }: { state: BrowserState; act: Action }) {
	const { width, height } = state.viewport;
	return (
		<form
			className={styles.row}
			onSubmit={(event) => {
				event.preventDefault();
				const data = new window.FormData(event.currentTarget);
				act({ action: "resize", width: Number(data.get("width")), height: Number(data.get("height")) });
			}}
		>
			<button type="button" aria-pressed={state.fitPane} onClick={() => act({ action: "fit" })}>
				Fit pane
			</button>
			{Object.entries(presets).map(([name, [w, h]]) => (
				<button
					type="button"
					key={name}
					aria-pressed={!state.fitPane && width === w && height === h}
					onClick={() => act({ action: "resize", width: w, height: h })}
				>
					{name}
				</button>
			))}
			<input type="number" min="100" max="4096" required aria-label="Width" name="width" defaultValue={width} />×
			<input type="number" min="100" max="4096" required aria-label="Height" name="height" defaultValue={height} />
			<button type="submit">Apply</button>
			<button type="button" onClick={() => act({ action: "resize", width: height, height: width })}>
				Rotate
			</button>
		</form>
	);
}

function Pin({
	note,
	index,
	state,
	edit,
	selected,
}: {
	note: Note;
	index: number;
	state: BrowserState;
	edit: () => void;
	selected: boolean;
}) {
	const { region, scroll, url, viewport, comment } = note.annotation;
	if (
		note.tab !== state.active ||
		state.tabs.find((t) => t.id === state.active)?.url !== url ||
		viewport.width !== state.viewport.width ||
		viewport.height !== state.viewport.height
	)
		return null;
	const x = region.x + (scroll?.x ?? 0) - (state.scroll?.x ?? 0);
	const y = region.y + (scroll?.y ?? 0) - (state.scroll?.y ?? 0);
	return (
		<div className={styles.anchor} data-selected={selected} style={bounds({ ...region, x, y }, viewport)}>
			<button type="button" title={comment} aria-label={`Edit comment ${index}`} onClick={edit}>
				{index}
			</button>
		</div>
	);
}

export function BrowserPane({ run, send, review }: BrowserProps) {
	const { pane, pendingSize, state, act, cancel, error, setError, connectionError, video, videoProblem } =
		useBrowser(run);
	const [tool, setTool] = useState<Tool>();
	const [output, setOutput] = useState<{ tab: string; tool: Tool; text: string }>();
	const active = state?.active ?? "";
	const display = output && output.tab === active && output.tool === tool ? output.text : "";
	const [responsive, setResponsive] = useState(false);
	const [notes, setNotes] = useState<Note[]>([]);
	const [draft, setDraft] = useState<Note>();
	const [message, setMessage] = useState("");
	const [sending, setSending] = useState(false);
	const serial = useRef(0);
	const dev = tool === "console" || tool === "errors" || tool === "network" || tool === "elements";
	const showNotes = tool === "annotate";
	const [changingWeb, setChangingWeb] = useState(false);
	async function web(enabled: boolean) {
		setChangingWeb(true);
		setError("");
		try {
			await act({ action: "web", enabled });
		} finally {
			setChangingWeb(false);
		}
	}
	const paused = state?.control === "paused";
	const size = state && `${state.viewport.width} × ${state.viewport.height}`;
	async function open(next?: Tool) {
		setTool(next);
		setOutput(undefined);
		if (next === "console" || next === "errors" || next === "network") {
			const reply = await act({ action: "diagnostics", panel: next });
			if (reply)
				setOutput({ tab: active, tool: next, text: Array.isArray(reply.result) ? reply.result.join("\n") : "" });
		}
	}
	async function interact(command: InTab) {
		if (command.action === "annotate" && (draft || sending)) return;
		if (command.action === "key" && copies(command.key)) return copy(command);
		const reply = await act({ ...command, tab: active });
		if (reply && command.action === "inspect")
			setOutput({ tab: active, tool: "elements", text: String(reply.result) });
		if (reply?.annotation) setDraft({ id: ++serial.current, tab: active, annotation: reply.annotation });
	}
	/** The copy whose text is not in the person's clipboard yet. */
	const copying = useRef<Promise<Reply | undefined>>(undefined);
	/** How many copies there were, and which of them the person's clipboard has. */
	const copied = useRef({ count: 0, written: 0 });
	async function copy(command: Extract<Command, { action: "key" }>) {
		const mine = { ...command, tab: active, revision: state?.revision };
		const number = ++copied.current.count;
		const before = copying.current;
		const reply = act(mine);
		// A paste waits for it only so long, and gets nothing then. A cut may already have been made, so its text still counts.
		const { promise: soon, resolve } = Promise.withResolvers<Reply | undefined>();
		const done = () => {
			if (copying.current === soon) copying.current = undefined;
		};
		const slow = "The page is slow to answer. What you copied is not in your clipboard yet.";
		const late = setTimeout(() => {
			setError(cancel(mine) ? "Nothing was copied, because the page isn't answering." : slow);
			resolve(undefined);
			done();
		}, copyMs);
		copying.current = soon;
		const text = reply.then((reply) => {
			clearTimeout(late);
			setError((error) => (error === slow ? "" : error));
			// Where nothing was selected, the copy before it stands.
			resolve(reply && !reply.copied ? (before ?? reply) : reply);
			if (!reply?.copied || number < copied.current.written) return undefined;
			copied.current.written = number;
			return reply.copied;
		});
		try {
			await writeCopied(text);
		} catch (reason) {
			setError((reason as Error).message);
		}
		done();
	}
	function paste(text: string, file?: File) {
		const pending = copying.current;
		if (!text && !file && !pending) return;
		const command: Extract<Command, { action: "paste" }> = {
			action: "paste",
			tab: active,
			revision: state?.revision,
		};
		async function load() {
			const reply = await pending;
			if (pending && !reply) throw new Error("Nothing was pasted, because the copy just before it isn't done.");
			command.text = reply?.copied ?? text;
			const [length, limit] = [command.text.length, pasteLimit].map((n) => n.toLocaleString("en"));
			if (command.text.length > pasteLimit)
				throw new Error(
					`Nothing was pasted: the text has ${length} characters, and at most ${limit} fit in one paste.`,
				);
			if (!command.text && file) command.picture = await readPicture(file);
		}
		void act(command, load()); // queued now, so that what is typed next comes after it
	}
	async function submit() {
		setSending(true);
		try {
			await send(
				notes.map((n) => n.annotation),
				message.trim(),
			);
			setNotes([]);
			setMessage("");
			open();
		} catch (reason) {
			setError(String(reason));
		} finally {
			setSending(false);
		}
	}
	const pins = draft && !notes.some((n) => n.id === draft.id) ? [...notes, draft] : notes;
	return (
		<div className={styles.pane} ref={pane}>
			{(state?.error || videoProblem) && (
				<div className={styles.error} role="alert">
					{state?.error ?? videoProblem}
				</div>
			)}
			{error && (
				<div className={styles.error} role="alert">
					{error}
					<button type="button" aria-label="Dismiss" onClick={() => setError("")}>
						<CloseIcon />
					</button>
				</div>
			)}
			{!state ? (
				<div className={styles.empty}>
					<ComputerIcon size={28} />
					<span>{connectionError || "Starting browser…"}</span>
					{review && (
						<button type="button" onClick={review}>
							Private browser
						</button>
					)}
					{connectionError && (
						<button type="button" disabled={changingWeb} onClick={() => web(false)}>
							Stop Web
						</button>
					)}
				</div>
			) : (
				<>
					<Navigation state={state} act={act} />
					<div className={styles.row}>
						<button
							type="button"
							title="Responsive mode"
							aria-label="Responsive mode"
							aria-pressed={responsive}
							onClick={() => setResponsive(!responsive)}
						>
							<ComputerIcon size={16} />
							{size}
						</button>
						<button
							type="button"
							aria-label="Annotate"
							aria-pressed={showNotes}
							onClick={() => open(showNotes ? undefined : "annotate")}
						>
							<DrawIcon size={16} />
							Annotate{notes.length > 0 && ` (${notes.length})`}
						</button>
						<button
							type="button"
							title="Developer tools"
							aria-label="Developer tools"
							aria-pressed={dev}
							onClick={() => open(dev ? undefined : "console")}
						>
							<CodeIcon />
						</button>
						{review && (
							<button type="button" disabled={!!draft || notes.length > 0 || sending} onClick={review}>
								Private browser
							</button>
						)}
					</div>
					{responsive && <Responsive key={size} state={state} act={act} />}

					{state.frame && state.active ? (
						<Screen
							key={state.active}
							hover={state.control !== "agent"}
							video={video}
							viewport={state.viewport}
							pendingSize={state.fitPane && !showNotes ? pendingSize : undefined}
							mode={showNotes ? "annotate" : tool === "elements" ? "inspect" : undefined}
							action={interact}
							paste={paste}
						>
							{showNotes &&
								pins.map((note, i) => (
									<Pin
										key={note.id}
										note={note}
										state={state}
										selected={note.id === draft?.id}
										index={i + 1}
										edit={() => {
											if (!sending && !draft) setDraft(note);
										}}
									/>
								))}
						</Screen>
					) : (
						<div className={styles.empty}>
							{state.active ? "Waiting for page…" : "No open tabs. Enter a URL or open a new tab."}
						</div>
					)}
					{dev && (
						<div className={styles.panel}>
							<div className={styles.row}>
								{(["console", "network", "errors", "elements"] as const).map((name) => (
									<button type="button" key={name} aria-pressed={tool === name} onClick={() => open(name)}>
										{name[0].toUpperCase() + name.slice(1)}
									</button>
								))}
								{tool !== "elements" && (
									<button type="button" aria-label="Refresh diagnostics" onClick={() => open(tool)}>
										<RefreshIcon size={16} />
									</button>
								)}
							</div>
							<pre>
								{display ||
									(tool === "elements"
										? "Click an element to inspect it."
										: "Refresh to check for new entries.")}
							</pre>
						</div>
					)}
					{showNotes && (
						<div className={styles.panel}>
							{draft ? (
								<form
									key={draft.id}
									className={styles.row}
									onSubmit={(event) => {
										event.preventDefault();
										const comment = String(new window.FormData(event.currentTarget).get("comment")).trim();
										if (!comment) return;
										const saved = { ...draft, annotation: { ...draft.annotation, comment } };
										setNotes(pins.map((n) => (n.id === draft.id ? saved : n)));
										setDraft(undefined);
									}}
								>
									<textarea
										name="comment"
										required
										aria-label="Comment"
										placeholder="Describe the change…"
										value={draft.annotation.comment}
										onChange={(event) =>
											setDraft({
												...draft,
												annotation: { ...draft.annotation, comment: event.target.value },
											})
										}
									/>
									<button type="button" onClick={() => setDraft(undefined)}>
										Cancel
									</button>
									<button className={styles.primary} type="submit">
										Save comment
									</button>
								</form>
							) : (
								<>
									<p>Click an element or drag a region. Each comment includes a screenshot.</p>
									{notes.map((n, i) => (
										<div key={n.id} className={styles.note}>
											<button
												type="button"
												title={n.annotation.url}
												disabled={sending}
												onClick={() => setDraft(n)}
											>
												{i + 1}. {n.annotation.comment}
											</button>
											<button
												type="button"
												disabled={sending}
												aria-label={`Delete comment ${i + 1}`}
												onClick={() => setNotes(notes.filter((item) => item !== n))}
											>
												<CloseIcon size={16} />
											</button>
										</div>
									))}
									{notes.length > 0 && (
										<div className={styles.row}>
											<textarea
												aria-label="Message to Pi"
												placeholder="Optional message…"
												value={message}
												disabled={sending}
												onChange={(e) => setMessage(e.target.value)}
											/>
											<button type="button" className={styles.primary} disabled={sending} onClick={submit}>
												Send to Pi
											</button>
										</div>
									)}
								</>
							)}
						</div>
					)}
					<div className={styles.status} data-control={state.control} aria-live="polite">
						<span>
							{paused
								? "Pi paused · Still shared with people"
								: state.control === "agent"
									? "Pi is using this browser"
									: "Shared with people and Pi"}
						</span>
						<button
							type="button"
							disabled={changingWeb}
							title={
								state.web
									? "Stop internet access for all tabs in this session"
									: "Allow public HTTPS for all tabs in this session"
							}
							onClick={() => web(!state.web)}
						>
							{state.web ? "Stop Web" : "Enable Web"}
						</button>
						{paused ? (
							<button type="button" className={styles.primary} onClick={() => act({ action: "resume" })}>
								Resume
							</button>
						) : (
							<button type="button" onClick={() => act({ action: "pause" })}>
								Pause Pi
							</button>
						)}
					</div>
				</>
			)}
		</div>
	);
}
