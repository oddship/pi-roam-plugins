// SPDX-License-Identifier: MIT
import { Diagram as HostDiagram } from "@earendil-works/elanor-markdown/react";
import { Fragment, useEffect, useRef, useState, type ReactNode, type KeyboardEvent } from "react";
import {
	AddIcon,
	AppsIcon,
	ArchiveIcon,
	ArrowBackIcon,
	ArrowDownwardIcon,
	ArrowUpwardIcon,
	AutoAwesomeIcon,
	BoltIcon,
	BuildIcon,
	CalendarMonthIcon,
	ChatBubbleIcon,
	CheckIcon,
	ChevronLeftIcon,
	ChevronRightIcon,
	CloseIcon,
	CloudIcon,
	CloudOffIcon,
	CloudSyncIcon,
	CodeIcon,
	CodeText,
	ComputerIcon,
	DataObjectIcon,
	DeleteIcon,
	DescriptionIcon,
	DownloadIcon,
	EditIcon,
	ErrorIcon,
	ExpandLessIcon,
	ExpandMoreIcon,
	FolderIcon,
	FolderOpenIcon,
	GroupIcon,
	HistoryIcon,
	HomeIcon,
	ImageIcon,
	InboxIcon,
	InfoIcon,
	KeyIcon,
	KeyboardIcon,
	LanIcon,
	LayersIcon,
	LinkIcon,
	LockIcon,
	MenuIcon,
	MenuBookIcon,
	MonitoringIcon,
	MoreHorizIcon,
	OpenInNewIcon,
	PersonIcon,
	PersonAddIcon,
	PublicIcon,
	RefreshIcon,
	ReplyIcon,
	SearchIcon,
	SettingsIcon,
	SmartToyIcon,
	StopCircleIcon,
	TaskAltIcon,
	TerminalIcon,
	UploadFileIcon,
	VisibilityIcon,
	VisibilityOffIcon,
	WarningIcon,
} from "@earendil-works/pi-roam/v1/web";
import type { ExtraProps } from "./extra.ts";
import type { UiNode, Value } from "./core/types.ts";
import { Button, CopyButton, LoadingPreview, Tabs, TextArea } from "./ui.tsx";
import css from "./Content.module.css";

type Props = UiNode["props"];
const text = (v: Value | undefined) =>
	typeof v === "string" || typeof v === "number" || typeof v === "boolean" ? String(v) : "";
const list = (v: Value | undefined): readonly Value[] => (Array.isArray(v) ? v : []);
const fields = (v: Value | undefined): Props =>
	v && typeof v === "object" && !Array.isArray(v) && !("kind" in v) ? (v as Props) : {};
const isNode = (v: Value): v is UiNode => !!v && typeof v === "object" && "kind" in v && v.kind === "node";

