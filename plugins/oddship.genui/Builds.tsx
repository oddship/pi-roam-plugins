// SPDX-License-Identifier: MIT
import { useState, type ReactNode } from "react";
import type { ExtraProps } from "./extra.ts";
import { Input, Picker } from "./ui.tsx";
import css from "./Builds.module.css";

// Reports are inert snapshots. In particular, filenames, URLs, logs and suggested
// patches are just text, never editor handles, commands or markup.
type Data = Record<string, unknown>;
type Entry = {
	title: string;
	keyLabel?: string;
	group: string;
	tag: string;
	meta: string;
	body: ReactNode;
	start?: number;
	width?: number;
	progress?: number;
	milestone?: boolean;
	expanded?: boolean;
};
type Report = { heading: string; totals?: string[]; rows: Entry[]; axis?: [string, string]; groups?: string[] };
function obj(v: unknown): Data {
	return v && typeof v === "object" && !Array.isArray(v) ? (v as Data) : {};
}
function list(v: unknown): unknown[] {
	return Array.isArray(v) ? v.slice(0, 200) : [];
}
function entries(v: unknown) {
	return Object.entries(Array.isArray(v) ? list(v) : obj(v)).slice(0, 200);
}
function s(v: unknown): string {
	return typeof v === "string" ? v.slice(0, 2048) : typeof v === "number" || typeof v === "boolean" ? String(v) : "";
}
function num(v: unknown) {
	return typeof v === "number" && Number.isFinite(v) && Math.abs(v) < 1e15 ? v : undefined;
}
function fmt(n: number) {
	return Number.isFinite(n) ? String(+n.toPrecision(5)) : "—";
}
function join(...items: unknown[]) {
	return items.map(s).filter(Boolean).join(" · ");
}
function names(v: unknown) {
	return Array.isArray(v)
		? list(v)
				.slice(0, 20)
				.map((x) => s(obj(x).name ?? obj(x).login ?? x))
				.filter(Boolean)
				.join(", ")
				.slice(0, 2048)
		: s(obj(v).name ?? obj(v).login ?? v);
}
function facts(data: Data) {
	return Object.entries(data)
		.map(([k, v]) => (names(v) ? `${k}: ${names(v)}` : ""))
		.filter(Boolean)
		.join("\n")
		.slice(0, 8192);
}
function text(v: unknown) {
	return typeof v === "string" ? v.slice(0, 32000).split(/\r?\n/, 2000) : [];
}
function tone(tag: string) {
	if (/\b(fail(?:ed|ure)?|critical|error|high|urgent|blocked|risk|p0|regression)\b/i.test(tag)) return css.bad;
	if (/\b(pass(?:ed)?|done|success|fixed|merged|closed|improved|complete)\b/i.test(tag)) return css.good;
	if (/\b(warning|medium|p1|major|moderate)\b/i.test(tag)) return css.warn;
	return css.info;
}
function countLabel(count: number, noun: string) {
	return `${count} ${noun}${count === 1 ? "" : "s"}`;
}
function percent(value: number) {
	const rounded = +value.toFixed(1);
	if ((rounded === 100 || rounded === 0) && rounded !== value) return `${fmt(value)}%`;
	return `${rounded}%`;
}
function summary(rows: Entry[]) {
	const tags = new Map<string, number>();
	for (const r of rows) if (r.tag) tags.set(r.tag, (tags.get(r.tag) ?? 0) + 1);
	return [...tags].slice(0, 8).map(([k, v]) => `${v} ${k}`);
}
function findings(input: unknown, title: string, mode: string): Report {
	const d = obj(input),
		rows: Entry[] = [];
	function add(r: Data, path?: unknown) {
		const location = obj(r.location),
			start = obj(location.start),
			span = obj(obj(list(r.labels)[0]).span);
		const file = s(path ?? r.file ?? r.filePath ?? r.filename ?? location.path),
			line = s(r.line ?? start.line ?? location.row ?? span.line),
			col = s(r.column ?? start.column ?? location.column ?? span.column);
		const msg = s(r.title ?? r.issue ?? r.message ?? r.description);
		if (!msg || rows.length >= 200) return;
		const sev = r.severity === 2 ? "error" : r.severity === 1 ? "warning" : s(r.severity ?? r.level) || "info";
		const status = s(r.status) || "open";
		rows.push({
			title: msg,
			tag: sev,
			group: mode === "File" ? file || s(r.area) || "General" : mode === "Status" ? status : sev,
			meta: join(
				[file, line, col].filter(Boolean).join(":"),
				r.area,
				r.rule ?? r.ruleId ?? r.category ?? r.code,
				r.status,
			),
			body: facts({
				Detail: r.detail,
				Evidence: r.evidence,
				Help: r.help,
				Fix: obj(r.fix).text ?? obj(r.fix).message ?? r.fix,
				Reference: r.url,
				Resolution: r.resolution,
			}),
		});
	}
	for (const r of list(d.findings ?? d.diagnostics ?? input).map(obj)) {
		if (Array.isArray(r.messages)) {
			for (const m of list(r.messages)) add(obj(m), r.filePath);
		} else add(r);
	}
	for (const run of list(d.runs).map(obj))
		for (const item of list(run.results).map(obj)) {
			const loc = obj(obj(list(item.locations)[0]).physicalLocation),
				region = obj(loc.region);
			add({
				...item,
				message: obj(item.message).text,
				file: obj(loc.artifactLocation).uri,
				line: region.startLine,
				column: region.startColumn,
			});
		}
	for (const l of text(input)) {
		const m = /^(.+?)\((\d+),(\d+)\): (error|warning) (TS\d+): (.*)$/.exec(l.slice(0, 2048));
		if (m) add({ file: m[1], line: m[2], column: m[3], severity: m[4], rule: m[5], title: m[6] });
	}
	const order = ["critical", "p0", "error", "high", "p1", "warning", "medium", "p2", "low", "info"];
	const rank = (x: Entry) => (order.indexOf(x.tag.toLowerCase()) + order.length + 1) % (order.length + 1);
	rows.sort((a, b) => rank(a) - rank(b));
	return { heading: join(title || d.game, d.verdict), totals: summary(rows), rows };
}

