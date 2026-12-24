// SPDX-License-Identifier: MIT
import { useEffect, useState, useRef, type ReactNode } from "react";
import { ChevronRightIcon, ExpandMoreIcon, MoreHorizIcon } from "@earendil-works/pi-roam/v1/web";
import { Button, CopyButton, IconButton, Input, Menu, Picker, TextArea } from "./ui.tsx";
import { readJUnit } from "./core/junit.ts";
import type { ExtraProps } from "./extra.ts";
import css from "./Reviews.module.css";

type Obj = Record<string, unknown>;
const obj = (value: unknown): Obj =>
	value !== null && typeof value === "object" && !Array.isArray(value) ? (value as Obj) : {};
const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const str = (value: unknown) =>
	typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
const num = (value: unknown) => (typeof value === "number" && Number.isFinite(value) ? value : undefined);
const info = (...items: unknown[]) => items.map(str).filter(Boolean).join(" · ");
const clean = (s: string) => s.replace(/\x1b\[[0-9;:]*m/g, "").replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/g, "");
const maxText = 65536;
// Limit expanded size as well as input length: DSL expressions can reuse subtrees.
function fits(value: unknown) {
	let nodes = 2200,
		chars = maxText;
	function visit(x: unknown, depth: number): boolean {
		if (--nodes < 0 || depth > 18) return false;
		if (x === null || typeof x === "boolean" || num(x) !== undefined) return true;
		if (typeof x === "string") return (chars -= x.length) >= 0;
		if (typeof x !== "object") return false;
		for (const [k, v] of Object.entries(x)) if ((chars -= k.length) < 0 || !visit(v, depth + 1)) return false;
		return true;
	}
	return visit(value, 0);
}
function parse(text: string): unknown {
	if (text.length > maxText) return undefined;
	try {
		const v: unknown = JSON.parse(text);
		return fits(v) ? v : undefined;
	} catch {
		return undefined;
	}
}
function Copy({ label, value }: { label: string; value: string | (() => string) }) {
	return <CopyButton aria-label={label} title={label} value={value} />;
}
function Bar({ children }: { children: ReactNode }) {
	return <div className={css.bar}>{children}</div>;
}
function Filter({ name, value, set }: { name: string; value: string; set: (s: string) => void }) {
	return (
		<Input aria-label={name} placeholder={name} autoComplete="off" maxLength={128} value={value} onValueChange={set} />
	);
}
function stamp(v: unknown) {
	const n = num(v);
	return n !== undefined && Math.abs(n) < 8.64e15
		? new Date(n).toISOString().replace("T", " ").slice(0, 16) + " UTC"
		: str(v);
}
function tone(s: string) {
	return /fail|error|fatal|conflict|denied/i.test(s)
		? css.bad
		: /pass|success|approved|merged/i.test(s)
			? css.good
			: css.note;
}