const icons = {
	plus: AddIcon,
	add: AddIcon,
	apps: AppsIcon,
	archive: ArchiveIcon,
	arrowleft: ArrowBackIcon,
	arrowdown: ArrowDownwardIcon,
	arrowup: ArrowUpwardIcon,
	sparkles: AutoAwesomeIcon,
	zap: BoltIcon,
	bolt: BoltIcon,
	wrench: BuildIcon,
	calendar: CalendarMonthIcon,
	messagecircle: ChatBubbleIcon,
	messagesquare: ChatBubbleIcon,
	check: CheckIcon,
	checkcircle: TaskAltIcon,
	circlecheck: TaskAltIcon,
	chevronleft: ChevronLeftIcon,
	chevronright: ChevronRightIcon,
	arrowright: ChevronRightIcon,
	x: CloseIcon,
	close: CloseIcon,
	cloud: CloudIcon,
	cloudoff: CloudOffIcon,
	cloudsync: CloudSyncIcon,
	code: CodeIcon,
	monitor: ComputerIcon,
	braces: DataObjectIcon,
	trash: DeleteIcon,
	trash2: DeleteIcon,
	file: DescriptionIcon,
	filetext: DescriptionIcon,
	download: DownloadIcon,
	edit: EditIcon,
	pencil: EditIcon,
	error: ErrorIcon,
	alertcircle: ErrorIcon,
	circlealert: ErrorIcon,
	circlex: ErrorIcon,
	xcircle: ErrorIcon,
	chevronup: ExpandLessIcon,
	chevrondown: ExpandMoreIcon,
	folder: FolderIcon,
	folderopen: FolderOpenIcon,
	users: GroupIcon,
	history: HistoryIcon,
	home: HomeIcon,
	house: HomeIcon,
	image: ImageIcon,
	inbox: InboxIcon,
	info: InfoIcon,
	key: KeyIcon,
	keyboard: KeyboardIcon,
	network: LanIcon,
	workflow: LanIcon,
	layers: LayersIcon,
	link: LinkIcon,
	lock: LockIcon,
	menu: MenuIcon,
	book: MenuBookIcon,
	bookopen: MenuBookIcon,
	activity: MonitoringIcon,
	chart: MonitoringIcon,
	morehorizontal: MoreHorizIcon,
	ellipsis: MoreHorizIcon,
	externallink: OpenInNewIcon,
	user: PersonIcon,
	userround: PersonIcon,
	userplus: PersonAddIcon,
	globe: PublicIcon,
	refresh: RefreshIcon,
	refreshcw: RefreshIcon,
	rotatecw: RefreshIcon,
	reply: ReplyIcon,
	search: SearchIcon,
	settings: SettingsIcon,
	bot: SmartToyIcon,
	stop: StopCircleIcon,
	terminal: TerminalIcon,
	upload: UploadFileIcon,
	eye: VisibilityIcon,
	eyeoff: VisibilityOffIcon,
	warning: WarningIcon,
	alerttriangle: WarningIcon,
	trianglealert: WarningIcon,
};
const symbols = new Map(
	Object.entries({
		star: "☆",
		heart: "♡",
		copy: "⧉",
		play: "▶",
		pause: "Ⅱ",
		clock: "◷",
		circle: "○",
		minus: "−",
		mail: "✉",
		send: "➤",
		target: "◎",
		filter: "▽",
		loader: "◌",
		loading: "◌",
		spinner: "◌",
		help: "?",
		circlequestion: "?",
		bug: "☹",
		sun: "☀",
		moon: "☾",
		pin: "⌖",
		mappin: "⌖",
		flag: "⚑",
		save: "▣",
		rocket: "🚀",
	}),
);
export function Glyph({ name }: { name: string }) {
	const key = name
		.toLowerCase()
		.replace(/[^a-z0-9]/g, "")
		.replace(/^lucide|icon$/g, "");
	const Icon = Object.hasOwn(icons, key) ? icons[key as keyof typeof icons] : null;
	const symbol = symbols.get(key);
	if (!Icon && !symbol) return null;
	return (
		<span className={css.glyph} aria-hidden="true">
			{Icon ? <Icon /> : symbol}
		</span>
	);
}

function Panels({ p, render }: { p: Props; render: ExtraProps["render"] }) {
	const [index, choose] = useState(0);
	const strip = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const box = strip.current;
		if (!box) return;
		const reveal = () => {
			const selected = box.querySelector('[role="tab"][aria-selected="true"]');
			if (!selected) return;
			const { left, right } = box.getBoundingClientRect(),
				target = selected.getBoundingClientRect();
			if (target.left < left) box.scrollLeft += target.left - left;
			else if (target.right > right) box.scrollLeft += target.right - right;
		};
		reveal();
		const observer = new ResizeObserver(reveal);
		observer.observe(box);
		return () => observer.disconnect();
	}, [index, p.labels]);
	const labels = list(p.labels),
		children = list(p.children).filter(isNode);
	const count = Math.max(labels.length, children.length);
	if (!count || count > 100) return <small>Expected 1–100 tabs.</small>;
	const active = Math.min(index, count - 1);
	const items = Array.from({ length: count }, (_, i) => text(labels[i]) || `Tab ${i + 1}`);
	return (
		<Tabs.Root value={String(active)} onValueChange={(v) => choose(Number(v))}>
			<div ref={strip} className={css.strip}>
				<Tabs.List aria-label="Views">
					{items.map((label, i) => (
						<Tabs.Tab key={i} value={String(i)}>
							{label}
						</Tabs.Tab>
					))}
					<Tabs.Indicator />
				</Tabs.List>
			</div>
			{items.map((_, i) => (
				<Tabs.Panel key={i} className={css.panel} value={String(i)}>
					{active === i && (children[i] ? render([children[i]]) : <small>Empty panel</small>)}
				</Tabs.Panel>
			))}
		</Tabs.Root>
	);
}

