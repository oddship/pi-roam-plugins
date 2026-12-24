// SPDX-License-Identifier: MIT
import { useState, useRef, useEffect, type KeyboardEvent } from "react";
import type { ExtraProps } from "./extra.ts";
import { ChevronLeftIcon, ChevronRightIcon } from "@earendil-works/pi-roam/v1/web";
import { Button, IconButton } from "./ui.tsx";
import s from "./Plots.module.css";

type Fields = Record<string, unknown>;
function obj(x: unknown): Fields {
	return x && typeof x === "object" && !Array.isArray(x) ? (x as Fields) : {};
}
function list(x: unknown, n = 1000): unknown[] {
	return Array.isArray(x) ? x.slice(0, n) : [];
}
function str(x: unknown) {
	return typeof x === "string" ? x.slice(0, 300).trim() : typeof x === "number" ? String(x) : "";
}
function num(x: unknown) {
	const n = typeof x === "string" && x.length < 40 && x.trim() ? Number(x) : x;
	return typeof n === "number" && Math.abs(n) <= 1e18 ? n : null;
}
const fmt = (x: number) =>
	x !== 0 && Math.abs(x) < 1e-5 ? x.toExponential(3) : x.toLocaleString("en-US", { maximumSignificantDigits: 7 });
const pct = (x: number) => (x > 0 && x < 0.001 ? "<0.1%" : `${Math.round(x * 1000) / 10}%`);
const palette = [
	"information",
	"positive",
	"on-secondary-fill-warning",
	"message-sender-4",
	"message-sender-5",
	"message-sender-6",
];
function color(t: unknown, i = 0) {
	const token =
		t === "good"
			? "positive"
			: t === "bad"
				? "negative"
				: t === "warn"
					? "on-secondary-fill-warning"
					: t === "neutral"
						? "secondary"
						: t === "info"
							? "information"
							: palette[i % palette.length];
	return `var(--semantic-color-text-${token})`;
}
function Notice({ n }: { n: number }) {
	return n > 0 ? <small>{n} invalid or excess entries omitted</small> : null;
}
function Spark({ p }: { p: Fields }) {
	const a = list(p.values)
		.map(num)
		.filter((x): x is number => x !== null);
	const [hover, set] = useState<number | null>(null);
	if (Array.isArray(p.values) && p.values.length > 1000) return <>Use at most 1,000 points.</>;
	if (!a.length) return <>No numeric points</>;
	const hi = Math.max(...a),
		lo = Math.min(...a),
		i = Math.min(hover ?? a.length - 1, a.length - 1);
	const x = (k: number) => 4 + (k * 112) / Math.max(1, a.length - 1),
		y = (n: number) => (lo === hi ? 16 : 4 + ((hi - n) * 24) / (hi - lo));
	const label = `Point ${i + 1} of ${a.length}: ${fmt(a[i]!)} · Range ${fmt(lo)}–${fmt(hi)}`;
	return (
		<span className={s.spark} title={label}>
			<svg
				viewBox="0 0 120 32"
				tabIndex={0}
				role="slider"
				aria-label="Trend, inspect point"
				aria-valuemin={1}
				aria-valuemax={a.length}
				aria-valuenow={i + 1}
				aria-valuetext={label}
				onKeyDown={(e) => {
					if (["ArrowLeft", "ArrowRight", "Home", "End"].includes(e.key)) {
						e.preventDefault();
						set(
							e.key === "Home"
								? 0
								: e.key === "End"
									? a.length - 1
									: Math.max(0, Math.min(a.length - 1, i + (e.key === "ArrowLeft" ? -1 : 1))),
						);
					}
				}}
				onFocus={() => set(i)}
				onBlur={() => set(null)}
				onPointerLeave={() => set(null)}
				onPointerMove={(e) => {
					const b = e.currentTarget.getBoundingClientRect();
					if (b.width)
						set(Math.max(0, Math.round(((((e.clientX - b.left) / b.width) * 120 - 4) / 112) * (a.length - 1))));
				}}
			>
				<polyline
					fill="none"
					stroke={color(p.tone)}
					strokeWidth="2"
					strokeLinejoin="round"
					points={a.map((n, k) => `${x(k)},${y(n)}`).join(" ")}
				/>
				<circle cx={x(i)} cy={y(a[i]!)} r="3" fill={color(p.tone)} />
			</svg>
			{hover !== null && <small>{fmt(a[i]!)}</small>}
		</span>
	);
}
function Gauge({ p }: { p: Fields }) {
	const v = num(p.value),
		a = num(p.min) ?? 0,
		b = num(p.max) ?? 100;
	if (v === null || a >= b) return <>Gauge needs a number and increasing range.</>;
	const clipped = Math.max(a, Math.min(b, v)),
		ratio = (clipped - a) / (b - a);
	return (
		<div
			className={s.gauge}
			role="meter"
			aria-label={str(p.label) || "Gauge"}
			aria-valuemin={a}
			aria-valuemax={b}
			aria-valuenow={clipped}
			aria-valuetext={fmt(v)}
		>
			<div className={s.dial}>
				<svg viewBox="0 0 180 94" aria-hidden fill="none" strokeWidth="12" strokeLinecap="round">
					<path d="M8 86 A82 82 0 0 1 172 86" stroke="currentColor" opacity=".15" />
					{ratio > 0 && (
						<path d="M8 86 A82 82 0 0 1 172 86" pathLength={1} strokeDasharray={`${ratio} 1`} stroke={color(p.tone)} />
					)}
				</svg>
				{fmt(v).length <= 5 && <strong>{fmt(v)}</strong>}
			</div>
			<div className={s.between}>
				<small>{fmt(a)}</small>
				{fmt(v).length > 5 && <strong>{fmt(v)}</strong>}
				<small>{fmt(b)}</small>
			</div>
			{str(p.label)}
			{v !== clipped && <div>Outside range</div>}
		</div>
	);
}
function Parts({ p }: { p: Fields }) {
	const [active, set] = useState<number | null>(null);
	const parts = list(p.parts, 120).flatMap((x, i) => {
		const r = obj(x),
			n = num(r.value);
		return n === null || n < 0 ? [] : [{ n, c: color(r.tone, i), label: str(r.label) || `Part ${i + 1}` }];
	});
	const total = parts.reduce((a, b) => a + b.n, 0),
		amount = (v: number) => `${fmt(v)} ${str(p.unit)}`;
	if (!parts.length) return <>No nonnegative parts</>;
	let offset = 0;
	return (
		<div className={s.plot}>
			<strong>Total · {amount(total)}</strong>
			<svg className={s.bar} aria-hidden onPointerLeave={() => set(null)}>
				{parts.map(({ n, c, label }, i) => {
					const start = offset;
					offset += n;
					return (
						<rect
							key={i}
							x={`${(100 * start) / (total || 1)}%`}
							width={`${(100 * n) / (total || 1)}%`}
							fill={c}
							height="100%"
							opacity={active === null || active === i ? 1 : 0.35}
							onPointerEnter={() => set(i)}
						>
							<title>
								{label}: {amount(n)}
							</title>
						</rect>
					);
				})}
			</svg>
			<div className={s.wrap}>
				{parts.map(({ n, c, label }, i) => (
					<Button
						hierarchy={active === i ? "secondary" : "tertiary"}
						key={i}
						aria-pressed={active === i}
						onClick={() => set(active === i ? null : i)}
					>
						<svg width="10" height="10" aria-hidden>
							<circle cx="5" cy="5" r="5" fill={c} />
						</svg>{" "}
						{label} · {amount(n)} {total > 0 && <small>({pct(n / total)})</small>}
					</Button>
				))}
			</div>
			<Notice n={Array.isArray(p.parts) ? p.parts.length - parts.length : 0} />
		</div>
	);
}
const DAY = 86400000;
const iso = (day: number) => new Date(day * DAY).toISOString().slice(0, 10);
function parse(value: unknown) {
	const d = str(value);
	if (!/^[1-9]\d{3}-\d\d-\d\d$/.test(d)) return null;
	const n = Date.parse(d) / DAY;
	return Number.isInteger(n) && iso(n) === d ? n : null;
}
const dow = (n: number) => new Date(n * DAY).getUTCDay();
const weekdays = ["Su", "Mo", "Tu", "We", "Th", "Fr", "Sa"];
const monthName = (n: number) =>
	new Date(n * DAY).toLocaleString("en-US", { month: "short", year: "numeric", timeZone: "UTC" });