function Files({ data, paths = [] }: { data: unknown; paths?: string[] }) {
	const [filter, set] = useState("");
	const source = Array.isArray(data) ? data : obj(data).files;
	if (!Array.isArray(source)) return <small>No file list supplied.</small>;
	const files = source
		.map(obj)
		.filter((f) =>
			[str(f.path), str(f.previousPath)].some(
				(path) =>
					path &&
					(!paths.length || paths.some((prefix) => path === prefix || path.startsWith(prefix + "/"))) &&
					path.toLowerCase().includes(filter.toLowerCase()),
			),
		)
		.map((f) => {
			const patch = str(f.patch) || str(obj(f.patch).text) || str(f.diff);
			const lines = clean(patch).split("\n");
			const count = (provided: unknown, sign: string) =>
				num(provided) ??
				(patch && !f.binary
					? lines.filter((x) => x.startsWith(sign) && !x.startsWith(sign.repeat(3) + " ")).length
					: undefined);
			return { f, patch, lines, add: count(f.additions, "+"), del: count(f.deletions, "-") };
		});
	const total = (key: "add" | "del") => files.reduce((sum, f) => sum + (f[key] ?? 0), 0);
	return (
		<>
			{source.length > 4 && <Filter name="Filter paths" value={filter} set={set} />}
			<div className={css.head}>
				<strong>
					{files.length} {files.length === 1 ? "file" : "files"}
				</strong>
				<span className={css.spacer} />
				{total("add") > 0 && <b className={css.good}>+{total("add")}</b>}
				{total("del") > 0 && <b className={css.bad}>−{total("del")}</b>}
			</div>
			{files.map(({ f, patch, lines, add, del }, i) => (
				<div className={css.file} key={`${i}:${str(f.path)}`}>
					<details open={i === 0 && !!(patch || f.previousPath)}>
						<summary>
							<span className={css.face}>
								<code>{str(f.path)}</code>
								<small>{info(f.kind ?? f.status, f.untracked ? "untracked" : "", f.binary ? "binary" : "")}</small>
								<span className={css.spacer} />
								{!!add && <span className={css.good}>+{add}</span>}
								{!!del && <span className={css.bad}>−{del}</span>}
							</span>
						</summary>
						{str(f.previousPath) && (
							<div className={css.body}>
								<span>
									From <code>{str(f.previousPath)}</code>
								</span>
							</div>
						)}
						{patch ? (
							<pre className={css.patch}>
								{lines.length <= 600
									? lines.map((line, j) => (
											<span
												key={j}
												className={
													line.startsWith("+")
														? css.good
														: line.startsWith("-")
															? css.bad
															: line.startsWith("@@")
																? css.note
																: undefined
												}
											>
												{line}
												{"\n"}
											</span>
										))
									: clean(patch)}
							</pre>
						) : (
							!f.previousPath && <small className={css.body}>No patch supplied.</small>
						)}
					</details>
					{patch && (
						<div className={css.copy}>
							<Copy label="Copy patch" value={clean(patch)} />
						</div>
					)}
				</div>
			))}
		</>
	);
}
function ProjectView({ node, data }: { node: ExtraProps["node"]; data: unknown }) {
	const p = node.props,
		v = obj(data);
	const branch = (
		<small>
			{info(
				v.branch,
				v.base ? `base ${str(v.base)}` : "",
				num(v.ahead) !== undefined ? `${str(v.ahead)} ahead` : "",
				num(v.behind) !== undefined ? `${str(v.behind)} behind` : "",
				stamp(v.takenAt ?? v.fetchedAt),
			)}
		</small>
	);
	if (node.type === "Changes")
		return (
			<>
				<Files
					data={data}
					paths={list(p.paths)
						.map((x) => str(x).replace(/\/$/, ""))
						.filter(Boolean)}
				/>
			</>
		);
	if (node.type === "PullRequest") {
		const pr = obj(v.pr ?? data),
			checks = pr.checks;
		if (!str(pr.title)) return <small>No pull request title in snapshot.</small>;
		return (
			<>
				<div className={css.body}>
					<div className={css.path}>
						<strong>
							{pr.number != null ? `#${str(pr.number)} ` : ""}
							{str(pr.title)}
						</strong>
						<span className={css.spacer} />
						<span className={`${css.state} ${tone(str(pr.state))}`}>{str(pr.state)}</span>
					</div>
					<small>
						<code>{[pr.headRef, pr.baseRef].map(str).filter(Boolean).join(" → ")}</code>{" "}
						{info(pr.author, stamp(pr.updatedAt))}
					</small>
					<div className={css.question}>
						<b>{str(pr.review ?? pr.reviewDecision) || "No review reported"}</b>
						{str(pr.attention) && <div>{str(pr.attention)}</div>}
					</div>
				</div>
				{Array.isArray(checks) ? (
					<details open>
						<summary>{checks.length} checks</summary>
						<div className={css.body}>
							{checks.map((c, i) => {
								const state = str(obj(c).conclusion ?? obj(c).status ?? obj(c).state);
								return (
									<Bar key={i}>
										<span>{str(obj(c).name) || str(c)}</span>
										<span className={css.spacer} />
										<span className={`${css.state} ${tone(state)}`}>{state}</span>
									</Bar>
								);
							})}
						</div>
					</details>
				) : (
					<div>
						Checks ·{" "}
						{str(checks) ||
							Object.entries(obj(checks))
								.map(([k, n]) => `${k}: ${str(n)}`)
								.join(" · ") ||
							"not reported"}
					</div>
				)}
				{str(pr.body) && (
					<details>
						<summary>Description</summary>
						<div className={css.body}>
							<pre>{str(pr.body)}</pre>
						</div>
					</details>
				)}
				{Array.isArray(pr.files) && <Files data={pr} />}
			</>
		);
	}
	const commits = node.type === "Commits";
	const rows = Array.isArray(data) ? data : v[commits ? "commits" : "threads"];
	if (!Array.isArray(rows)) return <small>Expected a list of {commits ? "commits" : "threads"}.</small>;
	if (commits) {
		const limit = Math.max(0, Math.floor(num(p.limit) ?? rows.length));
		return (
			<>
				<div className={css.commitStats}>
					{branch}
					<small>
						{limit < rows.length ? `${limit} of ` : ""}
						{rows.length} {rows.length === 1 ? "commit" : "commits"}
					</small>
				</div>
				{rows.slice(0, limit).map((row, i) => {
					const c = obj(row),
						sha = str(c.sha ?? c.shortSha);
					return (
						<details key={i}>
							<summary>
								<span className={css.commitTitle}>
									<strong>{str(c.subject ?? c.message) || "Untitled commit"}</strong>
									{sha && <code>{str(c.shortSha) || sha.slice(0, 8)}</code>}
									<small>{info(c.author, stamp(c.authoredAt))}</small>
								</span>
							</summary>
							<div className={css.body}>
								<Bar>
									<code>{sha}</code>
									{sha && <Copy label="Copy commit ID" value={sha} />}
								</Bar>
								{str(c.body) && <pre>{str(c.body)}</pre>}
							</div>
							<Files data={c.changes ?? c} />
						</details>
					);
				})}
			</>
		);
	}
	const byId = new Map(rows.map((t) => [str(obj(t).id), obj(t)]));
	const selected: Obj[] = Array.isArray(p.ids)
		? Array.from(new Set(p.ids.map(str))).map((id) => byId.get(id) ?? { id, found: false })
		: rows.map(obj);
	return (
		<>
			{branch}
			{[...selected]
				.sort((a, b) => Number(!!(b.pending || b.needsInput)) - Number(!!(a.pending || a.needsInput)))
				.map((t, i) => {
					const pending = obj(t.pending),
						message = obj(t.lastMessage),
						waiting = !!(t.pending || t.needsInput),
						status = str(t.status);
					const state =
						t.found === false
							? "Not in snapshot"
							: waiting
								? "Needs input"
								: status
									? status[0].toUpperCase() + status.slice(1)
									: "Unknown";
					return (
						<details key={`${i}:${str(t.id)}`} open={waiting}>
							<summary>
								<span className={css.face}>
									<strong>{str(t.title ?? t.id)}</strong>
									<span className={css.spacer} />
									<span
										className={`${css.state} ${waiting ? css.wait : t.found === false ? css.dim : /complete|done/i.test(status) ? css.good : tone(status)}`}
									>
										{state}
									</span>
								</span>
							</summary>
							<div className={css.body}>
								{!!t.pending && (
									<div className={css.question}>
										{str(pending.text ?? pending.question ?? t.pending)}
										{list(pending.options).length > 0 && (
											<small>
												Options:{" "}
												{list(pending.options)
													.map((x) => str(obj(x).label ?? x))
													.join(" · ")}
											</small>
										)}
									</div>
								)}
								{!!t.lastMessage && <div>{info(message.role, message.text ?? message.content ?? t.lastMessage)}</div>}
								<small>
									{info(
										t.id ? `Thread ${str(t.id)}` : "",
										waiting ? status : "",
										obj(t.provider).name,
										t.model,
										t.reasoning,
										stamp(t.updatedAt),
									)}
								</small>
							</div>
						</details>
					);
				})}
		</>
	);
}
const shapes: Record<string, string> = {
	Changes: '[{"path":"…","patch":"…"}]',
	Commits: '[{"sha":"…","subject":"…","files":[]}]',
	Threads: '[{"id":"…","title":"…","status":"…"}]',
	PullRequest: '{"title":"…","state":"…","checks":[]}',
};
function Project({ node }: { node: ExtraProps["node"] }) {
	const [draft, setDraft] = useState(""),
		[local, setLocal] = useState<unknown>(),
		[error, setError] = useState(false);
	const p = node.props,
		data = local ?? p.snapshot;
	return (
		<>
			<div className={css.head}>
				<strong>
					{node.type === "PullRequest"
						? "Pull request"
						: node.type === "Threads"
							? "Threads"
							: node.type === "Changes"
								? str(obj(data).branch) || "File changes"
								: node.type}
				</strong>
				<span className={css.spacer} />
				<small>
					{info(
						local ? "Pasted snapshot" : data ? "Inline snapshot" : "Offline · no live access",
						p.target,
						list(p.paths).map(str).join(", "),
						p.limit != null ? `limit ${str(p.limit)}` : "",
						node.type === "Changes"
							? info(
									obj(data).base ? `base ${str(obj(data).base)}` : "",
									num(obj(data).ahead) != null ? `${str(obj(data).ahead)} ahead` : "",
									num(obj(data).behind) != null ? `${str(obj(data).behind)} behind` : "",
									stamp(obj(data).takenAt ?? obj(data).fetchedAt),
								)
							: "",
					)}
				</small>
			</div>
			{data != null && <ProjectView data={data} node={node} />}
			<details className={css.snapshot} open={data == null}>
				<summary>{data == null ? "Paste a JSON snapshot" : "Change snapshot"}</summary>
				<small>Local preview only. No checkout or service is queried.</small>
				<TextArea
					aria-label="Snapshot JSON"
					placeholder={shapes[node.type]}
					value={draft}
					onValueChange={(s) => {
						setDraft(s.slice(0, maxText + 1));
						setError(false);
					}}
					rows={4}
					autoComplete="off"
					spellCheck={false}
				/>
				<Bar>
					<Button
						disabled={!draft.trim()}
						onClick={() => {
							const result = parse(draft);
							if (!result || typeof result !== "object") {
								setError(true);
								return;
							}
							setLocal(result);
							setDraft("");
						}}
					>
						Preview
					</Button>
					{local != null && (
						<Button
							onClick={() => {
								setLocal(undefined);
								setDraft("");
								setError(false);
							}}
						>
							Reset
						</Button>
					)}
				</Bar>
				{error && <small role="alert">Enter a JSON object or list up to 64 KiB, 2,200 values and 18 levels.</small>}
			</details>
		</>
	);
}
function JsonLiteral({ value }: { value: unknown }) {
	const [full, setFull] = useState(false);
	const text = JSON.stringify(value);
	const color = typeof value === "string" ? css.good : typeof value === "number" ? css.note : css.jsonKeyword;
	return (
		<>
			<span className={color}>{full || text.length <= 240 ? text : text.slice(0, 240) + "…"}</span>
			{text.length > 240 && (
				<Button hierarchy="tertiary" onClick={() => setFull(!full)}>
					{full ? "Less" : "More"}
				</Button>
			)}
		</>
	);
}