function Events({ items, steps }: { items: readonly Value[]; steps: boolean }) {
	if (items.length > 300) return <small>Up to 300 entries supported.</small>;
	return (
		<ol className={css.events} data-timed={!steps && items.some((item) => text(fields(item).time))}>
			{items.map((v, i) => {
				const row = fields(v),
					status = text(row.status);
				const done = status === "done",
					current = status === "current",
					blocked = status === "blocked";
				const tone = steps ? (done ? "good" : blocked ? "bad" : current ? "info" : "") : text(row.tone);
				return (
					<li key={i} aria-current={steps && current ? "step" : undefined}>
						{!steps && text(row.time) && <small className={css.time}>{text(row.time)}</small>}
						<span className={css.marker} data-step={steps} data-tone={tone} aria-hidden="true">
							{steps ? (done ? "✓" : blocked ? "!" : i + 1) : null}
						</span>
						<div className={css.description}>
							<strong>{text(row.title) || text(row.label) || text(v)}</strong>
							{steps && (done || blocked || current) && (
								<span className={css.status} data-tone={tone}>
									{status}
								</span>
							)}
							{text(row.detail) && <small>{text(row.detail)}</small>}
						</div>
					</li>
				);
			})}
		</ol>
	);
}

type Branch = { label: string; note: string; children: Map<string, Branch> };
function Outline({ items }: { items: readonly Value[] }) {
	let budget = 500;
	const roots = new Map<string, Branch>();
	function build(values: readonly Value[], parent: Map<string, Branch>, depth: number): boolean {
		for (const v of values) {
			const obj = fields(v),
				name = text(obj.label) || text(v);
			if (!name || name.length > 1024) return false;
			const parts = typeof v === "string" ? name.split("/").filter(Boolean) : [name];
			if (!parts.length || depth + parts.length > 16) return false;
			let level = parent,
				entry: Branch | undefined;
			for (const label of parts) {
				if (--budget < 0) return false;
				entry = level.get(label) ?? { label, note: "", children: new Map<string, Branch>() };
				level.set(label, entry);
				level = entry.children;
			}
			if (entry && text(obj.note)) entry.note = text(obj.note);
			if (!build(list(obj.children), level, depth + parts.length)) return false;
		}
		return true;
	}
	function navigate(e: KeyboardEvent<HTMLUListElement>) {
		if (!(e.target instanceof HTMLElement) || e.target.tagName !== "SUMMARY") return;
		const branch = e.target.closest("details");
		if (!branch) return;
		const rows = Array.from(e.currentTarget.querySelectorAll<HTMLElement>("summary")).filter(
			(row) => row.getClientRects().length,
		);
		const index = rows.indexOf(e.target);
		switch (e.key) {
			case "Home":
				rows[0]?.focus();
				break;
			case "End":
				rows.at(-1)?.focus();
				break;
			case "ArrowDown":
				rows[index + 1]?.focus();
				break;
			case "ArrowUp":
				rows[index - 1]?.focus();
				break;
			case "ArrowRight":
				if (branch.open) branch.querySelector<HTMLElement>(":scope > ul summary")?.focus();
				else branch.open = true;
				break;
			case "ArrowLeft":
				if (branch.open) branch.open = false;
				else {
					const parent = branch.parentElement?.closest("details");
					if (parent && e.currentTarget.contains(parent)) parent.querySelector<HTMLElement>("summary")?.focus();
				}
				break;
			default:
				return;
		}
		e.preventDefault();
		e.stopPropagation();
	}
	function branches(level: Map<string, Branch>, depth: number): ReactNode {
		return (
			<ul className={css.outline} onKeyDown={depth === 0 ? navigate : undefined}>
				{Array.from(level.values(), ({ label, note, children }) => {
					const title = (
						<>
							{label}
							{note && <small> · {note}</small>}
						</>
					);
					return (
						<li key={label}>
							{children.size ? (
								<details open={depth < 2}>
									<summary>
										<Glyph name="folder" /> {title}
									</summary>
									{branches(children, depth + 1)}
								</details>
							) : (
								<>
									<Glyph name="file" /> {title}
								</>
							)}
						</li>
					);
				})}
			</ul>
		);
	}
	return build(items, roots, 0) ? (
		branches(roots, 0)
	) : (
		<small>Expected paths or labeled branches (up to 500 segments, 16 levels).</small>
	);
}