type Count = { covered: number; total: number };
function coverage(input: unknown, mode: string): Report {
	const files = new Map<string, { counts: Map<string, Count>; missed: string[] }>();
	function file(path: string) {
		let f = files.get(path);
		if (!f && files.size < 200) {
			f = { counts: new Map(), missed: [] };
			files.set(path, f);
		}
		return f;
	}
	function count(path: string, key: string, total: unknown, covered: unknown) {
		const n = num(total),
			hit = num(covered);
		if (n === undefined || hit === undefined || hit < 0 || hit > n) return;
		const f = file(path),
			old = f?.counts.get(key);
		f?.counts.set(key, { total: n + (old?.total ?? 0), covered: hit + (old?.covered ?? 0) });
	}
	const data = obj(input).files ?? input;
	for (const [key, val] of entries(data)) {
		if (key === "total" && !Array.isArray(data)) continue;
		const r = obj(val),
			py = obj(r.summary),
			path = s(r.path ?? r.file ?? r.name ?? key);
		for (const k of ["lines", "statements", "functions", "branches"])
			count(path, k, obj(r[k]).total, obj(r[k]).covered);
		count(path, "lines", py.num_statements ?? r.total, py.covered_lines ?? r.covered);
		count(path, "branches", py.num_branches, py.covered_branches);
		if (files.has(path)) files.get(path)?.missed.push(...list(r.missing_lines ?? r.missed).map(s));
	}
	let source = "";
	for (const l of text(input)) {
		if (l.startsWith("SF:")) source = l.slice(3);
		if (l === "end_of_record") source = "";
		const line = /^DA:(\d+),(\d+)/.exec(l);
		if (source && line) {
			count(source, "lines", 1, +line[2]! > 0 ? 1 : 0);
			if (Number(line[2]) === 0) file(source)?.missed.push(line[1]!);
		}
		const go = /^(.+):(\d+)\.\d+,(\d+)\.\d+ (\d+) (\d+)$/.exec(l.slice(0, 2048));
		if (go) {
			count(go[1]!, "statements", +go[4]!, +go[5]! > 0 ? +go[4]! : 0);
			if (Number(go[5]) === 0) files.get(go[1]!)?.missed.push(`${go[2]}–${go[3]}`);
		}
	}
	const rows: Entry[] = [],
		totals = new Map<string, Count>();
	for (const [path, f] of files) {
		const details: string[] = [];
		for (const [key, c] of f.counts) {
			const prev = totals.get(key) ?? { covered: 0, total: 0 };
			totals.set(key, { total: prev.total + c.total, covered: prev.covered + c.covered });
			details.push(`${key}: ${c.covered}/${c.total}`);
		}
		const [unit, c] = [...f.counts][0]!;
		const pct = c.total ? (100 * c.covered) / c.total : undefined;
		rows.push({
			group: mode === "Folder" ? path.slice(0, path.lastIndexOf("/") + 1) || "Root" : unit,
			title: path,
			tag: pct === undefined ? "—" : percent(pct),
			width: pct,
			meta: `${c.total - c.covered} missed of ${c.total} ${unit}`,
			body: join(...details) + (f.missed.length ? "\nUncovered lines: " + f.missed.join(", ").slice(0, 2048) : ""),
		});
	}
	if (mode === "Lowest first") rows.sort((a, b) => (a.width ?? 101) - (b.width ?? 101));
	else rows.sort((a, b) => a.title.localeCompare(b.title));
	return {
		heading: countLabel(rows.length, "file"),
		totals: [...totals].map(([k, v]) => `${k} ${v.total ? percent((100 * v.covered) / v.total) : "—"}`),
		rows,
	};
}