function move(e: KeyboardEvent, n: number, heat: boolean, min: number, max: number, set: (n: number) => void) {
	const delta =
		e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : e.key === "ArrowDown" ? 7 : e.key === "ArrowUp" ? -7 : 0;
	if (!delta && e.key !== "Home" && e.key !== "End") return;
	e.preventDefault();
	set(
		e.key === "Home"
			? min
			: e.key === "End"
				? max
				: Math.max(min, Math.min(max, n + (heat ? (Math.abs(delta) === 7 ? delta / 7 : delta * 7) : delta))),
	);
}
function useDayFocus() {
	const ref = useRef<HTMLButtonElement>(null),
		pending = useRef(false);
	useEffect(() => {
		if (pending.current) {
			pending.current = false;
			ref.current?.focus();
		}
	});
	return { ref, pending };
}
function Calendar({ p }: { p: Fields }) {
	const [day, set] = useState<number | null>(null),
		{ ref, pending } = useDayFocus();
	const [today] = useState(() => {
		const d = new Date();
		return Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / DAY;
	});
	const events = list(p.events)
		.flatMap((x) => {
			const o = obj(x),
				n = parse(o.date);
			return n === null ? [] : [{ n, title: str(o.title) || "Event", tone: o.tone }];
		})
		.sort((a, b) => a.n - b.n);
	const start = parse(`${str(p.month)}-01`) ?? events[0]?.n ?? today;
	const month = (n: number, delta = 0) => {
		const d = new Date(n * DAY);
		return Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + delta, 1) / DAY;
	};
	const lo = month(Math.min(start, events[0]?.n ?? start)),
		hi = month(Math.max(start, events.at(-1)?.n ?? start), 1) - 1;
	const current = day !== null && day >= lo && day <= hi ? day : start,
		first = month(current),
		end = month(first, 1);
	const chosen = events.filter((x) => x.n === current);
	function jump(n: number) {
		set(events.find((x) => month(x.n) === n)?.n ?? n);
	}
	return (
		<div className={s.plot}>
			<div className={s.between}>
				<IconButton
					density="compact"
					hierarchy="tertiary"
					aria-label="Previous month"
					disabled={first === lo}
					onClick={() => jump(month(first, -1))}
				>
					<ChevronLeftIcon />
				</IconButton>
				<strong aria-live="polite">{monthName(first)}</strong>
				<IconButton
					density="compact"
					hierarchy="tertiary"
					aria-label="Next month"
					disabled={end > hi}
					onClick={() => jump(end)}
				>
					<ChevronRightIcon />
				</IconButton>
			</div>
			<div className={s.month} role="group" aria-label="Dates, use arrow keys to navigate">
				{weekdays.map((x) => (
					<small key={x}>{x}</small>
				))}
				{Array.from({ length: dow(first) }, (_, i) => (
					<span key={`pad${i}`} />
				))}
				{Array.from({ length: end - first }, (_, i) => {
					const n = first + i,
						items = events.filter((x) => x.n === n),
						selected = current === n;
					return (
						// ui-audit: control — Date cells require arrow navigation and event markers within a seven-column grid.
						<button
							type="button"
							key={n}
							ref={selected ? ref : null}
							tabIndex={selected ? 0 : -1}
							aria-pressed={selected}
							aria-current={today === n ? "date" : undefined}
							aria-label={`${iso(n)}, ${items.length} events`}
							title={items
								.map((x) => x.title)
								.slice(0, 6)
								.join(" · ")}
							onClick={() => set(n)}
							onKeyDown={(e) =>
								move(e, n, false, lo, hi, (d) => {
									if (d !== current) {
										pending.current = true;
										set(d);
									}
								})
							}
						>
							{i + 1}
							<svg width="24" height="8" aria-hidden>
								{items.slice(0, 3).map((x, k) => (
									<circle
										key={k}
										cx={12 + (k - (Math.min(items.length, 3) - 1) / 2) * 7}
										cy="4"
										r="3"
										fill={color(x.tone)}
									/>
								))}
							</svg>
						</button>
					);
				})}
			</div>
			<div className={s.agenda} aria-live="polite">
				<strong>{iso(current)}</strong>
				{chosen.length === 0
					? " · No events"
					: chosen.map((x, k) => (
							<div key={k}>
								<svg width="12" height="10" aria-hidden>
									<circle cx="5" cy="5" r="4" fill={color(x.tone)} />
								</svg>{" "}
								{x.title}
							</div>
						))}
			</div>
			<Notice n={Array.isArray(p.events) ? p.events.length - events.length : 0} />
		</div>
	);
}
function Heat({ p }: { p: Fields }) {
	const [cursor, set] = useState<number | null>(null),
		{ ref, pending } = useDayFocus();
	const dates = new Map<number, number>();
	let dropped = 0;
	const input = Array.isArray(p.days) ? p.days : Object.entries(obj(p.days));
	for (const x of input.slice(0, 1500)) {
		const n = parse(Array.isArray(x) ? x[0] : (obj(x).date ?? x)),
			v = num((Array.isArray(x) ? x[1] : obj(x).value) ?? 1);
		if (n === null || v === null) {
			dropped++;
			continue;
		}
		dates.set(n, (dates.get(n) ?? 0) + v);
	}
	const days = [...dates.keys()],
		last = Math.max(...days),
		first = Math.min(...days);
	const frame = useRef<HTMLDivElement>(null);
	useEffect(() => {
		const el = frame.current;
		if (el) el.scrollLeft = el.scrollWidth;
	}, [last, first]);
	if (!dates.size) return <>Supply dates (YYYY-MM-DD) with numeric counts.</>;
	if (last - first > 1095) return <>Choose a heatmap range of at most 1,096 days.</>;
	const begin = first - dow(first),
		weeks = Math.ceil((last - begin + 1) / 7),
		day = cursor !== null && dates.size && cursor >= first && cursor <= last ? cursor : last;
	const peak = Math.max(...dates.values()),
		total = days.reduce((a, n) => a + dates.get(n)!, 0);
	const describe = (n: number) => `${iso(n)} · ${fmt(dates.get(n) ?? 0)}`;
	return (
		<div className={s.plot}>
			<strong>
				{str(p.label) || "Activity"} · {fmt(total)} total
			</strong>
			<small>
				{days.filter((n) => dates.get(n)! > 0).length} active days · Peak{" "}
				{describe(days.find((n) => dates.get(n) === peak)!)}
			</small>
			<div className={s.heat}>
				<div className={s.week}>
					<small />
					{weekdays.map((x) => (
						<small key={x}>{x}</small>
					))}
				</div>
				<div
					className={s.scroll}
					ref={frame}
					role="group"
					aria-label="Activity by day, arrow keys move by day and week"
				>
					{Array.from({ length: weeks }, (_, w) => {
						const sunday = begin + w * 7,
							month = new Date((sunday + 6) * DAY).getUTCMonth(),
							show = w === 0 || new Date((sunday - 1) * DAY).getUTCMonth() !== month;
						return (
							<div key={w} className={s.week}>
								<small>{show && monthName(Math.min(last, sunday + 6)).slice(0, 3)}</small>
								{weekdays.map((_, i) => {
									const n = sunday + i,
										v = dates.get(n) ?? 0,
										selected = n === day;
									if (n < first || n > last) return <span key={i} />;
									return (
										// ui-audit: control — Heat cells need a roving tab stop and data-driven square color swatch.
										<button
											type="button"
											key={i}
											ref={selected ? ref : null}
											tabIndex={selected ? 0 : -1}
											aria-label={describe(n)}
											aria-pressed={selected}
											title={describe(n)}
											onClick={() => set(n)}
											onKeyDown={(e) =>
												move(e, n, true, first, last, (d) => {
													if (d !== day) {
														pending.current = true;
														set(d);
													}
												})
											}
										>
											<svg width="100%" height="100%" aria-hidden>
												<rect
													width="100%"
													height="100%"
													rx="3"
													fill={v > 0 ? color(p.tone) : "currentColor"}
													opacity={v > 0 ? 0.24 + (0.76 * v) / peak : 0.09}
												/>
											</svg>
										</button>
									);
								})}
							</div>
						);
					})}
				</div>
			</div>
			<div aria-live="polite">{describe(day)}</div>
			<Notice n={dropped + Math.max(0, input.length - 1500)} />
		</div>
	);
}
type Span = {
	name: string;
	start: number;
	end: number;
	detail: string;
	failed: boolean;
	tone: unknown;
	parent?: Span;
	children: Span[];
	phases: [string, number][];
};
function timeline(input: unknown) {
	const log = obj(obj(input).log),
		har = Array.isArray(log.entries),
		trace = !har && (Array.isArray(obj(input).traceEvents) || obj(list(input, 1)[0]).ph !== undefined);
	const data = har ? log.entries : trace ? (obj(input).traceEvents ?? input) : input;
	const spans: Span[] = [],
		stack: Span[] = [],
		names = new Map<string, Span>(),
		threads = new Map<string, Span[]>();
	const markers: string[] = [];
	const threadOf = new Map<Span, string>();
	let budget = 500,
		dropped = 0;
	if (har) {
		const t = obj(obj(list(log.pages, 1)[0]).pageTimings);
		for (const k of ["onContentLoad", "onLoad"]) {
			const n = num(t[k]);
			if (n !== null && n >= 0) markers.push(`${k} ${fmt(n)} ms`);
		}
	}
	function visit(rows: unknown, parent?: Span, level = 0) {
		if (!Array.isArray(rows)) return;
		for (let i = 0; i < rows.length; i++) {
			if (budget <= 0 || level > 16) {
				dropped += rows.length - i;
				break;
			}
			budget--;
			const r = obj(rows[i]);
			let name = str(r.name ?? r.label ?? r.title),
				start = num(r.start ?? r.startTime ?? r.offset),
				duration = num(r.duration ?? r.dur ?? r.time),
				detail = str(r.detail ?? r.note),
				failed = r.error === true || r.status === "error" || r.tone === "bad";
			const phases: [string, number][] = [];
			let owner = parent;
			if (har) {
				const req = obj(r.request),
					res = obj(r.response),
					status = num(res.status),
					timing = obj(r.timings);
				start = num(Date.parse(str(r.startedDateTime)));
				name = `${str(req.method) || "GET"} ${str(req.url).split(/[?#]/)[0] ?? ""}`;
				failed = status !== null && (status >= 400 || status === 0);
				detail = `Status ${status ?? "unknown"} ${str(res.statusText)} · ${str(obj(res.content).mimeType)}`;
				for (const key of ["blocked", "dns", "connect", "ssl", "send", "wait", "receive"]) {
					const v = num(timing[key]);
					if (v !== null && v > 0)
						phases.push([key, key === "connect" ? Math.max(0, v - Math.max(0, num(timing.ssl) ?? 0)) : v]);
				}
				duration = duration ?? (phases.length ? phases.reduce((a, b) => a + b[1], 0) : null);
			} else if (trace) {
				const thread = `${str(r.pid)}:${str(r.tid)}`,
					open = threads.get(thread) ?? [];
				threads.set(thread, open);
				start = num(r.ts);
				if (start === null) {
					dropped++;
					continue;
				}
				start /= 1000;
				if (r.ph === "E") {
					const prior = open.pop();
					if (prior && start >= prior.start) prior.end = start;
					else dropped++;
					continue;
				}
				if (r.ph !== "X" && r.ph !== "B") continue;
				duration = r.ph === "B" ? 0 : duration === null ? null : duration / 1000;
				detail = `Thread ${thread} · ${str(r.cat)}`;
				owner = open.at(-1);
			} else if (!parent) {
				const depth = Math.min(stack.length, Math.max(0, Math.floor(num(r.depth) ?? 0)));
				stack.length = depth;
				owner = names.get(str(r.parent)) ?? stack.at(-1);
			}
			const end = duration === null ? num(r.end ?? r.endTime) : start === null ? null : start + duration;
			if (!name || start === null || end === null || end < start) {
				dropped++;
				continue;
			}
			const span: Span = { name, start, end, failed, detail, tone: r.tone, parent: owner, children: [], phases };
			spans.push(span);
			if (trace) threadOf.set(span, `${str(r.pid)}:${str(r.tid)}`);
			if (trace && r.ph === "B") threads.get(`${str(r.pid)}:${str(r.tid)}`)!.push(span);
			if (!har && !trace) {
				if (!parent) stack.push(span);
				names.set(name, span);
				if (str(r.id)) names.set(str(r.id), span);
				visit(r.children, span, level + 1);
			}
		}
	}
	visit(data);
	if (trace || har) spans.sort((a, b) => a.start - b.start || b.end - a.end);
	if (trace) {
		// Complete events encode nesting via time containment on the same thread.
		const lanes = new Map<string, Span[]>();
		for (const x of spans) {
			const thread = threadOf.get(x)!;
			const lane = lanes.get(thread) ?? [];
			while (lane.length && lane.at(-1)!.end < x.end) lane.pop();
			const outer = lane.at(-1);
			x.parent = outer && outer.end > x.start ? outer : undefined;
			lane.push(x);
			lanes.set(thread, lane);
		}
	}
	const roots = spans.filter((x) => !x.parent);
	for (const x of spans) x.parent?.children.push(x);
	const low = Math.min(...spans.map((x) => x.start)),
		high = Math.max(...spans.map((x) => x.end));
	const origin = trace || har || low > 1e10 ? low : Math.min(0, low);
	// Approximate the critical chain by walking back from the latest finish at each level.
	const critical = new Set<Span>();
	function chain(rows: Span[]): number {
		let boundary = Infinity,
			busy = 0;
		const path: Span[] = [];
		for (const x of [...rows].sort((a, b) => b.end - a.end))
			if (x.end <= boundary) {
				critical.add(x);
				path.push(x);
				boundary = x.start;
				busy += x.end - x.start;
			}
		for (const x of path)
			if (x.children.length) {
				const child = chain(x.children);
				if (path.length === 1) busy = child;
			}
		return busy;
	}
	const busy = chain(roots);
	return { spans, busy, critical, origin, total: high - origin, markers, dropped, unit: trace || har ? "ms" : "" };
}
function Waterfall({ p }: { p: Fields }) {
	const [only, toggle] = useState(false),
		[limit, more] = useState(50);
	const { spans, busy, critical, origin, total, markers, dropped, unit } = timeline(p.spans);
	if (!spans.length) return <>Provide inline spans with name, start and duration, HAR entries or trace events.</>;
	const failures = spans.filter((x) => x.failed).length;
	const time = (n: number) => `${fmt(n)} ${unit || str(p.unit) || "ms"}`,
		rows = only ? spans.filter((x) => critical.has(x)) : spans;
	return (
		<div className={s.plot}>
			<div className={s.wrap}>
				<strong>
					{spans.length} spans · {time(total)}
					{failures > 0 && ` · ${failures} failed`}
				</strong>
				<Button aria-pressed={only} onClick={() => toggle(!only)}>
					{only ? "Show all" : "◆ Critical path"} · {time(busy)}
				</Button>
			</div>
			{markers.length > 0 && <small>{markers.join(" · ")}</small>}
			<div className={s.between}>
				<small>0</small>
				<small>{time(total / 2)}</small>
				<small>{time(total)}</small>
			</div>
			{rows.slice(0, limit).map((x) => {
				const ancestors: string[] = [];
				for (let a = x.parent; a && ancestors.length < 16; a = a.parent) ancestors.unshift(a.name);
				const left = ((x.start - origin) / (total || 1)) * 100,
					width = ((x.end - x.start) / (total || 1)) * 100;
				let offset = 0;
				const phaseSum = x.phases.reduce((n, f) => n + f[1], 0) || 1;
				return (
					<details key={spans.indexOf(x)} className={s.span}>
						<summary>
							<span className={s.timing}>
								<span>
									{"\u2003".repeat(Math.min(4, ancestors.length))}
									{critical.has(x) && "◆ "}
									{x.failed && "Failed · "}
									{x.name}
								</span>
								<small>{time(x.end - x.start)}</small>
							</span>
							<svg aria-hidden className={s.bar}>
								<rect
									x={`${left}%`}
									width={`${Math.max(0.35, width)}%`}
									height="100%"
									fill={color(x.failed ? "bad" : x.tone)}
								/>
								{!x.failed &&
									x.phases.map(([label, t], i) => {
										const pos = offset;
										offset += t;
										return (
											<rect
												key={label}
												x={`${left + (width * pos) / phaseSum}%`}
												width={`${(width * t) / phaseSum}%`}
												height="100%"
												fill={color(null, i)}
											>
												<title>
													{label}: {time(t)}
												</title>
											</rect>
										);
									})}
							</svg>
						</summary>
						{ancestors.length > 0 && <small>{ancestors.join(" / ")}</small>}
						<div>
							Start {time(x.start - origin)} · End {time(x.end - origin)}
						</div>
						{x.detail}
						<div>{x.phases.map(([k, v]) => `${k}: ${time(v)}`).join(" · ")}</div>
					</details>
				);
			})}
			{rows.length > limit && <Button onClick={() => more(limit + 50)}>Show more spans</Button>}
			<Notice n={dropped} />
		</div>
	);
}
type Branch = { name: string; size: number; kids: Map<string, Branch> };
const branch = (name: string): Branch => ({ name, size: 0, kids: new Map() });
function tree(input: unknown) {
	const root = branch("All"),
		totals = new Map<Branch, number>();
	let budget = 1200,
		dropped = 0,
		bytes = false;
	function put(parent: Branch, path: string, n: number | null, depth: number, children?: unknown, total = false) {
		const names = depth || Array.isArray(children) ? [path] : path.split(/[\\/]/).filter((x) => x && x !== ".");
		if (
			!path ||
			!names.length ||
			names.length + depth > 20 ||
			budget < names.length ||
			((n === null || n <= 0) && !Array.isArray(children))
		) {
			dropped++;
			return;
		}
		let at = parent;
		budget -= names.length;
		for (const part of names) {
			const next = at.kids.get(part) ?? branch(part);
			at.kids.set(part, next);
			at = next;
		}
		if (n !== null && n > 0) {
			if (total || Array.isArray(children)) totals.set(at, n);
			else at.size += n;
		}
		if (Array.isArray(children)) add(at, children, depth + 1);
	}
	function add(parent: Branch, rows: unknown[], depth: number) {
		for (let i = 0; i < rows.length; i++) {
			if (budget-- <= 0) {
				dropped += rows.length - i;
				break;
			}
			const r = obj(rows[i]);
			if (r.bytes !== undefined) bytes = true;
			put(parent, str(r.path ?? r.name ?? r.label), num(r.size ?? r.value ?? r.bytes), depth, r.children);
		}
	}
	const outputs = obj(input).outputs;
	if (typeof input === "string") {
		bytes = true;
		const lines = input.slice(0, 64000).split("\n", 1000);
		if (input.length > 64000 || lines.length === 1000) dropped++;
		for (const line of lines) {
			if (!line.trim()) continue;
			const m = /^(\d+(?:\.\d+)?)([bkmgtp]?)(?:i?b)?\s+(.+)$/i.exec(line.trim().slice(0, 350));
			if (!m) {
				dropped++;
				continue;
			}
			put(
				root,
				str(m[3]),
				num(Number(m[1]) * 1024 ** (m[2] ? "bkmgtp".indexOf(m[2].toLowerCase()) : 1)),
				0,
				undefined,
				true,
			);
		}
	} else if (outputs) {
		bytes = true;
		for (const [file, v] of Object.entries(obj(outputs))) {
			if (budget-- <= 0) {
				dropped++;
				break;
			}
			const output = obj(v),
				size = num(output.bytes);
			let used = 0;
			for (const [path, item] of Object.entries(obj(output.inputs))) {
				if (budget-- <= 0) {
					dropped++;
					break;
				}
				const n = num(obj(item).bytesInOutput);
				used += Math.max(0, n ?? 0);
				put(root, str(path), n, 0);
			}
			if (size !== null && size > used) put(root, `(overhead)/${str(file)}`, size - used, 0);
		}
	} else add(root, Array.isArray(input) ? input : [input], 0);
	function sum(x: Branch) {
		let children = 0;
		for (const [name, k] of x.kids) {
			sum(k);
			if (!k.size) x.kids.delete(name);
			children += k.size;
		}
		x.size = Math.max(children + x.size, totals.get(x) ?? 0);
		if (children > 0 && x.size > children) {
			let name = "(rest)";
			while (x.kids.has(name)) name += "+";
			x.kids.set(name, { ...branch(name), size: x.size - children });
		}
		x.kids = new Map([...x.kids].sort((a, b) => b[1].size - a[1].size));
	}
	sum(root);
	return { root, dropped, bytes };
}
type Box = { item: Branch; x: number; y: number; w: number; h: number };
// Bisect on the longer side, balancing the total weight of each half.
function layout(items: Branch[], x = 0, y = 0, w = 100, h = 100): Box[] {
	if (!items.length) return [];
	if (items.length === 1) return [{ item: items[0]!, x, y, w, h }];
	const total = items.reduce((a, b) => a + b.size, 0);
	let k = 1,
		left = items[0]!.size;
	while (k < items.length - 1 && left + items[k]!.size / 2 < total / 2) left += items[k++]!.size;
	const a = items.slice(0, k),
		b = items.slice(k),
		ratio = left / total;
	return w * 1.6 > h
		? [...layout(a, x, y, w * ratio, h), ...layout(b, x + w * ratio, y, w * (1 - ratio), h)]
		: [...layout(a, x, y, w, h * ratio), ...layout(b, x, y + h * ratio, w, h * (1 - ratio))];
}
function Treemap({ p }: { p: Fields }) {
	const { root, dropped, bytes } = tree(p.items);
	const [path, set] = useState<string[]>([]),
		[picked, select] = useState(""),
		[limit, show] = useState(40);
	const heading = useRef<HTMLDivElement>(null);
	if (!root.size) return <>Provide positive inline sizes by path, a size tree, du text or an esbuild outputs record.</>;
	let here = root;
	const trail: string[] = [];
	for (const name of path) {
		const child = here.kids.get(name);
		if (!child?.kids.size) break;
		here = child;
		trail.push(name);
	}
	const unit = str(p.unit) || (bytes ? "B" : "");
	function amount(n: number) {
		if (unit === "$") return `$${fmt(n)}`;
		if (unit === "B" && n >= 1024) {
			const k = Math.min(5, Math.floor(Math.log2(n) / 10));
			return `${+(n / 1024 ** k).toFixed(2)} ${" KMGTP"[k]}iB`;
		}
		return `${fmt(n)} ${unit}`;
	}
	const nodes = [...here.kids.values()],
		chosen = here.kids.get(picked);
	const label = (n: Branch) => `${n.name} · ${amount(n.size)} · ${pct(n.size / here.size)}`;
	function zoom(next: string[]) {
		set(next);
		show(40);
		select("");
		heading.current?.focus();
	}
	function open(n: Branch) {
		if (n.kids.size) zoom([...trail, n.name]);
		else select(n.name === picked ? "" : n.name);
	}
	return (
		<div className={s.plot}>
			<div ref={heading} tabIndex={-1} aria-live="polite">
				<strong>
					{["All", ...trail].join(" / ")} · {amount(here.size)}
				</strong>
			</div>
			{trail.length > 0 && (
				<div className={s.wrap}>
					<Button onClick={() => zoom(trail.slice(0, -1))}>Back</Button>
					{trail.length > 1 && <Button onClick={() => zoom([])}>All items</Button>}
				</div>
			)}
			<div className={s.map}>
				{layout(nodes).map(({ item, x, y, w, h }, i) => (
					// ui-audit: control — Treemap hit areas must exactly coincide with variable-area rectangles; list buttons provide keyboard access.
					<button
						type="button"
						key={item.name}
						tabIndex={-1}
						title={label(item)}
						aria-label={label(item)}
						aria-pressed={item.kids.size ? undefined : chosen === item}
						onClick={() => open(item)}
						// ui-audit: inline — Treemap weights determine every tile's coordinates and color.
						style={{
							left: `${x}%`,
							top: `${y}%`,
							width: `${w}%`,
							height: `${h}%`,
							backgroundColor: `color-mix(in srgb, ${color(null, i)} ${chosen === item ? 42 : 21}%, transparent)`,
						}}
					>
						{w >= 10 && h >= 12 && (
							<span>
								{item.name}
								{item.kids.size ? " ›" : ""}
							</span>
						)}
						{w >= 20 && h >= 24 && <small>{amount(item.size)}</small>}
					</button>
				))}
			</div>
			{chosen && <strong aria-live="polite">{label(chosen)}</strong>}
			<details className={s.breakdown}>
				<summary>
					By size · {nodes.length} {nodes.length === 1 ? "item" : "items"}
				</summary>
				{nodes.slice(0, limit).map((item) => (
					<Button
						hierarchy="tertiary"
						key={item.name}
						aria-pressed={item.kids.size ? undefined : chosen === item}
						onClick={() => open(item)}
					>
						{label(item)}
						{item.kids.size ? " ›" : ""}
					</Button>
				))}
				{limit < nodes.length && <Button onClick={() => show(limit + 40)}>More items</Button>}
			</details>
			<Notice n={dropped} />
		</div>
	);
}
export function Plots({ node }: ExtraProps) {
	const p = node.props;
	switch (node.type) {
		case "Sparkline":
			return <Spark p={p} />;
		case "Gauge":
			return <Gauge p={p} />;
		case "Calendar":
			return <Calendar p={p} />;
		case "CalendarHeatmap":
			return <Heat p={p} />;
		case "SegmentedBar":
			return <Parts p={p} />;
		case "Waterfall":
			return <Waterfall p={p} />;
		case "Treemap":
			return <Treemap p={p} />;
		default:
			return null;
	}
}