function Json({ data, label }: { data: unknown; label: string }) {
	const [expanded, setExpanded] = useState<ReadonlySet<string>>(
		() => new Set(data && typeof data === "object" ? Object.keys(data).map((_, i) => `/${i}`) : []),
	);
	const [notice, setNotice] = useState("");
	useEffect(() => {
		if (!notice) return;
		const timer = setTimeout(() => setNotice(""), 2800);
		return () => clearTimeout(timer);
	}, [notice]);
	async function copy(value: unknown, path: boolean) {
		try {
			await navigator.clipboard.writeText(typeof value === "string" ? value : JSON.stringify(value, null, 2));
			setNotice(path ? "Path copied" : "Value copied");
		} catch {
			setNotice("Could not copy. Check clipboard access.");
		}
	}

	const groups: string[] = [];
	function children(parent: object, parentPath: string, parentId: string, visible: boolean): ReactNode {
		const array = Array.isArray(parent);
		return Object.entries(parent).map(([key, value], index) => {
			const id = `${parentId}/${index}`;
			const part = array ? `[${key}]` : /^[a-zA-Z_$][\w$]*$/.test(key) ? `.${key}` : `[${JSON.stringify(key)}]`;
			const path = parentPath + part;
			const container = value !== null && typeof value === "object";
			const count = container ? Object.keys(value).length : 0;
			const open = expanded.has(id);
			if (count) groups.push(id);
			const subtree = count ? children(value, path, id, visible && open) : null;
			if (!visible) return null;
			const brief = path.slice(-100);
			return (
				<div key={key}>
					<div className={css.jsonRow}>
						{count > 0 && (
							<IconButton
								density="compact"
								hierarchy="tertiary"
								aria-label={`${open ? "Collapse" : "Expand"} ${brief}`}
								aria-expanded={open}
								onClick={() => {
									const next = new Set(expanded);
									if (open) next.delete(id);
									else next.add(id);
									setExpanded(next);
								}}
							>
								{open ? <ExpandMoreIcon /> : <ChevronRightIcon />}
							</IconButton>
						)}
						<code>
							<span className={array ? css.jsonDim : undefined}>{array ? key : JSON.stringify(key)}</span>
							<span className={css.jsonDim}>: </span>
							{container ? (
								<span className={css.jsonDim}>{Array.isArray(value) ? `[${count || ""}]` : `{${count || ""}}`}</span>
							) : (
								<JsonLiteral value={value} />
							)}
						</code>
						<Menu.Root>
							<Menu.Trigger
								render={
									<IconButton
										className={css.jsonMore}
										hierarchy="tertiary"
										density="compact"
										aria-label={`More actions for ${brief}`}
									/>
								}
							>
								<MoreHorizIcon />
							</Menu.Trigger>
							<Menu.Portal>
								<Menu.Positioner align="end" sideOffset={4}>
									<Menu.Popup>
										<Menu.Item onClick={() => void copy(value, false)}>Copy value</Menu.Item>
										<Menu.Item onClick={() => void copy(path, true)}>Copy path</Menu.Item>
									</Menu.Popup>
								</Menu.Positioner>
							</Menu.Portal>
						</Menu.Root>
					</div>
					{open && count > 0 && <div className={css.jsonBranch}>{subtree}</div>}
				</div>
			);
		});
	}
	const root = data !== null && typeof data === "object" ? data : null;
	const count = root ? Object.keys(root).length : 0;
	const noun = Array.isArray(root) ? "item" : "key";
	const rows =
		root && count ? (
			children(root, "$", "", true)
		) : (
			<code>
				<JsonLiteral value={data} />
			</code>
		);
	const all = groups.every((id) => expanded.has(id));
	return (
		<div className={css.jsonPanel}>
			<div className={css.jsonHeader}>
				<div>
					<strong>{label || "JSON"}</strong>
					{root && (
						<small>
							{count} {noun}
							{count === 1 ? "" : "s"}
						</small>
					)}
				</div>
				{groups.length > 0 && (
					<Button hierarchy="tertiary" onClick={() => setExpanded(new Set(all ? [] : groups))}>
						{all ? "Collapse all" : "Expand all"}
					</Button>
				)}
				<CopyButton
					hierarchy="tertiary"
					aria-label="Copy JSON"
					title="Copy JSON"
					value={() => JSON.stringify(data, null, 2)}
					onCopyError={() => setNotice("Could not copy. Check clipboard access.")}
				/>
			</div>
			<div className={css.jsonNotice} role="status">
				{notice}
			</div>
			<div className={`${css.scroll} ${css.jsonBody}`}>{rows}</div>
		</div>
	);
}
function readTests(value: unknown) {
	let report = value;
	if (typeof report === "string") {
		try {
			report = report.trimStart().startsWith("<") ? readJUnit(report) : parse(report);
		} catch {
			return null;
		}
		if (!fits(report)) return null;
	}
	const suites = obj(report).testResults;
	const cases = Array.isArray(report)
		? report
		: Array.isArray(suites)
			? suites.flatMap((s) => {
					const suite = obj(s);
					const assertions = list(suite.assertionResults);
					return assertions.length
						? assertions.map((x) => ({ ...obj(x), file: suite.name }))
						: suite.status === "failed"
							? [suite]
							: [];
				})
			: null;
	if (!cases || !fits(cases)) return null;
	return cases.map((row) => {
		const c = obj(row),
			state = str(c.status).toLowerCase();
		const status = ["passed", "pass", "ok", "success"].includes(state)
			? "Passed"
			: ["failed", "fail", "error", "failure"].includes(state)
				? "Failed"
				: ["skipped", "skip", "pending", "todo", "disabled"].includes(state)
					? "Skipped"
					: "Unknown";
		return {
			name: str(c.fullName ?? c.title ?? c.name) || "Unnamed test",
			file: str(c.file) || "Other tests",
			line: str(c.line ?? obj(c.location).line),
			ms: num(c.ms ?? c.duration),
			message: clean(str(c.message) || list(c.failureMessages).map(str).join("\n")),
			status,
		};
	});
}
function Tests({ data, title }: { data: unknown; title: string }) {
	const rows = readTests(data);
	const [finding, find] = useState(false);
	const [filter, set] = useState(0),
		[query, search] = useState("");
	if (!rows) return <small>Expected a test list, Vitest/Jest JSON or JUnit XML.</small>;
	const labels = ["All", "Failed", "Passed", "Skipped", "Unknown"];
	const groups = new Map<string, typeof rows>();
	for (const row of rows) {
		if (
			(filter && row.status !== labels[filter]) ||
			!info(row.name, row.file, row.message).toLowerCase().includes(query.toLowerCase())
		)
			continue;
		const key = row.status === "Failed" ? "" : row.file;
		if (!groups.has(key)) groups.set(key, []);
		groups.get(key)?.push(row);
	}
	const ms = rows.reduce((total, r) => total + (r.ms ?? 0), 0);
	return (
		<>
			<div className={css.head}>
				<strong>{title || "Tests"}</strong>
				<span className={css.spacer} />
				<small>
					{rows.length} tests{rows.some((r) => r.ms != null) ? ` · ${Number(ms.toFixed(2))} ms total` : ""}
				</small>
			</div>
			<div className={css.filters}>
				{labels.map((label, i) => {
					const n = i ? rows.filter((r) => r.status === label).length : rows.length;
					return n || !i ? (
						<Button hierarchy="tertiary" key={label} aria-pressed={filter === i} onClick={() => set(i)}>
							<span className={!i || i > 2 ? css.dim : tone(label)}>{i ? `${n} ${label.toLowerCase()}` : "All"}</span>
						</Button>
					) : null;
				})}
				<Button
					hierarchy="tertiary"
					aria-expanded={finding}
					onClick={() => {
						if (finding) search("");
						find(!finding);
					}}
				>
					{finding ? "Clear search" : "Search"}
				</Button>
			</div>
			{finding && (
				<div className={css.body}>
					<Filter name="Find tests" value={query} set={search} />
				</div>
			)}
			{!groups.size && <small className={css.body}>No matching tests.</small>}
			{[...groups]
				.sort(([a], [b]) => Number(!b) - Number(!a))
				.flatMap(([key, tests]) =>
					tests.map((r, i) => {
						const path = r.file + (r.line ? ":" + r.line : "");
						return (
							<details key={`${key}:${i}:${r.name}`} open={!key || !!query}>
								<summary>
									<span className={css.face}>
										<strong>{r.name}</strong>
										<span className={css.spacer} />
										<span className={`${css.state} ${r.status === "Skipped" ? css.dim : tone(r.status)}`}>
											{r.status}
										</span>
										{r.ms != null && <small>{r.ms} ms</small>}
									</span>
								</summary>
								<div className={css.body}>
									<div className={css.path}>
										<code>{path}</code>
										<span className={css.spacer} />
										<Copy label="Copy test details" value={`${r.name}\n${path}\n${r.message}`} />
									</div>
									{r.message && <pre className={css.failure}>{r.message}</pre>}
								</div>
							</details>
						);
					}),
				)}
		</>
	);
}
const levels = ["All", "Error", "Warning", "Info", "Debug", "Other"];
function logLine(value: unknown, index: number) {
	const raw = clean(str(value) || JSON.stringify(value)),
		record = obj(typeof value === "string" && raw.trimStart().startsWith("{") ? parse(raw) : value);
	const priority = num(record.level),
		hint = str(record.level ?? record.severity) || raw.slice(0, 140);
	const level =
		priority !== undefined
			? priority >= 50
				? 1
				: priority >= 40
					? 2
					: priority >= 30
						? 3
						: 4
			: /\b(error|err|fail(?:ed)?|fatal|panic|critical|exception)\b/i.test(hint)
				? 1
				: /\bwarn(?:ing)?\b/i.test(hint)
					? 2
					: /\b(info|notice|success|pass)\b/i.test(hint)
						? 3
						: /\b(debug|trace|verbose)\b/i.test(hint)
							? 4
							: 5;
	return { raw, level, index, count: 1 };
}
function Logs({ node }: { node: ExtraProps["node"] }) {
	const { output, command, exit } = node.props;
	const [query, search] = useState(""),
		[active, select] = useState(0),
		[wrap, toggle] = useState(true),
		[level, choose] = useState(0),
		[expanded, expand] = useState<number[]>([]);
	const region = useRef<HTMLDivElement>(null);
	if (typeof output !== "string" && !Array.isArray(output)) return <small>Expected text or a list of log lines.</small>;
	const raw = typeof output === "string" ? output.split(/\r?\n/) : output;
	const lines = raw.slice(0, 5000).map(logLine);
	const unfolded = new Set(expanded);
	const shown: typeof lines = [];
	for (const line of lines) {
		if (level && line.level !== level) continue;
		const prev = shown.at(-1);
		if (prev && prev.raw === line.raw && prev.index + prev.count === line.index && !unfolded.has(prev.index))
			prev.count++;
		else shown.push(line);
	}
	const matches = query ? shown.slice(0, 1200).filter((l) => l.raw.toLowerCase().includes(query.toLowerCase())) : [];
	const current = matches[active]?.index;
	function step(delta: number) {
		if (!matches.length) return;
		const next = (active + matches.length + delta) % matches.length;
		select(next);
		const area = region.current;
		const item = area?.querySelector<HTMLElement>(`[data-line="${matches[next]?.index}"]`);
		if (area && item) area.scrollTop = item.offsetTop - area.clientHeight / 3;
	}
	return (
		<>
			<div className={css.head}>
				<span className={css.command}>
					<code>{str(command) || "Output"}</code>
					{str(command) && <Copy label="Copy command" value={str(command)} />}
				</span>
				<span className={css.spacer} />
				{exit != null && <b className={exit === 0 ? css.good : css.bad}>Exit {str(exit)}</b>}
				<Copy
					label="Copy output"
					value={() => (typeof output === "string" ? clean(output) : lines.map((x) => x.raw).join("\n"))}
				/>
			</div>
			{raw.length > 5000 && <small>Filtering the first 5,000 lines.</small>}
			<div className={css.logTools}>
				<div>
					<Picker
						label="Log level"
						labels={levels.map((s, i) => `${s} (${i ? lines.filter((x) => x.level === i).length : lines.length})`)}
						index={level}
						choose={(i) => {
							choose(i);
							select(0);
						}}
					/>
				</div>
				<Button hierarchy="tertiary" aria-pressed={wrap} onClick={() => toggle(!wrap)}>
					Wrap {wrap ? "on" : "off"}
				</Button>
				<div className={css.logSearch}>
					<Input
						aria-label="Search logs"
						placeholder="Search logs"
						value={query}
						maxLength={128}
						autoComplete="off"
						onValueChange={(q) => {
							search(q);
							select(0);
						}}
						onKeyDown={(e) => {
							if (e.key === "Enter") {
								e.preventDefault();
								step(e.shiftKey ? -1 : 1);
							}
						}}
					/>
				</div>
			</div>
			{query && (
				<div className={css.head}>
					<small>
						{current != null ? active + 1 : 0}/{matches.length} rows
					</small>
					<Button disabled={!matches.length} onClick={() => step(-1)}>
						Previous
					</Button>
					<Button disabled={!matches.length} onClick={() => step(1)}>
						Next
					</Button>
				</div>
			)}
			<div
				ref={region}
				className={`${css.scroll} ${css.consoleBody}`}
				role="region"
				aria-label="Log output"
				tabIndex={0}
			>
				{shown.slice(0, 1200).map((l) => {
					const pos = query ? l.raw.toLowerCase().indexOf(query.toLowerCase()) : -1;
					return (
						<div
							className={css.line}
							key={l.index}
							data-level={l.level}
							data-line={l.index}
							aria-current={l.index === current}
						>
							<small>{l.index + 1}</small>
							<code data-wrap={wrap} className={l.level === 1 ? css.bad : l.level === 2 ? css.wait : undefined}>
								{pos < 0 ? (
									l.raw
								) : (
									<>
										{l.raw.slice(0, pos)}
										<mark>{l.raw.slice(pos, pos + query.length)}</mark>
										{l.raw.slice(pos + query.length)}
									</>
								)}
							</code>
							{l.count > 1 && (
								<Button
									aria-label={`Expand ${l.count} repeated lines`}
									onClick={() => expand([...expanded, ...Array.from({ length: l.count }, (_, i) => l.index + i)])}
								>
									×{l.count}
								</Button>
							)}
						</div>
					);
				})}
				{shown.length > 1200 && <small>First 1,200 rows shown.</small>}
				{!shown.length && <small>No lines.</small>}
			</div>
		</>
	);
}
function traceText(value: unknown, depth = 0): string {
	if (depth > 8) return "";
	if (typeof value === "string") return value;
	if (Array.isArray(value)) return value.map((x) => traceText(x, depth + 1)).join("\n");
	const v = obj(value);
	const title = [str(v.name), str(v.message)].filter(Boolean).join(": "),
		stack = str(v.stack);
	return [
		title && stack.startsWith(title) ? "" : title,
		stack,
		...list(v.errors).map((x) => "Related: " + traceText(x, depth + 1)),
		v.cause ? "Caused by: " + traceText(v.cause, depth + 1) : "",
	]
		.filter(Boolean)
		.join("\n");
}
function frames(text: string) {
	const rows = text.split(/\r?\n/),
		out: { frame: boolean; external: boolean; text: string }[] = [];
	for (let i = 0; i < rows.length; i++) {
		const s = rows[i]?.trim() ?? "",
			next = rows[i + 1]?.trim() ?? "";
		if (!s) continue;
		const go = /\.go:\d+/.test(next),
			rust = /^\d+: /.test(s),
			python = /^File ".+", line \d+/.test(s);
		const frame =
			go || rust || python || /^at\s/.test(s) || /@(?:.*:\d+|\[native code\])/.test(s) || /:\d+(?::\d+)?$/.test(s);
		const pair =
			go || (rust && /^at /.test(next)) || (python && next && !/^File /.test(next) && /^\s/.test(rows[i + 1] ?? ""));
		const line = pair ? s + "\n" + next : s;
		if (pair) i++;
		const external =
			frame &&
			/node_modules|node:|java\.base|site-packages|lib\/python|\/src\/runtime\/|\[native code\]|^\d+: (?:core|std|__rustc)::/.test(
				line,
			);
		const prev = out.at(-1);
		if (!frame && prev && !prev.frame) prev.text += "\n" + s;
		else out.push({ frame, external, text: line });
	}
	return out;
}
function Trace({ data, title }: { data: unknown; title: string }) {
	const [show, set] = useState(false);
	const text = clean(traceText(data));
	if (!text) return <small>Expected an error with a stack or plain trace text.</small>;
	const rows = frames(text),
		total = rows.filter((r) => r.frame).length,
		count = rows.filter((r) => r.external).length;
	return (
		<>
			<div className={css.head}>
				<strong>{title || "Stack trace"}</strong>
				<small>
					{total} {total === 1 ? "frame" : "frames"}
				</small>
				<span className={css.spacer} />
				{count > 0 && (
					<Button hierarchy="tertiary" aria-pressed={show} onClick={() => set(!show)}>
						{show ? "Hide" : "Show"} {count} library {count === 1 ? "frame" : "frames"}
					</Button>
				)}
				<Copy label="Copy trace" value={text} />
			</div>
			<div className={`${css.scroll} ${css.frames}`}>
				{rows.slice(0, 600).map((r, i) =>
					!r.frame ? (
						<pre key={i} className={`${css.failure} ${css.bad}`}>
							{r.text}
						</pre>
					) : r.external && !show ? null : (
						<details key={i}>
							<summary>
								<code className={r.external ? css.dim : undefined}>{r.text.split("\n")[0]}</code>{" "}
								{r.external && <small>library</small>}
							</summary>
							<div className={css.body}>
								<pre>{r.text}</pre>
								<span>
									<Copy label="Copy frame" value={r.text} />
								</span>
							</div>
						</details>
					),
				)}
				{rows.length > 600 && <small>Showing the first 600 entries.</small>}
			</div>
			<details>
				<summary>Full trace</summary>
				<div className={css.body}>
					<pre className={css.patch}>{text}</pre>
				</div>
			</details>
		</>
	);
}
export function Reviews({ node }: ExtraProps) {
	const p = node.props;
	if (!fits(p)) return <small>Review data is too large or too deeply nested.</small>;
	const title = str(p.title);
	return (
		<section
			key={node.type + node.key}
			className={`${css.review} ${["Tests", "Changes", "Threads", "PullRequest", "Commits", "Logs", "StackTrace"].includes(node.type) ? css.sheet : ""}`}
			aria-label={title || node.type}
		>
			{node.type === "Tests" ? (
				<Tests data={p.results} title={title} />
			) : node.type === "Json" ? (
				<Json data={p.value ?? null} label={str(p.label)} />
			) : node.type === "Logs" ? (
				<Logs node={node} />
			) : node.type === "StackTrace" ? (
				<Trace data={p.trace} title={title} />
			) : (
				<Project node={node} />
			)}
		</section>
	);
}