function dependencies(input: unknown, mode: string): Report {
	const d = obj(input),
		audit = obj(d.audit ?? input),
		rows: Entry[] = [];
	for (const [key, v] of entries(audit.vulnerabilities ?? audit.advisories)) {
		const r = obj(v),
			fix = obj(r.fixAvailable),
			tag = s(r.severity) || "unknown";
		rows.push({
			title: s(r.name ?? r.module_name ?? key),
			group: mode === "Severity" ? tag : "Advisories",
			tag,
			meta: join(
				r.range ?? r.vulnerable_versions,
				r.isDirect ? "direct" : "",
				fix.version
					? `Fix: ${join(fix.name, fix.version, fix.isSemVerMajor ? "major" : "")}`
					: r.fixAvailable === false
						? "No fix"
						: r.fixAvailable
							? "Fix available"
							: "",
			),
			body: [
				facts({ Title: r.title, Recommendation: r.recommendation, Effects: r.effects }),
				...list(r.via)
					.slice(0, 12)
					.map((a) => join(obj(a).title ?? a, obj(a).range, obj(a).url)),
			]
				.filter(Boolean)
				.join("\n")
				.slice(0, 4096),
		});
	}
	for (const [key, v] of entries(d.outdated ?? input)) {
		const r = obj(v),
			name = s(r.name ?? key),
			from = s(r.current ?? r.version),
			to = s(r.latest ?? r.latest_version ?? r.wanted);
		if (!to || to === from || rows.length >= 200) continue;
		const a = from.split("."),
			b = to.split(".");
		const delta = !from
			? "Missing"
			: !/^v?\d+\.\d+/.test(from) || !/^v?\d+\.\d+/.test(to)
				? "Other"
				: a[0] !== b[0]
					? "Major"
					: a[1] !== b[1]
						? "Minor"
						: "Patch";
		rows.push({
			title: name,
			group: mode === "Severity" ? s(r.severity) || "Unscored" : delta,
			tag: join(delta, r.severity),
			meta: join(`${from || "—"} → ${to}`, r.type ?? r.dependencyType),
			body: facts({ Wanted: r.wanted, Note: r.note, Deprecated: r.isDeprecated, Source: r.latest_filetype }),
		});
	}
	return { heading: countLabel(rows.length, "dependency notice"), rows };
}
function state(r: Data) {
	return (s(r.conclusion) || s(r.status ?? r.state ?? r.bucket) || "unknown").toLowerCase().replace(/_/g, " ");
}
function timing(r: Data) {
	const start = Date.parse(s(r.startedAt)),
		end = Date.parse(s(r.completedAt));
	const seconds = num(r.duration) ?? (Number.isFinite(start) && end >= start ? (end - start) / 1000 : undefined);
	return { seconds, label: seconds === undefined ? s(r.duration) : `${fmt(seconds)}s` };
}
function pipeline(input: unknown, mode: string): Report {
	const d = obj(input),
		rows: Entry[] = [];
	let max = 0;
	for (const stage of list(d.stages ?? d.jobs ?? input).map(obj)) {
		const jobs = list(stage.jobs),
			group = s(jobs.length ? stage.name : (stage.workflow ?? stage.stage)) || "Jobs";
		for (const job of jobs.length ? jobs.map(obj) : [stage]) {
			if (rows.length >= 200) break;
			if (!s(job.name)) continue;
			const t = timing(job),
				tag = state(job),
				steps = list(job.steps).slice(0, 50).map(obj);
			max = Math.max(max, t.seconds ?? 0);
			const body = join(job.message, job.description, job.detail, job.log);
			rows.push({
				title: s(job.name),
				group: mode === "Status" ? tag : group,
				tag,
				width: t.seconds,
				meta: join(t.label, steps.length ? countLabel(steps.length, "step") : "", mode === "Status" ? group : ""),
				expanded: tone(tag) === css.bad,
				body: steps.length ? (
					<>
						{body}
						<ol>
							{steps.map((step, i) => (
								<li key={i}>
									<span className={css.line}>
										<span>{join(step.name, timing(step).label)}</span>
										<strong className={tone(state(step))}>{state(step)}</strong>
									</span>
									{join(step.message, step.log)}
								</li>
							))}
						</ol>
					</>
				) : (
					body
				),
			});
		}
	}
	for (const row of rows) row.width = max && row.width !== undefined ? (100 * row.width) / max : undefined;
	return {
		heading: join(
			d.name ?? d.workflowName,
			d.branch ?? d.headBranch,
			s(d.sha ?? d.headSha).slice(0, 9),
			d.conclusion || d.status,
		),
		totals: summary(rows),
		rows,
	};
}
function average(v: unknown) {
	const nums = list(v)
		.map(num)
		.filter((n): n is number => n !== undefined);
	return nums.length ? nums.reduce((a, b) => a + b, 0) / nums.length : num(v);
}
function benchmark(input: unknown, unit: string, mode: string): Report {
	const d = obj(input),
		rows: Entry[] = [],
		runs = list(d.runs ?? d.results ?? input).map(obj);
	for (const f of list(d.files).map(obj))
		for (const g of list(f.groups).map(obj)) {
			if (runs.length >= 200) break;
			for (const r of list(g.benchmarks)
				.map(obj)
				.slice(0, 200 - runs.length))
				runs.push({ ...r, group: g.fullName });
		}
	const metric = mode.startsWith("Metric: ") ? mode.slice(8) : "";
	const metrics = obj(d.metrics),
		key = s(d.groupBy);
	for (const r of runs) {
		const title = s(r.name ?? r.command);
		if (!title) continue;
		const before = average(r.before),
			after = average(r.after),
			context = obj(r.context),
			c1 = obj(r.contextBefore),
			c2 = obj(r.contextAfter);
		const changed = [...new Set([...Object.keys(c1), ...Object.keys(c2)])].filter(
			(k) => s(c1[k]) !== s(c2[k]) && k !== r.varies,
		);
		const conditions = [
			facts(context),
			facts({ Varies: r.varies }),
			facts(c1) ? "Before\n" + facts(c1) : "",
			facts(c2) ? "After\n" + facts(c2) : "",
			s(r.note),
		]
			.filter(Boolean)
			.join("\n");
		const suffix = s(r.unit) || unit;
		if (before !== undefined && after !== undefined) {
			const diff = after - before,
				change = before !== 0 ? (diff / Math.abs(before)) * 100 : undefined;
			const tag = changed.length
				? "Conditions differ"
				: diff === 0
					? "Unchanged"
					: Math.abs(diff) <= (num(r.stddev) ?? 0)
						? "Within σ"
						: diff > 0 === (r.better === "higher")
							? "Improved"
							: "Regression";
			rows.push({
				group: mode === "Outcome" ? tag : suffix || "Comparisons",
				title,
				tag,
				width: Math.abs(change ?? 0),
				meta: join(
					`${fmt(before)} → ${fmt(after)} ${suffix}`,
					change === undefined ? "" : `${change > 0 ? "+" : ""}${percent(change)}`,
					r.better === "higher" ? "Higher is better" : "Lower is better",
				),
				body: [conditions, facts({ Before: r.before, After: r.after, σ: r.stddev, Uncontrolled: changed })]
					.filter(Boolean)
					.join("\n"),
			});
		} else {
			const spec = obj(metrics[metric]),
				m = obj(r.metrics),
				value = metric ? average(m[metric]) : (num(r.mean) ?? average(r.times));
			const label = metric ? s(spec.unit) || suffix : suffix || (r.hz ? "ms" : r.command ? "s" : "");
			const group = s(r.group) || (key ? s(context[key]) : "") || "Runs";
			const tag = s(r.status) || (metric && value === undefined ? "Not measured" : "");
			rows.push({
				title,
				tag,
				group: mode === "Outcome" ? tag || "Measured" : group,
				width: value,
				meta: join(
					value === undefined ? facts(m).replaceAll("\n", " · ") : `${fmt(value)} ${label}`,
					r.hz ? `${fmt(num(r.hz) ?? 0)} ops/s` : "",
					r.stddev ? `σ ${s(r.stddev)}` : "",
				),
				body: [
					conditions,
					facts(m),
					facts({
						Mean: r.mean,
						Min: r.min,
						Max: r.max,
						Median: r.median,
						σ: r.stddev ?? r.sd,
						Samples: r.times ?? r.samples,
					}),
				]
					.filter(Boolean)
					.join("\n"),
			});
		}
	}
	const max = Math.max(0, ...rows.map((r) => r.width ?? 0));
	for (const row of rows) row.width = max && row.width !== undefined ? (100 * row.width) / max : undefined;
	const spec = obj(metrics[metric]);
	return {
		heading: join(
			metric ? `${s(spec.label) || metric} · ${spec.better === "higher" ? "Higher" : "Lower"} is better` : "Benchmark",
			countLabel(rows.length, "result"),
		),
		totals: summary(rows),
		rows,
	};
}
function board(input: unknown, columns: unknown, mode: string): Report {
	const d = obj(input),
		rows: Entry[] = [],
		groups = list(columns).map(s).filter(Boolean);
	function label(v: unknown) {
		return s(v)
			.toLowerCase()
			.replace(/[_-]/g, " ")
			.replace(/\b\w/g, (x) => x.toUpperCase());
	}
	for (const r of list(d.tasks ?? d.issues ?? input).map(obj)) {
		const title = s(r.title ?? r.name);
		if (!title) continue;
		const status = r.isDraft ? "Draft" : r.mergedAt ? "Merged" : label(r.status ?? r.state) || "Unassigned";
		const owner = names(r.owner ?? r.assignees ?? r.assignee ?? r.author),
			priority = label(r.priority),
			key = s(r.key) || (r.number ? "#" + s(r.number) : "");
		const group =
			mode === "Owner"
				? owner || "Unassigned"
				: mode === "Priority"
					? priority || "None"
					: (groups.find((g) => label(g) === status) ?? status);
		const detail = s(r.detail ?? r.description ?? r.body);
		rows.push({
			title,
			keyLabel: key,
			tag: mode === "Status" ? priority : status,
			group,
			meta: join(
				mode === "Owner" ? "" : owner,
				r.due ? `Due ${s(r.due)}` : "",
				names(r.labels),
				r.agentsWorking ? `Agents: ${s(r.agentsWorking)}` : "",
			),
			body: [detail, facts({ Status: status, Priority: priority, Owner: owner, Reference: r.url })]
				.filter(Boolean)
				.join("\n"),
		});
	}
	const order = ["Backlog", "Todo", "In Progress", "In Review", "Blocked", "Done", "Cancelled"];
	if (mode === "Status" && !groups.length) groups.push(...order.filter((g) => rows.some((x) => x.group === g)));
	return { heading: countLabel(rows.length, "card"), rows, groups: mode === "Status" ? groups : [] };
}
const day = 86400000;
function iso(n: number) {
	return new Date(n * day).toISOString().slice(0, 10);
}
function date(v: unknown) {
	const raw = s(v);
	if (!/^\d{4}-\d\d-\d\d$/.test(raw)) return NaN;
	const n = Date.parse(raw) / day;
	return Number.isFinite(n) && iso(n) === raw ? n : NaN;
}
function roadmap(input: unknown, mode: string): Report {
	const rows: Entry[] = [];
	let min = Infinity,
		max = -Infinity,
		invalid = 0;
	for (const r of list(input).map(obj)) {
		const milestone = !!r.milestone,
			start = date(typeof r.milestone === "string" ? r.milestone : r.start);
		const end = milestone ? start : r.end != null ? date(r.end) : start + (num(r.days) ?? 1) - 1;
		if (!Number.isInteger(start) || !Number.isInteger(end) || end < start || end > 2932896 || !s(r.title)) {
			invalid++;
			continue;
		}
		min = Math.min(start, min);
		max = Math.max(end, max);
		const group = s(r.lane ?? r.group),
			owner = names(r.owner),
			progress = num(r.progress),
			after = names(r.after);
		rows.push({
			title: s(r.title),
			tag: s(r.status) || (milestone ? "Milestone" : "Planned"),
			group: (mode === "Owner" ? owner : group) || "Schedule",
			meta: join(
				iso(start) + (end === start ? "" : " → " + iso(end)),
				progress !== undefined ? `${progress}%` : "",
				mode === "Owner" ? group : owner,
				after ? "After " + after : "",
			),
			start,
			width: end - start + 1,
			progress,
			milestone,
			body: join(milestone ? "Milestone" : countLabel(end - start + 1, "day"), r.detail, r.description),
		});
	}
	rows.sort((a, b) => a.start! - b.start!);
	const span = max - min + 1;
	for (const row of rows) {
		row.start = (100 * (row.start! - min)) / span;
		row.width = (100 * row.width!) / span;
	}
	return {
		heading: join(`${rows.length} scheduled`, invalid ? `${invalid} invalid entries omitted` : ""),
		rows,
		axis: rows.length ? [iso(min), iso(max)] : undefined,
	};
}
function Row({ row, type }: { row: Entry; type: string }) {
	const shade = type === "Coverage" && row.width === 100 ? css.good : tone(row.tag);
	const clamp = (n: number) => `${Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0}%`;
	const head = (
		<span className={css.head}>
			{row.keyLabel && <span className={css.keyLabel}>{row.keyLabel}</span>}
			<strong className={css.title}>{row.title}</strong>
			{row.tag && <b className={`${css.tag} ${shade}`}>{row.tag}</b>}
			{row.meta && <span className={css.meta}>{row.meta}</span>}
			{row.width !== undefined && (
				<span aria-hidden className={css.track}>
					<span
						className={shade}
						// ui-audit: inline — roadmap offsets and bar lengths are percentages of the supplied data range
						style={{ marginInlineStart: clamp(row.start ?? 0), width: clamp(row.width) }}
					>
						{row.milestone ? (
							<span className={css.diamond}>◆</span>
						) : (
							<>
								<span className={css.fill} />
								{row.progress !== undefined && (
									// ui-audit: inline — the completed portion varies by task
									<span className={css.progress} style={{ width: clamp(row.progress) }} />
								)}
							</>
						)}
					</span>
				</span>
			)}
		</span>
	);
	return row.body ? (
		<details className={css.row} open={row.expanded}>
			<summary>{head}</summary>
			<div className={css.body}>{row.body}</div>
		</details>
	) : (
		<div className={css.row}>{head}</div>
	);
}
function options(type: string, input: unknown) {
	switch (type) {
		case "Findings":
			return ["Severity", "File", "Status"];
		case "Coverage":
			return ["Lowest first", "Folder", "Path"];
		case "Dependencies":
			return ["Update type", "Severity"];
		case "Pipeline":
			return ["Stage", "Status"];
		case "Benchmark": {
			const metrics = new Set<string>();
			for (const r of list(obj(input).runs ?? input))
				for (const k of Object.keys(obj(obj(r).metrics)).slice(0, 24)) if (metrics.size < 24) metrics.add(k);
			return ["All results", "Outcome", ...[...metrics].map((k) => "Metric: " + k)];
		}
		case "Board":
			return ["Status", "Owner", "Priority"];
		default:
			return ["Lane", "Owner"];
	}
}
export function Builds({ node }: ExtraProps) {
	const p = node.props,
		[query, setQuery] = useState(""),
		[selected, select] = useState(0);
	const modes = options(node.type, p.results),
		mode = modes[selected] ?? modes[0]!;
	let report: Report;
	switch (node.type) {
		case "Findings":
			report = findings(p.items, s(p.title), mode);
			break;
		case "Coverage":
			report = coverage(p.report, mode);
			break;
		case "Dependencies":
			report = dependencies(p.report, mode);
			break;
		case "Pipeline":
			report = pipeline(p.run, mode);
			break;
		case "Benchmark":
			report = benchmark(p.results, s(p.unit), mode);
			break;
		case "Board":
			report = board(p.items, p.columns, mode);
			break;
		default:
			report = roadmap(p.items, mode);
	}
	const groups = new Map<string, Entry[]>(),
		filter = query.trim().toLowerCase();
	if (!filter) for (const name of report.groups ?? []) groups.set(name, []);
	for (const row of report.rows) {
		if (
			filter &&
			![row.keyLabel ? `${row.keyLabel} ${row.title}` : row.title, row.meta, row.tag, row.group].some((v) =>
				v.toLowerCase().includes(filter),
			)
		)
			continue;
		const rows = groups.get(row.group) ?? [];
		rows.push(row);
		groups.set(row.group, rows);
	}
	const flat =
		(node.type === "Findings" && mode === "Severity") ||
		(node.type === "Dependencies" && mode === "Update type" && !groups.has("Advisories")) ||
		(node.type === "Coverage" && mode !== "Folder" && groups.size === 1) ||
		(node.type === "Pipeline" && mode === "Status") ||
		(node.type === "Benchmark" && mode === "Outcome" && !groups.has("Measured"));
	return (
		<section aria-label={node.type} className={css.report} data-kind={node.type}>
			<div className={css.overview}>
				{report.heading && <strong>{report.heading}</strong>}
				{report.totals?.map((total) => <span key={total}>{total}</span>)}
			</div>
			{report.rows.length === 200 && <small>Showing up to 200 entries; totals reflect displayed data only.</small>}
			{!!report.rows.length && (
				<div className={css.tools}>
					<Picker label={`${node.type} view`} labels={modes} index={modes.indexOf(mode)} choose={select} />
					<Input
						aria-label={`Filter ${node.type} summaries`}
						value={query}
						onValueChange={setQuery}
						maxLength={120}
						placeholder="Filter…"
						autoComplete="off"
					/>
				</div>
			)}
			{!report.rows.length ? (
				<span className={css.meta}>No recognized entries in this snapshot.</span>
			) : !groups.size ? (
				<span role="status">No matches</span>
			) : (
				<div className={node.type === "Board" ? css.board : undefined}>
					{report.axis && (
						<div className={css.axis}>
							<span>{report.axis[0]}</span>
							<span>{report.axis[1]}</span>
						</div>
					)}
					{[...groups].map(([name, rows]) => (
						<section key={name} className={css.group}>
							{!flat && (
								<div className={css.groupLabel}>
									<strong>{name}</strong>
									<span>{rows.length}</span>
								</div>
							)}
							{rows.map((row, i) => (
								<Row key={`${i}:${row.title}`} row={row} type={node.type} />
							))}
						</section>
					))}
				</div>
			)}
		</section>
	);
}
