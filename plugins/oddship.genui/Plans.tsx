// SPDX-License-Identifier: MIT
import { tileSample } from "./tiles.ts";
import { changedRegions, pixelDiff, formatPixelShare } from "./diffRegions.ts";
import { landscape } from "./landscape.ts";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { ExtraProps } from "./extra.ts";
import { Button, Input, Picker, Switch, TextArea } from "./ui.tsx";
import { pixels } from "./Media.tsx";
import css from "./Plans.module.css";

type Row = Record<string, unknown>;
type Props = { p: Row; insert?: ((s: string) => void) | undefined };
function record(x: unknown): Row {
	return x && typeof x === "object" && !Array.isArray(x) ? (x as Row) : {};
}
function factsOf(x: unknown) {
	const entries = Object.entries(record(x));
	if (entries.length > 48) throw Error("At most 48 facts per item");
	return entries;
}
function list(x: unknown, limit = 100): unknown[] {
	if (!Array.isArray(x)) return [];
	if (x.length > limit) throw new Error(`List exceeds ${limit} entries`);
	return x;
}
function str(x: unknown): string {
	return typeof x === "string" || typeof x === "boolean" || typeof x === "number" ? String(x) : "";
}
function num(x: unknown, fallback = 0) {
	const n = Number(str(x));
	return str(x).trim() && Number.isFinite(n) && Math.abs(n) <= 1e9 ? n : fallback;
}
function fmt(n: number) {
	return String(Math.round(n * 100) / 100);
}
function label(x: unknown, i: number) {
	const r = record(x);
	return str(r.name ?? r.title ?? r.label ?? x) || `Item ${i + 1}`;
}
function join(...xs: unknown[]) {
	return xs.map(str).filter(Boolean).join(" · ");
}
function lines(x: unknown) {
	return (Array.isArray(x) ? list(x) : [x]).map(str).filter(Boolean).join(" · ");
}
function Toggle({ name, on, set }: { name: string; on: boolean; set: (v: boolean) => void }) {
	return (
		<Switch.Root aria-label={name} checked={on} onCheckedChange={set}>
			<Switch.Thumb />
		</Switch.Root>
	);
}
function Draft({ message, insert }: { message: string; insert: Props["insert"] }) {
	return (
		<details>
			<summary>Review draft</summary>
			<div className={css.text}>{message}</div>
			{insert && (
				<Button disabled={message.length > 4096} onClick={() => insert(message)}>
					Insert in composer
				</Button>
			)}
			{message.length > 4096 && <small>Too long to insert.</small>}
		</details>
	);
}
function Health({ p }: Props) {
	const [only, set] = useState(false);
	const order = ["off-track", "blocked", "at-risk", "on-track", "not-started", "done", "unknown"];
	const today = new Date();
	const date = [
		today.getFullYear(),
		String(today.getMonth() + 1).padStart(2, "0"),
		String(today.getDate()).padStart(2, "0"),
	].join("-");
	const items = list(p.items)
		.map((x, i) => {
			const r = record(x),
				raw = str(r.status).toLowerCase().replace(/[ _]/g, "-"),
				status = order.includes(raw) ? raw : "unknown";
			const due = str(r.due),
				late = status !== "done" && /^\d{4}-\d\d-\d\d$/.test(due) && due < date;
			return { r, i, status, due, late, name: label(x, i), attention: order.indexOf(status) < 3 || late };
		})
		.sort((a, b) => order.indexOf(a.status) - order.indexOf(b.status));
	const n = items.filter((x) => x.attention).length;
	if (!items.length) return <small>Nothing to report</small>;
	return (
		<section className={css.report} aria-label="Status">
			<div className={css.top}>
				<strong>
					{n === 0 ? "Nothing needs attention" : `${n} of ${items.length} ${n === 1 ? "needs" : "need"} attention`}
				</strong>
				<div className={css.filter}>
					<Toggle name="Only show items needing attention" on={only} set={set} />
					Attention only
				</div>
			</div>
			{only && !n && <small className={css.empty}>No items match this filter.</small>}
			{items
				.filter((x) => !only || x.attention)
				.map(({ i, r, name, due, status, late }) => {
					const value = num(r.progress, -1),
						meta = join(r.owner, due);
					return (
						<div key={i} className={css.task} data-health={status}>
							<div className={css.identity}>
								<strong>{name}</strong>
								{meta && (
									<small>
										{meta}
										{late && <span data-state="failed"> · Overdue</span>}
									</small>
								)}
							</div>
							<span className={css.health}>{status[0].toUpperCase() + status.slice(1).replaceAll("-", " ")}</span>
							{value >= 0 && value <= 100 && (
								<div className={css.completion}>
									<svg role="progressbar" aria-label={name} aria-valuenow={value} className={css.track}>
										<rect width="100%" height="100%" rx="3" />
										<rect width={`${value}%`} height="100%" rx="3" />
									</svg>
									{fmt(value)}%
								</div>
							)}
							{str(r.note) && <small className={css.comment}>{str(r.note)}</small>}
						</div>
					);
				})}
		</section>
	);
}
function effort(values: string[]) {
	const factors = new Map<string, number>([
		["m", 1],
		["min", 1],
		["minute", 1],
		["h", 60],
		["hr", 60],
		["hour", 60],
		["d", 480],
		["day", 480],
		["w", 2400],
		["week", 2400],
	]);
	const sums = new Map<string, number>();
	let skipped = 0;
	for (const s of values) {
		const match = /^((?:\d+\.)?\d+|\.\d+)\s*([a-z]*)$/i.exec(s.trim());
		if (!match || num(match[1], -1) < 0) {
			skipped++;
			continue;
		}
		const unit = (match[2] ?? "").toLowerCase().replace(/s$/, "");
		const time = factors.get(unit);
		const key = time ? "h" : unit === "point" ? "pt" : unit;
		sums.set(key, (sums.get(key) ?? 0) + num(match[1]) * (time ? time / 60 : 1));
	}
	return join(Array.from(sums, ([u, n]) => `${fmt(n)} ${u}`).join(" + "), skipped ? `${skipped} not counted` : "");
}
function Plan({ p, insert }: Props) {
	const [changes, set] = useState<Record<number, boolean>>({});
	const steps = list(p.steps).map((x, i) => {
		const r = record(x);
		return { r, i, title: label(x, i), on: changes[i] ?? !r.optional };
	});
	const selected = steps.filter((x) => x.on);
	return (
		<section className={css.report} aria-label="Plan">
			<div className={css.top}>
				<div className={css.identity} aria-live="polite">
					<strong>
						{selected.length} of {steps.length} included
					</strong>
					<small>{effort(selected.map((x) => str(x.r.estimate)))}</small>
				</div>
				<Button hierarchy="tertiary" disabled={!Object.keys(changes).length} onClick={() => set({})}>
					Reset
				</Button>
			</div>
			{steps.map(({ r, i, title, on }) => (
				<div key={i} className={css.step}>
					<Toggle name={`Include step ${i + 1}: ${title}`} on={on} set={(v) => set({ ...changes, [i]: v })} />
					<div className={css.identity}>
						<strong>
							{i + 1}. {title}
						</strong>
						<small data-state={str(r.risk).toLowerCase() === "high" ? "failed" : ""}>
							{join(r.optional ? "Optional" : "", r.risk ? `${str(r.risk)} risk` : "")}
						</small>
						{str(r.detail) && <span>{str(r.detail)}</span>}
						{list(r.files, 32).length > 0 && (
							<code>
								{list(r.files, 32)
									.map((f) => str(record(f).path ?? f))
									.join(" · ")}
							</code>
						)}
					</div>
					<b>{str(r.estimate)}</b>
				</div>
			))}
			{selected.length > 0 && (
				<div className={css.weights}>
					<Draft
						insert={insert}
						message={"Proposed scope (only these steps):\n" + selected.map((x) => `${x.i + 1}. ${x.title}`).join("\n")}
					/>
				</div>
			)}
		</section>
	);
}
function Decision({ p, insert }: Props) {
	const [edits, set] = useState<Record<number, string>>({});
	const criteria = list(p.criteria, 24).map((x, i) => {
		const r = record(x),
			raw = edits[i] ?? str(r.weight ?? 1);
		return { name: label(x, i), note: str(r.note), raw, w: num(raw, -1) };
	});
	const sum = criteria.reduce((n, c) => n + c.w, 0);
	const valid = sum > 0 && criteria.every((c) => c.w >= 0);
	const options = list(p.options, 32)
		.map((x, i) => {
			const r = record(x),
				scores = criteria.map((c, j) => num(Array.isArray(r.scores) ? r.scores[j] : record(r.scores)[c.name], NaN));
			const total = scores.reduce((n, v, j) => n + (Number.isFinite(v) ? v : 0) * (criteria[j]?.w ?? 0), 0);
			return { r, name: label(x, i), i, scores, total: valid ? total / sum : 0 };
		})
		.sort((a, b) => b.total - a.total);
	if (!criteria.length || !options.length) return <>Provide options and scoring criteria.</>;
	const leaders = options.filter((o) => fmt(o.total) === fmt(options[0]!.total));
	const maxWeight = Math.max(5, ...list(p.criteria).map((x) => num(record(x).weight, 1)));
	const best = Math.max(...options.map((o) => Math.abs(o.total)), 0.000001);
	return (
		<section className={css.report} aria-label="Decision">
			<div className={css.top}>
				<strong aria-live="polite">
					{!valid ? "Check weights" : leaders.length > 1 ? "Tied for first" : `${leaders[0].name} ranks first`}
				</strong>
				<small>Weighted score</small>
			</div>
			{!valid && <small className={css.empty}>Use nonnegative weights with a positive total.</small>}
			{options.map(({ name, i, scores, total, r }) => (
				<details key={i} className={css.choice} data-best={valid && leaders.some((o) => o.i === i)}>
					<summary>
						<span className={css.scoreLine}>
							<strong>{name}</strong>
							{valid && (
								<>
									{options.some((o) => o.total < 0) ? (
										<span />
									) : (
										<svg className={css.track} aria-hidden="true">
											<rect width="100%" height="100%" rx="3" />
											<rect
												width={`${(100 * Math.abs(total)) / best}%`}
												x={total < 0 ? `${100 - (100 * Math.abs(total)) / best}%` : 0}
												height="100%"
												rx="3"
											/>
										</svg>
									)}
									<b>{total.toFixed(2)}</b>
								</>
							)}
						</span>
					</summary>
					<div className={css.reason}>
						<div className={css.breakdown}>
							{criteria.map((c, j) => (
								<span key={j}>
									{c.name} <b>{Number.isFinite(scores[j]) ? scores[j] : "—"}</b>
								</span>
							))}
						</div>
						{lines(r.pros) && <div>Pros: {lines(r.pros)}</div>}
						{lines(r.cons) && <div>Cons: {lines(r.cons)}</div>}
						{str(r.note) && <div>{str(r.note)}</div>}
						{valid && (
							<Draft
								insert={insert}
								message={`My choice: ${name}. Weighted score ${fmt(total)}. Weights: ${criteria.map((c) => `${c.name} ${c.w}`).join(", ")}.`}
							/>
						)}
					</div>
				</details>
			))}
			{options.some((o) => o.scores.some(Number.isNaN)) && (
				<small className={css.empty}>Missing scores count as zero.</small>
			)}
			<div className={css.weights}>
				<div className={css.top}>
					<strong>Weights</strong>
					<Button hierarchy="tertiary" disabled={!Object.keys(edits).length} onClick={() => set({})}>
						Reset
					</Button>
				</div>
				{criteria.map((c, j) => {
					const change = (v: string) => set({ ...edits, [j]: v });
					return (
						<div className={css.weight} key={j}>
							<span>
								{c.name}
								{c.note && <small>{c.note}</small>}
							</span>
							{/* ui-audit: control — Elanor lacks a continuous slider with arrow-key increments. */}
							<input
								type="range"
								aria-label={`Adjust ${c.name}`}
								min={0}
								max={Math.max(maxWeight, c.w)}
								step={maxWeight > 10 ? 1 : 0.01}
								value={Math.max(0, c.w)}
								onChange={(e) => change(fmt(e.currentTarget.valueAsNumber))}
							/>
							<span>
								<Input aria-label={`Weight: ${c.name}`} value={c.raw} maxLength={12} onValueChange={change} />
							</span>
							<small>{valid ? fmt((100 * c.w) / sum) + "%" : "—"}</small>
						</div>
					);
				})}
			</div>
		</section>
	);
}
function Estimate({ p }: Props) {
	const [changes, set] = useState<Record<string, string>>({});
	const unit = str(p.unit) || "d";
	const fields = ["low", "likely", "high"];
	const tasks = list(p.tasks).map((x, i) => {
		const r = record(x);
		const raw = fields.map((f) => changes[`${i}${f}`] ?? str(r[f]));
		const low = num(raw[0], -1),
			high = num(raw[2], -1),
			likely = raw[1]?.trim() ? num(raw[1], -1) : (low + high) / 2;
		return {
			name: label(x, i),
			raw,
			low,
			likely,
			high,
			mean: (low + 4 * likely + high) / 6,
			valid: 0 <= low && low <= likely && likely <= high,
		};
	});
	const ok = tasks.filter((t) => t.valid),
		mean = ok.reduce((n, t) => n + t.mean, 0),
		sd = Math.hypot(...ok.map((t) => (t.high - t.low) / 6));
	const high = ok.reduce((n, t) => n + t.high, 0),
		low = ok.reduce((n, t) => n + t.low, 0);
	const q = (z: number) => fmt(Math.max(low, Math.min(high, mean + sd * z)));
	const max = Math.max(1, ...ok.map((t) => t.high));
	return (
		<section className={css.report} aria-label="Estimate">
			<div className={css.top}>
				<strong>
					{ok.length
						? `${ok.length}/${tasks.length} tasks counted · ${fmt(low)}–${fmt(high)} ${unit}`
						: "No valid estimates"}
				</strong>
				<Button hierarchy="tertiary" disabled={!Object.keys(changes).length} onClick={() => set({})}>
					Reset
				</Button>
			</div>
			{ok.length > 0 && (
				<div className={css.metrics} aria-live="polite">
					{[0, 0.84162, 1.28155].map((z, j) => (
						<div key={z} className={css.identity}>
							<small>{["P50", "P80", "P90"][j]}</small>
							<strong>
								{q(z)} {unit}
							</strong>
						</div>
					))}
				</div>
			)}
			{tasks.map((t, i) => (
				<details key={i} className={css.choice}>
					<summary>
						<span className={css.forecast}>
							<strong>{t.name}</strong>
							{t.valid ? (
								<>
									<svg role="img" aria-label={`Likely ${fmt(t.likely)} on scale 0 to ${max}`}>
										<rect y="5" width="100%" height="4" rx="2" fill="var(--wash)" />
										<rect
											y="5"
											x={`${(100 * t.low) / max}%`}
											width={`${(100 * (t.high - t.low)) / max}%`}
											height="4"
											rx="2"
											fill="currentColor"
										/>
										<circle cx={`${(100 * t.likely) / max}%`} cy="7" r="4" fill="currentColor" />
									</svg>
									<span>
										{t.low}–{t.high} {unit} <small>· mean {fmt(t.mean)}</small>
									</span>
								</>
							) : (
								<span data-state="failed">Excluded: require 0 ≤ low ≤ likely ≤ high</span>
							)}
						</span>
					</summary>
					<div className={css.reason}>
						<div className={css.triple}>
							{fields.map((f, j) => (
								<label key={f}>
									{f}
									<Input
										aria-label={`${t.name}: ${f}`}
										value={t.raw[j] ?? ""}
										placeholder={j === 1 ? "Midpoint" : ""}
										maxLength={12}
										onValueChange={(v) => set({ ...changes, [`${i}${f}`]: v })}
									/>
								</label>
							))}
						</div>
					</div>
				</details>
			))}
			<small className={css.weights}>PERT · Independent tasks, normal approximation</small>
		</section>
	);
}
function Environments({ p }: Props) {
	const [edit, set] = useState<string>(),
		[search, filter] = useState("");
	const source = edit ?? (p.snapshot ? JSON.stringify(p.snapshot).slice(0, 16000) : "");
	let rows: unknown[] = [];
	try {
		const data: unknown = JSON.parse(source || "[]");
		if (!Array.isArray(data) || data.length > 100 || data.some((x) => !str(record(x).name ?? record(x).branch)))
			throw Error();
		rows = data;
	} catch {
		/* keep the editor mounted */
	}
	const matches = rows
		.map((x, i) => {
			const r = record(x);
			return { r, i, name: join(r.name, r.branch) };
		})
		.filter(({ name }) => name.toLowerCase().includes(search.trim().toLowerCase()));
	const [editing, expand] = useState(!rows.length);
	return (
		<section className={css.report} aria-label="Environment snapshot">
			<div className={css.top}>
				<div className={css.identity}>
					<strong>Environment snapshot</strong>
					<small>Local only · No live checkout access or saving</small>
				</div>
				{rows.length > 0 && (
					<div className={css.search}>
						<Input
							aria-label="Filter environments"
							value={search}
							placeholder="Filter by branch or name"
							onValueChange={filter}
						/>
					</div>
				)}
			</div>
			{rows.length > 0 && !matches.length && <small className={css.empty}>No matching environments.</small>}
			{matches.map(({ r, i, name }) => (
				<div className={css.weights} key={i}>
					<div className={css.top}>
						<strong>{name}</strong>
						<span>{str(r.status)}</span>
					</div>
					<small>
						{["changes", "ahead", "behind", "pr"]
							.filter((k) => str(r[k]))
							.map((k) =>
								k === "pr" ? `PR ${str(r[k])}` : `${str(r[k])} ${k === "changes" && str(r[k]) === "1" ? "change" : k}`,
							)
							.join(" · ")}
					</small>
					{Array.isArray(r.threads) && r.threads.length > 0 && (
						<details>
							<summary>
								{r.threads.length} {r.threads.length === 1 ? "thread" : "threads"}
							</summary>
							{r.threads.slice(0, 100).map((t, j) => (
								<div key={j}>{label(t, j)}</div>
							))}
						</details>
					)}
				</div>
			))}
			<details className={css.choice} open={editing} onToggle={(e) => expand(e.currentTarget.open)}>
				<summary>Edit snapshot JSON</summary>
				<div className={css.reason}>
					<small>Paste an array with name or branch, status, changes, ahead, behind, pr and thread names.</small>
					<TextArea
						aria-label="Local environment snapshot"
						placeholder={'[ {"branch":"design", "changes":2, "threads":["Review"]} ]'}
						rows={4}
						value={source}
						maxLength={16000}
						onValueChange={(v) => set(v.slice(0, 16000))}
					/>
					{!rows.length && source.trim() && (
						<span data-state="failed">Provide 1–100 environments, each with a name or branch.</span>
					)}
				</div>
			</details>
		</section>
	);
}
function Evidence({ r }: { r: Row }) {
	const evidence = r.evidence;
	return (
		<>
			<small>{join(r.by, r.at, r.method, r.run)}</small>
			<div>{join(r.detail, r.note)}</div>
			{str(r.needs) && <strong>Needs: {str(r.needs)}</strong>}
			{(Array.isArray(evidence) ? list(evidence, 24) : [evidence]).map((e, i) => {
				const a = record(e);
				const value = join(a.label, a.path, a.line, a.image, a.url, a.text, e);
				return value ? (
					<div key={i} className={css.text}>
						Evidence: {value}
					</div>
				) : null;
			})}
		</>
	);
}
function outcome(x: unknown) {
	const v = str(record(x).status ?? x)
		.trim()
		.toLowerCase()
		.replace(/[_-]/g, " ");
	if (/^(passed|pass|verified|ok|true|accepted|confirmed|met|proven|success|yes|✓)$/.test(v)) return "passed";
	if (/^(failed|failure|fail|false|error|rejected|no|broken|not met)$/.test(v)) return "failed";
	if (/^(done|claimed|complete|completed|implemented|reported|unverified|owner reported|fixed|ready)$/.test(v))
		return "claimed";
	if (/^(blocked|waiting|needs .+|on hold)$/.test(v)) return "blocked";
	if (/^(n\/a|na|not applicable)$/.test(v)) return "N/A";
	return /^(skip|skipped|no match)$/.test(v) ? "skipped" : "untested";
}
function Acceptance({ p }: Props) {
	const [only, set] = useState(false);
	const root = record(p.criteria);
	const source = list(root.criteria ?? root.rows ?? p.criteria);
	const cols = list(p.columns ?? root.columns, 16).map(label);
	if (!cols.length) {
		for (const x of source)
			for (const k of Object.keys(record(record(x).cells)))
				if (!cols.includes(k)) {
					if (cols.length === 16) return <>Use up to 16 unique column names.</>;
					cols.push(k);
				}
	}
	if (cols.length > 16 || new Set(cols).size !== cols.length) return <>Use up to 16 unique column names.</>;
	const order = ["failed", "blocked", "untested", "skipped", "claimed", "passed", "N/A"];
	const rows = source.map((x, i) => {
		const r = record(x);
		const cells = cols.map((column, j) => {
			const data = r.cells ?? r;
			const value = Array.isArray(data) ? data[j] : record(data)[column];
			return { column, value, status: outcome(value) };
		});
		const status = cells.length ? order[Math.min(...cells.map((c) => order.indexOf(c.status)))]! : outcome(r);
		const required = r.optional !== true && r.required !== false && r.required !== "optional" && status !== "N/A";
		return { r, i, name: label(x, i), status, required, cells };
	});
	const required = rows.filter((x) => x.required),
		open = required.filter((x) => x.status !== "passed");
	const needs = [
		...new Set(
			rows.flatMap((x) => [str(x.r.needs), ...x.cells.map((c) => str(record(c.value).needs))]).filter(Boolean),
		),
	];
	return (
		<section className={css.report} aria-label="Acceptance">
			<div className={css.top}>
				<div className={css.identity}>
					<strong>{str(root.title ?? root.subject) || "Acceptance"}</strong>
					<span data-state={open.length ? "blocked" : required.length ? "passed" : ""}>
						{required.length
							? `${required.length - open.length} of ${required.length} required passed`
							: "No applicable required checks"}
					</span>
				</div>
				<div className={css.filter}>
					<Toggle name="Required gaps only" on={only} set={set} />
					Required gaps only
				</div>
			</div>
			<div className={css.reason}>
				{required.length > 0 && (
					<svg className={css.track} aria-hidden="true">
						{required.map(({ status }, i) => (
							<rect
								key={i}
								data-state={status}
								x={`${(100 * i) / required.length}%`}
								width={`${100 / required.length}%`}
								height="100%"
							/>
						))}
					</svg>
				)}
				{root.complete === true && !!open.length && (
					<strong data-state="failed">
						Reported complete, but {open.length} required {open.length === 1 ? "check remains" : "checks remain"} open.
					</strong>
				)}
				{needs.length > 0 && (
					<details>
						<summary>Needs attention ({needs.length})</summary>
						{needs.map((s, i) => (
							<div key={i}>{s}</div>
						))}
					</details>
				)}
				{lines(root.limitations) && <div>Limitations: {lines(root.limitations)}</div>}
			</div>
			{only && !open.length && <small className={css.empty}>No required gaps.</small>}
			{(only ? open : rows).map(({ r, i, name, status, required, cells }) => {
				const heading = (
					<span className={css.verdict}>
						<strong>
							{name}
							{!required && status !== "N/A" && <small> · optional</small>}
						</strong>
						<span className={css.health} data-state={status}>
							{status}
						</span>
					</span>
				);
				const hasDetails =
					!!join(r.status, r.by, r.at, r.method, r.run, r.detail, r.note, r.needs) || r.evidence != null;
				return (
					<div key={i} className={css.weights}>
						{hasDetails ? (
							<details>
								<summary>{heading}</summary>
								<div className={css.notes}>
									{str(r.status) && <div>Reported: {str(r.status)}</div>}
									<Evidence r={r} />
								</div>
							</details>
						) : (
							heading
						)}
						{cells.length > 0 && (
							<div className={css.cells}>
								{cells.map(({ column, value, status }) => (
									<details key={column}>
										<summary aria-label={`${name} · ${column}: ${status}`}>
											{column} · <span data-state={status}>{status}</span>
										</summary>
										<div className={css.notes}>
											<div>Reported: {str(record(value).status ?? value) || "No result"}</div>
											<Evidence r={record(value)} />
										</div>
									</details>
								))}
							</div>
						)}
					</div>
				);
			})}
		</section>
	);
}
function same(k: string, a: string, b: string) {
	if (k === "branch") return a.replace(/^(refs\/heads\/|origin\/)/, "") === b.replace(/^(refs\/heads\/|origin\/)/, "");
	if (k === "sha" || k === "digest") {
		const [x, y] = [a, b].map((v) => v.toLowerCase().replace(/^sha\d+:/, "")).sort((u, v) => u.length - v.length);
		return x === y || !!(x && y && /^[a-f0-9]{7,}$/.test(x) && /^[a-f0-9]+$/.test(y) && y.startsWith(x));
	}
	return a === b;
}
function Provenance({ p }: Props) {
	const [only, set] = useState(false);
	const expected = factsOf(p.expected);
	const seen = new Map<string, string>();
	let last = "",
		issues = 0;
	const stages = list(p.stages).map((x, i) => {
		const r = record(x),
			name = label(x, i),
			state = str(r.status).trim().toLowerCase();
		const done =
			/^(true|pass|passed|done|success|successful|succeeded|completed|complete|ok|verified|installed|built|deployed|launched|live)$/.test(
				state,
			);
		if (done) last = name;
		const facts = factsOf(r.facts).map(([k, v]) => {
			const prev = seen.get(k),
				value = str(v),
				want = str(record(p.expected)[k]);
			const note = join(
				want && !same(k, want, value) ? `Expected ${want}` : "",
				prev && !same(k, prev, value) ? `Previously ${prev}` : "",
			);
			if (value && (!prev || !same(k, value, prev) || value.length > prev.length)) seen.set(k, value);
			return { k, value, note };
		});
		const wrong = facts.some((f) => f.note);
		if (!done || wrong) issues++;
		return { i, name, r, done, state, wrong, facts };
	});
	const missing = expected.filter(([k]) => !seen.has(k));
	return (
		<section className={css.report} aria-label="Provenance">
			<div className={css.top}>
				<div className={css.identity}>
					<strong>
						{!stages.length ? "No stages" : issues === 1 ? "1 stage needs review" : `${issues} stages need review`}
					</strong>
					<small>Last reported success: {last || "none"}</small>
				</div>
				<div className={css.filter}>
					<Toggle name="Only stages needing review" on={only} set={set} />
					Review only
				</div>
			</div>
			{expected.length > 0 && (
				<div className={css.reason}>
					<div className={css.breakdown}>
						{expected.map(([k, v]) => (
							<span key={k}>
								Expected {k}: <code>{str(v)}</code> {!seen.has(k) && <strong data-state="blocked">Not reported</strong>}
							</span>
						))}
					</div>
				</div>
			)}
			{!issues && !missing.length && stages.length > 0 && (
				<small className={css.reason}>Reported outcomes agree. No external verification.</small>
			)}
			{only && !issues && <small className={css.empty}>No stages match this filter.</small>}
			{stages
				.filter((s) => !only || s.wrong || !s.done)
				.map(({ i, name, r, done, state, wrong, facts }) => (
					<details key={i} className={css.choice} open={wrong || !done}>
						<summary>
							<span className={css.verdict}>
								<strong>
									{i + 1}. {name} <small>{join(r.time, r.duration)}</small>
								</strong>
								<span
									className={css.health}
									data-state={wrong || outcome(state) === "failed" ? "failed" : done ? "done" : "blocked"}
								>
									{state || "No receipt"}
									{wrong ? " · mismatch" : ""}
								</span>
							</span>
						</summary>
						<div className={css.reason}>
							{facts.map((f) => (
								<div className={css.fact} key={f.k}>
									<small>{f.k}</small>
									<code>{f.value || "—"}</code>
									{f.note && <strong data-state="failed">{f.note}</strong>}
								</div>
							))}
							<Evidence r={r} />
							{!facts.length && !join(r.by, r.at, r.method, r.run, r.detail, r.note, r.needs) && r.evidence == null && (
								<small>No further evidence supplied.</small>
							)}
						</div>
					</details>
				))}
		</section>
	);
}
// Bound retained local resources across mounted cards. Nothing is persisted or sent to the DSL.
const imageSlots = new Set<symbol>();
const audioSlots = new Set<symbol>();
function useLocal<T>(slots: Set<symbol>, max: number, read: (f: File) => Promise<T>, hint: string) {
	const [data, save] = useState<{ name: string; value: T } | null>(null);
	const [busy, wait] = useState(false),
		[message, tell] = useState("");
	const id = useRef(Symbol());
	useEffect(
		() => () => {
			slots.delete(id.current);
		},
		[slots],
	);
	function clear() {
		slots.delete(id.current);
		save(null);
		tell("");
	}
	async function choose(file: File) {
		if (busy) return;
		clear();
		if (slots.size >= max) {
			tell(`Remove another local file first (${max} maximum).`);
			return;
		}
		const key = Symbol();
		id.current = key;
		slots.add(key);
		wait(true);
		try {
			const value = await read(file);
			if (slots.has(key)) save({ name: file.name, value });
		} catch {
			slots.delete(key);
			tell(hint);
		} finally {
			wait(false);
		}
	}
	return { data, busy, message, clear, choose };
}
function LocalFile({ label, accept, slot }: { label: string; accept: string; slot: ReturnType<typeof useLocal> }) {
	return (
		<div className={css.local}>
			<label>
				{label}
				{/* ui-audit: control — file access requires a user gesture on the browser file picker. */}
				<input
					type="file"
					accept={accept}
					disabled={slot.busy}
					onChange={(e) => {
						const file = e.currentTarget.files?.[0];
						e.currentTarget.value = "";
						if (file) void slot.choose(file);
					}}
				/>
			</label>
			{slot.busy && <small role="status">Reading locally…</small>}
			{slot.message && <small role="alert">{slot.message}</small>}
			{slot.data && (
				<div className={css.row}>
					<bdi>{slot.data.name}</bdi>
					<Button aria-label={`Remove ${label}`} onClick={slot.clear}>
						Remove
					</Button>
				</div>
			)}
		</div>
	);
}
type Frame = { width: number; height: number; data: Uint8ClampedArray };
function raster(x: unknown): Frame | null {
	const src = str(record(x).src);
	if (src.startsWith("art:")) return landscape(src.slice(4));
	const rows = list(record(x).pixels, 48),
		width = list(rows[0], 48).length;
	if (!width) return null;
	const data = new Uint8ClampedArray(width * rows.length * 4);
	let pos = 0;
	for (const row of rows) {
		const cells = list(row, 48);
		if (cells.length !== width) return null;
		for (const cell of cells) {
			const color = str(cell);
			if (!/^#[a-f0-9]{6}$/i.test(color)) return null;
			const rgb = parseInt(color.slice(1), 16);
			data[pos++] = rgb >> 16;
			data[pos++] = (rgb >> 8) & 255;
			data[pos++] = rgb & 255;
			data[pos++] = 255;
		}
	}
	return { width, height: rows.length, data };
}
function useCapture(x: unknown, local: Frame | undefined) {
	return useMemo(() => local ?? tileSample(str(record(x).src ?? x)) ?? raster(x), [local, x]);
}
const fit = { z: 1, x: 0.5, y: 0.5 };
type View = typeof fit;
function bound(z: number, x: number, y: number) {
	z = Math.max(1, Math.min(16, z));
	const limit = 0.5 / z;
	return { z, x: Math.min(1 - limit, Math.max(limit, x)), y: Math.min(1 - limit, Math.max(limit, y)) };
}
function Canvas({ frame, title, view, move }: { frame: Frame; title: string; view: View; move: (v: View) => void }) {
	const ref = useRef<HTMLCanvasElement>(null);
	const drag = useRef(new Map<number, { x: number; y: number }>());
	useEffect(() => {
		const ctx = ref.current?.getContext("2d");
		if (!ctx) return;
		const data = ctx.createImageData(frame.width, frame.height);
		data.data.set(frame.data);
		ctx.putImageData(data, 0, 0);
	}, [frame]);
	useEffect(() => {
		const el = ref.current;
		if (!el) return;
		const wheel = (e: WheelEvent) => {
			if (!e.ctrlKey && !e.metaKey) return;
			e.preventDefault();
			move(bound(view.z * Math.exp(-e.deltaY * 0.005), view.x, view.y));
		};
		el.addEventListener("wheel", wheel, { passive: false });
		return () => el.removeEventListener("wheel", wheel);
	}, [view, move]);
	return (
		<div
			className={css.viewport}
			data-zoom={view.z > 1}
			onDoubleClick={(e) => {
				const r = e.currentTarget.getBoundingClientRect();
				move(view.z > 1 ? fit : bound(2, (e.clientX - r.left) / r.width, (e.clientY - r.top) / r.height));
			}}
			onPointerDown={(e) => {
				e.currentTarget.setPointerCapture(e.pointerId);
				drag.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
			}}
			onLostPointerCapture={(e) => drag.current.delete(e.pointerId)}
			onPointerMove={(e) => {
				const prev = drag.current.get(e.pointerId);
				if (!prev) return;
				const r = e.currentTarget.getBoundingClientRect();
				const other = [...drag.current].find(([id]) => id !== e.pointerId)?.[1];
				drag.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
				if (other) {
					move(
						bound(
							(view.z * Math.hypot(e.clientX - other.x, e.clientY - other.y)) /
								Math.max(1, Math.hypot(prev.x - other.x, prev.y - other.y)),
							view.x,
							view.y,
						),
					);
				} else if (view.z > 1)
					move(
						bound(
							view.z,
							view.x - (e.clientX - prev.x) / r.width / view.z,
							view.y - (e.clientY - prev.y) / r.height / view.z,
						),
					);
			}}
		>
			<canvas
				ref={ref}
				aria-label={title}
				role="img"
				width={frame.width}
				height={frame.height}
				// ui-audit: inline — both pixel views share a continuous pan and zoom transform
				style={{
					transform: `translate(${(0.5 - view.x) * view.z * 100}%,${(0.5 - view.y) * view.z * 100}%) scale(${view.z})`,
				}}
			/>
		</div>
	);
}
function composite(
	left: Frame,
	right: Frame,
	values: Uint8Array,
	mode: number,
	mix: number,
	tolerance: number,
	flip: boolean,
) {
	if (mode === 4) return flip ? right : left;
	const { width, height } = left,
		data = new Uint8ClampedArray(left.data.length);
	if (mode === 1) {
		const end = 4 * Math.round((width * mix) / 100);
		data.set(right.data);
		for (let i = 0; i < data.length; i += 4 * width) data.set(left.data.subarray(i, i + end), i);
	} else if (mode === 2) {
		const ratio = mix / 100;
		for (let i = 0; i < data.length; i++) data[i] = left.data[i]! * (1 - ratio) + right.data[i]! * ratio;
	} else {
		for (let i = 0; i < values.length; i++) {
			const c = values[i]! > tolerance ? 255 : 0;
			data[4 * i] = data[4 * i + 1] = data[4 * i + 2] = c;
			data[4 * i + 3] = 255;
		}
	}
	return { width, height, data };
}
function Compare({ p }: Props) {
	const [index, pick] = useState(0),
		[mode, choose] = useState(0),
		[mix, set] = useState(50),
		[tolerance, tune] = useState(8),
		[flip, toggle] = useState(false);
	const images = list(p.images, 16);
	const j = Math.min(index + 1, images.length - 1),
		a = images[0],
		b = images[j];
	const hint = "Use a still PNG or JPEG within the limits.";
	const reference = useLocal(imageSlots, 6, pixels, hint),
		candidate = useLocal(imageSlots, 6, pixels, hint);
	const left = useCapture(a, reference.data?.value),
		right = useCapture(b, candidate.data?.value);
	const [view, move] = useState(fit);
	const [region, select] = useState(-1);
	const diff = useMemo(() => {
		if (!left || !right || left.width !== right.width || left.height !== right.height) return null;
		const d = pixelDiff(left.data, right.data, left.width, left.height, tolerance);
		return { ...d, ...changedRegions(d.mask, left.width, left.height) };
	}, [left, right, tolerance]);
	const result = useMemo(
		() => (mode && left && right && diff ? composite(left, right, diff.mask, mode, mix, 0, flip) : null),
		[mode, left, right, diff, mix, flip],
	);
	useEffect(() => {
		move(fit);
		select(-1);
	}, [diff]);
	if (images.length < 2) return <>Supply a reference and at least one candidate.</>;
	const names = images.map(label);
	const modes = ["Side by side", "Wipe", "Overlay", "Difference", "Blink"];
	const count = diff ? diff.regions.length + diff.more : 0;
	const ready = left && right;
	return (
		<section className={css.compare} aria-label="Image comparison">
			{diff ? (
				<div className={css.stats}>
					<strong>
						{count} changed {count === 1 ? "region" : "regions"} · {formatPixelShare(diff.changed, diff.total)} of
						pixels differ
					</strong>
					<small>
						{diff.changed.toLocaleString("en-US")} of {diff.total.toLocaleString("en-US")} pixels differ by more than ±
						{tolerance} of 255 in a channel
					</small>
				</div>
			) : (
				<strong>
					{ready ? "Different dimensions · side by side only" : "Choose two images to compare"}
				</strong>
			)}
			{images.length > 2 && (
				<div className={css.modes}>
					Compare {names[0]} with{" "}
					{names.slice(1).map((name, k) => (
						<Button
							hierarchy="tertiary"
							key={k}
							aria-pressed={k === j - 1}
							onClick={() => {
								candidate.clear();
								pick(k);
							}}
						>
							{name}
						</Button>
					))}
				</div>
			)}
			<div className={css.metaPair}>
				{[0, j].map((i) => {
					const item = record(images[i]),
						frame = i ? right : left,
						local = i ? candidate.data : reference.data;
					return (
						<div className={css.meta} key={i}>
							<div className={css.row}>
								<small>{i ? "Compared" : "Reference"}</small>
								<strong>{local?.name ?? names[i]}</strong>
								{frame && (
									<small>
										{frame.width}×{frame.height}
									</small>
								)}
							</div>
							{!local && (
								<>
									<div className={css.tags}>
										{factsOf(item.meta).map(([k, v]) => (
											<small key={k}>
												{k} {str(v)}
											</small>
										))}
									</div>
									{str(item.note)}
								</>
							)}
						</div>
					);
				})}
			</div>
			{ready && (
				<>
					<div className={css.tools}>
						{diff && (
							<div className={css.modes} role="group" aria-label="Comparison mode">
								{modes.map((m, k) => (
									<Button hierarchy="tertiary" aria-pressed={mode === k} key={m} onClick={() => choose(k)}>
										{m}
									</Button>
								))}
							</div>
						)}
						<div className={css.row}>
							<Button
								hierarchy="tertiary"
								aria-label="Zoom out"
								disabled={view.z <= 1}
								onClick={() => move(bound(view.z / 1.5, view.x, view.y))}
							>
								−
							</Button>
							<small>{fmt(view.z)}×</small>
							<Button
								hierarchy="tertiary"
								aria-label="Zoom in"
								disabled={view.z >= 16}
								onClick={() => move(bound(view.z * 1.5, view.x, view.y))}
							>
								+
							</Button>
							<Button
								hierarchy="tertiary"
								onClick={() => {
									move(fit);
									select(-1);
								}}
							>
								Fit
							</Button>
						</div>
					</div>
					{result ? (
						<Canvas frame={result} title={modes[mode]} view={view} move={move} />
					) : (
						<div className={css.frames}>
							<div>
								Reference · {reference.data?.name ?? names[0]}
								<Canvas frame={left} title="Reference" view={view} move={move} />
							</div>
							<div>
								{candidate.data?.name ?? names[j]}
								<Canvas frame={right} title="Candidate" view={view} move={move} />
							</div>
						</div>
					)}
					{result && mode === 4 ? (
						<Button onClick={() => toggle(!flip)}>{flip ? "Show reference" : "Show candidate"}</Button>
					) : (
						result && (
							<label>
								{mode === 3 ? "Channel tolerance" : mode === 2 ? "Candidate opacity" : "Reference width"} ·{" "}
								{mode === 3 ? tolerance : `${mix}%`}
								{/* ui-audit: control — Elanor lacks a continuous slider with arrow-key increments. */}
								<input
									type="range"
									min={0}
									max={mode === 3 ? 255 : 100}
									value={mode === 3 ? tolerance : mix}
									onChange={(e) => (mode === 3 ? tune : set)(e.currentTarget.valueAsNumber)}
								/>
							</label>
						)
					)}
					{result && mode === 3 && <small>White = changed · black = unchanged</small>}
					<div className={css.tools}>
						<small>Drag to pan · double-click or pinch to zoom</small>
						{diff && diff.regions.length > 0 && (
							<Button
								hierarchy="tertiary"
								onClick={() => {
									const i = (region + 1) % diff.regions.length,
										r = diff.regions[i];
									select(i);
									move(
										bound(
											Math.min(left.width / Math.max(96, 2 * r.width), left.height / Math.max(64, 2 * r.height)),
											(r.x + r.width / 2) / left.width,
											(r.y + r.height / 2) / left.height,
										),
									);
								}}
							>
								{region < 0 ? "Inspect changes" : `Region ${region + 1}/${diff.regions.length} · Next`}
							</Button>
						)}
					</div>
				</>
			)}
			<details open={left === null || right === null}>
				<summary>Choose local images</summary>
				<small>
					Choose local PNG or JPEG files · ≤4 MiB, 4096 per side, 8 MP. Previews scale to fit 1024 × 1024. No uploads.
					Labels and metadata are supplied, not verified.
				</small>
				<div className={css.matrix}>
					{[0, j].map((i) => {
						const r = record(images[i]);
						const frame = i ? right : left;
						return (
							<div key={i}>
								<strong>
									{i ? "Candidate" : "Reference"} · {names[i]}
								</strong>
								<div>{join(r.src, r.note)}</div>
								<LocalFile
									label={i ? "Candidate image" : "Reference image"}
									accept="image/png,image/jpeg"
									slot={i ? candidate : reference}
								/>
								{frame && (
									<small>
										{frame.width} × {frame.height}
									</small>
								)}
							</div>
						);
					})}
				</div>
			</details>
		</section>
	);
}
// Validate a local container before exposing an object URL to a media element.
async function audioFile(file: File) {
	if (file.size > 32 * 1024 * 1024 || file.size < 12) throw Error();
	const header = new Uint8Array(await file.slice(0, 12).arrayBuffer());
	const signature = String.fromCharCode(...header);
	const mime =
		signature.startsWith("RIFF") && signature.endsWith("WAVE")
			? "audio/wav"
			: signature.startsWith("OggS")
				? "audio/ogg"
				: signature.startsWith("fLaC")
					? "audio/flac"
					: signature.startsWith("ID3") || (header[0] === 255 && (header[1]! & 0xe6) === 0xe2)
						? "audio/mpeg"
						: "";
	if (!mime) throw Error();
	return file.slice(0, file.size, mime);
}
function AudioPlayer({
	blob,
	player,
	ready,
}: {
	blob: Blob;
	player: { current: HTMLAudioElement | null };
	ready: (v: number) => void;
}) {
	const [error, set] = useState(false);
	useEffect(() => {
		const el = player.current;
		if (!el) return;
		const url = URL.createObjectURL(blob);
		set(false);
		ready(0);
		el.src = url;
		return () => {
			el.pause();
			el.removeAttribute("src");
			el.load();
			URL.revokeObjectURL(url);
			ready(0);
		};
	}, [blob, player, ready]);
	return (
		<>
			<audio
				ref={player}
				controls
				preload="metadata"
				aria-label="Local transcript audio"
				onLoadedMetadata={(e) => ready(Number.isFinite(e.currentTarget.duration) ? e.currentTarget.duration : 0)}
				onError={() => {
					ready(0);
					set(true);
				}}
			/>
			{error && <small role="alert">Unable to play this audio. Try a different file or format.</small>}
		</>
	);
}
function seconds(raw: unknown) {
	const value = str(raw).trim().replace(",", ".");
	if (/^(?:\d{1,3}:)?[0-5]?\d:[0-5]\d(?:\.\d+)?$/.test(value))
		return value.split(":").reduce((n, v) => 60 * n + Number(v), 0);
	return num(value, -1);
}
type Word = { text: string; key: string; speaker: string; time: string; start: number };
function words(track: unknown) {
	const t = record(track);
	const result: Word[] = [];
	function append(text: string, speaker: string, time: string, start = -1) {
		for (const raw of text.split(/\s+/, 402)) {
			const key = raw.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
			if (!key) continue;
			result.push({ text: raw, key, speaker, time, start });
			if (result.length > 400) throw Error("Use at most 400 words per track");
		}
	}
	const source = t.words ?? t.segments ?? t.transcription;
	if (Array.isArray(source))
		for (const w of list(source, 400)) {
			const r = record(w),
				offset = record(r.offsets),
				raw = str(r.text ?? r.word ?? w);
			const start = r.start ?? (offset.from != null ? num(offset.from, -1) / 1000 : null);
			const end = r.end ?? (offset.to != null ? num(offset.to) / 1000 : null);
			append(
				raw,
				str(r.speaker),
				start == null ? "" : `${str(start)}${end != null ? "–" + str(end) : ""} s`,
				seconds(start),
			);
		}
	else {
		const text = str(t.text ?? track);
		if (text.includes("-->")) {
			let time = "";
			for (const line of text.split(/\r?\n/)) {
				if (line.includes("-->")) time = line;
				else if (!line.trim()) time = "";
				else if (time) append(line, "", time, seconds(time.split("-->")[0]));
			}
		} else append(text, "", "");
	}
	return result;
}
function align(a: Word[], b: Word[]) {
	const width = b.length + 1;
	const cost = new Uint16Array((a.length + 1) * width);
	for (let i = 0; i <= a.length; i++)
		for (let j = 0; j <= b.length; j++) {
			const k = i * width + j;
			cost[k] = !i
				? j
				: !j
					? i
					: Math.min(
							cost[k - 1]! + 1,
							cost[k - width]! + 1,
							cost[k - width - 1]! + Number(a[i - 1]!.key !== b[j - 1]!.key),
						);
		}
	const rows: { a?: Word | undefined; b?: Word | undefined; kind: string }[] = [];
	let i = a.length,
		j = b.length;
	while (i || j) {
		const k = i * width + j,
			x = a[i - 1],
			y = b[j - 1];
		const same = x?.key === y?.key;
		if (x && y && cost[k] === cost[k - width - 1]! + Number(!same)) {
			rows.push({
				a: x,
				b: y,
				kind: !same ? "Substitution" : x.speaker && y.speaker && x.speaker !== y.speaker ? "Speaker" : "",
			});
			i--;
			j--;
		} else if (i && cost[k] === cost[k - width]! + 1) {
			rows.push({ a: x, kind: "Deletion" });
			i--;
		} else {
			rows.push({ b: y, kind: "Insertion" });
			j--;
		}
	}
	return { rows: rows.reverse(), errors: cost[cost.length - 1]! };
}
function TranscriptView({ p }: Props) {
	const slot = useLocal(audioSlots, 3, audioFile, "Select a WAV, MP3, FLAC or Ogg file up to 32 MiB.");
	const player = useRef<HTMLAudioElement>(null);
	const [duration, ready] = useState(0);
	const [index, pick] = useState(0),
		[only, set] = useState(false),
		[times, show] = useState(true);
	const tracks = list(record(p.tracks).tracks ?? p.tracks, 16),
		names = tracks.map((t, i) => str(record(t).name) || `Track ${i + 1}`);
	if (!tracks.length) return <>Provide at least one transcript.</>;
	const selected = Math.min(index + 1, tracks.length - 1),
		a = words(tracks[0]),
		b = words(tracks[selected]);
	if (!a.length) return <>Reference has no words.</>;
	const { rows, errors } = align(a, b),
		timed = [...a, ...b].some((w) => w.time);
	function cell(w?: Word) {
		return (
			<span>
				{slot.data && w && w.start >= 0 && w.start < duration ? (
					<Button
						aria-label={`Seek to ${w.text} at ${w.start} seconds`}
						onClick={() => {
							const el = player.current;
							if (el && w.start < el.duration) el.currentTime = w.start;
						}}
					>
						{w.text}
					</Button>
				) : (
					(w?.text ?? "—")
				)}{" "}
				<small>{join(w?.speaker, times ? w?.time : "")}</small>
			</span>
		);
	}
	return (
		<section className={css.report} aria-label="Transcript">
			<div className={css.top}>
				{tracks.length > 2 && (
					<Picker label="Candidate track" labels={names.slice(1)} index={selected - 1} choose={pick} />
				)}
				{tracks.length > 1 && (
					<div className={css.identity}>
						<strong>Word error rate {fmt((100 * errors) / a.length)}%</strong>
						<small>
							{errors} {errors === 1 ? "error" : "errors"} · {a.length} reference words
						</small>
					</div>
				)}
				<div className={css.row}>
					{tracks.length > 1 && (
						<div className={css.filter}>
							<Toggle name="Differences only" on={only} set={set} />
							Differences only
						</div>
					)}
					{timed && (
						<div className={css.filter}>
							<Toggle name="Show times" on={times} set={show} />
							Times
						</div>
					)}
				</div>
			</div>
			{tracks.length > 1 && (
				<div className={css.reason}>
					<div className={css.breakdown}>
						{["Substitution", "Deletion", "Insertion", "Speaker"].map((k) => (
							<span key={k}>
								{k} <b>{rows.filter((row) => row.kind === k).length}</b>
							</span>
						))}
					</div>
					<small>Speaker differences excluded from word error rate</small>
				</div>
			)}
			<details
				className={css.choice}
				onToggle={(e) => {
					if (!e.currentTarget.open) player.current?.pause();
				}}
			>
				<summary>Local audio{p.audio != null ? ` · ${str(p.audio)}` : ""}</summary>
				<div className={css.reason}>
					<small>WAV, MP3, FLAC or Ogg ≤32 MiB. No upload or autoplay.</small>
					<LocalFile
						label="Transcript audio"
						accept="audio/wav,audio/x-wav,audio/mpeg,audio/ogg,audio/flac,.wav,.mp3,.ogg,.flac"
						slot={slot}
					/>
					{slot.data && (
						<>
							<AudioPlayer blob={slot.data.value} player={player} ready={ready} />
							{timed && duration > 0 && (
								<small>Choose a timed word to seek. Segment words seek to the segment start.</small>
							)}
						</>
					)}
				</div>
			</details>
			<div
				className={css.aligned}
				data-single={tracks.length === 1}
				tabIndex={0}
				role="region"
				aria-label="Aligned words"
			>
				<div className={css.pair}>
					<strong>{names[0]}</strong>
					{tracks.length > 1 && <strong>{names[selected]}</strong>}
				</div>
				{rows.map((r, i) =>
					only && !r.kind ? null : (
						<div key={i} className={css.pair} data-change={r.kind}>
							{cell(r.a)}
							{tracks.length > 1 && cell(r.b)}
							{r.kind && <small>{r.kind}</small>}
						</div>
					),
				)}
				{only && !rows.some((r) => r.kind) && <small className={css.empty}>No differences</small>}
			</div>
		</section>
	);
}
export function Plans({ node, controls }: ExtraProps) {
	const views: Record<string, (props: Props) => ReactNode> = {
		Status: Health,
		Plan,
		Decision,
		Estimate,
		Environments,
		Acceptance,
		Compare,
		Transcript: TranscriptView,
		Provenance,
	};
	const View = Object.hasOwn(views, node.type) ? views[node.type] : undefined;
	return View ? (
		<div className={css.panel}>
			<View p={node.props} insert={controls.insert} />
		</div>
	) : null;
}