function Patch({ lines }: { lines: string[] }) {
	let before = 0,
		after = 0,
		inside = false;
	return (
		<>
			{lines.map((line, i) => {
				const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,\d+)? @@/.exec(line);
				if (hunk) {
					before = Number(hunk[1]);
					after = Number(hunk[2]);
					inside = true;
				}
				if (line.startsWith("diff --git")) inside = false;
				const add = line.startsWith("+") && (inside || !line.startsWith("+++ "));
				const del = line.startsWith("-") && (inside || !line.startsWith("--- "));
				const context = line.startsWith(" ");
				return (
					<span key={i} className={css.line} data-tone={add ? "good" : del ? "bad" : hunk ? "info" : ""}>
						<span aria-hidden="true">{inside && (context || del) ? before++ : ""}</span>
						<span aria-hidden="true">{inside && (context || add) ? after++ : ""}</span>
						<span>{line || " "}</span>
					</span>
				);
			})}
		</>
	);
}
function Source({ code, language, diff = false }: { code: string; language: string; diff?: boolean }) {
	const [expanded, toggle] = useState(false);
	if (code.length > 64000) return <small>Source exceeds 64,000 characters.</small>;
	const lines = code.split(/\r?\n/),
		shown = expanded ? lines : lines.slice(0, 12);
	if (lines.length > 2000) return <small>Source exceeds 2,000 lines.</small>;
	return (
		<div className={css.frame}>
			<div className={css.tools}>
				<small>{language || "Code"}</small>
				{lines.length > 12 && (
					<Button aria-expanded={expanded} onClick={() => toggle(!expanded)}>
						{expanded ? "Collapse" : `Show ${lines.length} lines`}
					</Button>
				)}
				<CopyButton density="compact" aria-label={diff ? "Copy patch" : "Copy code"} value={code} />
			</div>
			<pre className={css.source}>
				<code className={diff ? css.patch : undefined}>
					{diff ? (
						<Patch lines={shown} />
					) : (
						<CodeText code={shown.join("\n")} language={/^[\w+#.-]{1,32}$/.test(language) ? language : undefined} />
					)}
				</code>
			</pre>
		</div>
	);
}
function Excerpt({ p }: { p: Props }) {
	// A named, fixed example is available without reading a path from the machine.
	const demo = p.path === "sample:fare.ts";
	const [paste, set] = useState(
		demo
			? `// Fare per traveller
export function fare(adults: number, children: number) {
  const tickets = 12 * adults + 6 * children;
  return tickets * (adults >= 4 ? 0.9 : 1);
}`
			: "",
	);
	const lines = paste.split(/\r?\n/);
	const from = typeof p.from === "number" ? p.from : 1,
		to = typeof p.to === "number" ? p.to : Math.max(lines.length, from);
	if (!Number.isSafeInteger(from) || !Number.isSafeInteger(to) || from < 1 || to < from)
		return <small>Choose a valid line range starting at 1.</small>;
	return (
		<div className={css.excerpt}>
			<div>
				<strong>{text(p.path)}</strong>{" "}
				<small>
					· Lines {from}–{p.to === undefined ? "end" : to}
				</small>
			</div>
			<details open={!demo}>
				<summary>{demo ? "Edit sample source" : "Paste source"}</summary>
				<small>No file access. Paste non-sensitive source to preview locally (64,000 characters max).</small>
				<TextArea
					aria-label="Source for line preview"
					rows={4}
					monospace
					maxLength={64000}
					value={paste}
					onValueChange={set}
				/>
				{paste && (
					<Button hierarchy="tertiary" onClick={() => set("")}>
						Clear source
					</Button>
				)}
			</details>
			{paste && (
				<>
					{lines.length < to ? (
						<small> Only {lines.length} lines provided.</small>
					) : (
						<Source language={text(p.path).split(".").pop() ?? ""} code={lines.slice(from - 1, to).join("\n")} />
					)}
				</>
			)}
		</div>
	);
}

// Elanor draws asynchronously and may replace the SVG when the pane resizes.
// Only decorate Pele nodes; leave parsing, SVG validation and layout to the host.
function Diagram({ p, render }: { p: Props; render: ExtraProps["render"] }) {
	const source = text(p.mermaid), details = fields(p.details);
	const drawing = useRef<HTMLDivElement>(null);
	const [selected, select] = useState<{ id: string; label: string } | null>(null);
	useEffect(() => {
		const root = drawing.current;
		if (!root) return;
		const decorate = () => {
			// Diagram specs are display-only, even when Mermaid declares links.
			for (const link of root.querySelectorAll("svg a")) {
				link.removeAttribute("href");
				link.removeAttributeNS("http://www.w3.org/1999/xlink", "href");
			}
			const nodes = root.querySelectorAll<SVGGElement>("svg .pele-node[data-id]");
			// An image role hides its interactive descendants from screen readers.
			const interactive = Array.from(nodes).some(node => Object.hasOwn(details, node.dataset.id!));
			root.querySelector('figure[data-state="drawn"]')?.setAttribute("role", interactive ? "group" : "img");
			for (const node of nodes) {
				const id = node.dataset.id!;
				if (!Object.hasOwn(details, id)) {
					if (node.classList.contains(css.vertex)) {
						node.classList.remove(css.vertex);
						for (const attr of ["role", "tabindex", "aria-label", "aria-pressed"]) node.removeAttribute(attr);
					}
					continue;
				}
				node.classList.add(css.vertex);
				node.setAttribute("role", "button");
				node.setAttribute("tabindex", "0");
				node.setAttribute("aria-label", node.textContent?.trim() || id);
				node.setAttribute("aria-pressed", String(selected?.id === id));
			}
		};
		const observer = new MutationObserver(decorate);
		observer.observe(root, { childList: true, subtree: true });
		decorate();
		return () => observer.disconnect();
	}, [details, selected, source]);
	function activate(target: EventTarget) {
		const node = target instanceof Element && target.closest<SVGGElement>(".pele-node[data-id]");
		if (!node) return false;
		const id = node.dataset.id!;
		if (!Object.hasOwn(details, id)) return false;
		const label = node.getAttribute("aria-label") || id;
		select(current => current?.id === id ? null : { id, label });
		return true;
	}
	const detail = selected && Object.hasOwn(details, selected.id) ? details[selected.id] : undefined;
	const content = detail === undefined ? [] : Array.isArray(detail) ? list(detail) : [detail];
	return (
		<div>
			<div
				ref={drawing}
				className={css.drawing}
				onClick={e => { e.preventDefault(); activate(e.target); }}
				onKeyDown={e => {
					if ((e.key === "Enter" || e.key === " ") && activate(e.target)) e.preventDefault();
				}}
			>
				<HostDiagram source={source} />
				<div className={css.diagramLoader}><LoadingPreview diagram /></div>
			</div>
			{selected && detail !== undefined && (
				<div className={css.panel}>
					<strong>{selected.label}</strong>
					{content.slice(0, 64).map((v, i) => (
						<Fragment key={i}>{isNode(v) ? render([v]) : <div>{text(v)}</div>}</Fragment>
					))}
				</div>
			)}
			<details>
				<summary>Diagram source</summary>
				<Source language="mermaid" code={source} />
			</details>
		</div>
	);
}

export function Content({ node, render }: ExtraProps) {
	const p = node.props;
	switch (node.type) {
		case "Tabs":
			return <Panels p={p} render={render} />;
		case "Icon":
			return (
				<span role="img" aria-label={text(p.name)} className={css.icon} data-tone={text(p.tone)}>
					<Glyph name={text(p.name)} />
				</span>
			);
		case "Steps":
		case "Timeline":
			return <Events items={list(p.items)} steps={node.type === "Steps"} />;
		case "Tree":
			return <Outline items={list(p.items)} />;
		case "Code":
			return <Source code={text(p.code)} language={text(p.language)} />;
		case "Snippet":
			return <Excerpt key={text(p.path)} p={p} />;
		case "Diff":
			return <Source code={text(p.patch)} language="Unified diff" diff />;
		case "Diagram":
			return <Diagram key={text(p.mermaid)} p={p} render={render} />;
		default:
			return null;
	}
}
