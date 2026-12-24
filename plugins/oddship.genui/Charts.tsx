// SPDX-License-Identifier: MIT
import type { ExtraProps } from "./extra.ts";
import type { Value } from "./core/types.ts";
import css from "./Charts.module.css";

type Point = number | null;
type Group = { name: string; values: Point[]; ink: number };
type Data = {
	groups: Group[];
	names: string[];
	unit: string;
	type: string;
	stacked: boolean;
	x: number[];
	note: string;
};
const numeric = (n: unknown): n is number => typeof n === "number" && Number.isFinite(n);
const record = (v: Value | undefined): v is Record<string, Value> & { readonly kind?: never } =>
	!!v && typeof v === "object" && !Array.isArray(v) && !("kind" in v);
const short = (s: string, n = 8) => (s.length > n ? s.slice(0, n - 1) + "…" : s);
const fmt = (v: number) => String(Number(v.toPrecision(4)));
const extent = (vs: number[]) => Math.max(...vs.map(Math.abs)) || 1;
const range = (n: number) => Array.from({ length: n }, (_, i) => i);
function requireData(ok: unknown, message: string): asserts ok {
	if (!ok) throw new Error(message);
}

function bins(data: Data, samples: number[]) {
	let edges = data.x;
	if (!edges.length) {
		const lo = Math.min(...samples),
			hi = Math.max(...samples);
		const n = Math.ceil(Math.sqrt(samples.length));
		// Interpolate instead of subtracting opposite-sign extremes.
		edges = [
			lo,
			...range(n)
				.slice(1)
				.map((i) => lo * (1 - i / n) + hi * (i / n))
				.filter((v) => v > lo && v < hi),
			hi,
		];
		edges = [...new Set(edges)];
	} else {
		requireData(
			edges.length >= 2 && edges.every((v, i) => !i || v > edges[i - 1]!),
			"Histogram needs ascending bin edges",
		);
	}
	const count = Math.max(1, edges.length - 1);
	let outside = 0;
	data.groups = data.groups.map((g) => {
		const values = range(count).map(() => 0);
		for (const v of g.values) {
			if (v === null) continue;
			if (v < edges[0]! || v > edges[edges.length - 1]!) {
				outside++;
				continue;
			}
			const end = edges.findIndex((e) => e > v);
			const i = end < 0 ? count - 1 : end - 1;
			values[i] = values[i]! + 1;
		}
		return { ...g, values };
	});
	data.names = range(count).map((i) =>
		edges.length === 1 ? String(edges[0]) : `[${edges[i]}, ${edges[i + 1]}${i === count - 1 ? "]" : ")"}`,
	);
	data.note = `Counts by interval${outside ? ` · ${outside} outside range` : ""}`;
}

function read({ props: p }: ExtraProps["node"]): Data | null {
	const { series, labels } = p;
	requireData(Array.isArray(series) || record(series), "Chart needs series");
	const entries: [string, Value][] = Array.isArray(series) ? [["Value", series]] : Object.entries(series);
	requireData(entries.length <= 16, "Chart supports up to 16 series");
	const groups = entries.map(([name, item], i) => {
		const values = record(item) ? item.values : item;
		const tone = record(item) ? item.tone : undefined;
		requireData(
			name.length <= 256 &&
				Array.isArray(values) &&
				values.length <= 128 &&
				values.every((v) => v === null || numeric(v)),
			"Expected up to 128 numbers or gaps per series and short names",
		);
		const ink =
			tone === "good"
				? 1
				: tone === "warn"
					? 2
					: tone === "bad"
						? 3
						: tone === "info" || tone === "neutral"
							? 0
							: i % 7;
		return { name, values: values as Point[], ink };
	});
	const type = typeof p.type === "string" ? p.type : "";
	const unit = typeof p.unit === "string" ? p.unit : "";
	requireData(
		unit.length <= 64 &&
			Array.isArray(labels) &&
			labels.length <= 128 &&
			labels.every(
				(v) => v === null || numeric(v) || typeof v === "boolean" || (typeof v === "string" && v.length <= 256),
			),
		"Chart needs short units and up to 128 scalar labels",
	);
	const samples = groups.flatMap((g) => g.values.filter(numeric));
	if (!samples.length) return null;
	const length = Math.max(...groups.map((g) => g.values.length));
	const names = range(Math.max(length, labels.length)).map((i) => String(labels[i] ?? "") || String(i + 1));
	const x = labels.filter(numeric);
	const data = { groups, names, unit, type, stacked: p.stacked === true, x, note: "" };
	if (type === "histogram" || type === "scatter") requireData(x.length === labels.length, "Expected numeric x labels");
	if (type === "scatter") requireData(x.length === length, "Provide one x value per scatter point");
	if (type === "histogram") bins(data, samples);
	if (type === "pie" || type === "funnel")
		requireData(groups.length === 1 && Math.min(...samples) >= 0, "Expected one nonnegative series");
	if (type === "radar") requireData(names.length >= 3, "Radar needs at least three axes");
	return data;
}

function labels(names: string[], left = 0) {
	const count = Math.min(5, names.length);
	return range(count).map((i) => {
		const index = Math.round((i * (names.length - 1)) / Math.max(1, count - 1));
		const center = left + ((480 - left) * (index + 0.5)) / names.length;
		const x = Math.min(440, Math.max(left + 40, center));
		return (
			<text key={i} x={x} y={224} textAnchor="middle">
				{short(names[index]!, 7)}
			</text>
		);
	});
}

function Cartesian({ groups, names, type, x, stacked, unit }: Data) {
	const dots = type === "scatter",
		bars = type === "bar" || type === "histogram";
	const stack = stacked && !dots;
	const scale = extent(groups.flatMap((g) => g.values.filter(numeric)));
	const positive = names.map(() => 0),
		negative = names.map(() => 0);
	const pitch = 410 / names.length,
		bar = (pitch * 0.84) / (stack ? 1 : groups.length);
	const xs = extent(x),
		xmin = dots ? Math.min(...x) / xs : 0,
		xmax = dots ? Math.max(...x) / xs : 1;
	let min = 0,
		max = 0;
	const paths = groups.map((g) =>
		g.values.map((v, i) => {
			if (v === null) return null;
			const sums = v < 0 ? negative : positive;
			const base = stack ? sums[i]! : 0;
			const top = base + v / scale;
			sums[i] = top;
			min = Math.min(min, top);
			max = Math.max(max, top);
			const pos = dots ? (xmin === xmax ? 0.5 : (x[i]! / xs - xmin) / (xmax - xmin)) : (i + 0.5) / names.length;
			return { base, top, cx: 62 + 410 * pos, v };
		}),
	);
	const y = (n: number) => 192 - (172 * (n - min)) / (max - min || 1);
	const tick = (n: number) => (numeric(n * scale) ? fmt(n * scale) : `${fmt(n)}×${fmt(scale)}`);
	return (
		<svg aria-hidden="true" viewBox="0 0 480 236">
			{[...new Set([max, 0, min, ...(min === 0 || max === 0 ? [(min + max) / 2] : [])])].map((n) => (
				<g key={n}>
					<line x1={58} x2={478} y1={y(n)} y2={y(n)} stroke="currentColor" opacity={n ? 0.15 : 0.45} />
					{(n === 0 || Math.abs(y(n) - y(0)) > 22) && (
						<text
							x={54}
							y={y(n) + 5}
							textAnchor="end"
							textLength={tick(n).length > 4 ? 52 : undefined}
							lengthAdjust="spacingAndGlyphs"
						>
							{tick(n)}
						</text>
					)}
				</g>
			))}
			{paths.map((points, j) => (
				<g key={j} data-ink={groups[j]!.ink}>
					{points.map((point, i) => {
						if (!point) return null;
						const { cx, top, base, v } = point,
							prev = points[i - 1];
						return (
							<g key={i}>
								<title>{`${groups[j]!.name} · ${names[i]}: ${v} ${type === "histogram" ? "observations" : unit}`}</title>
								{bars ? (
									<rect
										x={cx - pitch * 0.42 + (stack ? 0 : j * bar)}
										width={bar * 0.96}
										y={Math.min(y(top), y(base))}
										height={Math.abs(y(top) - y(base))}
									/>
								) : (
									<>
										{prev && !dots && (
											<>
												{type === "area" && (
													<polygon
														opacity={0.32}
														points={`${prev.cx},${y(prev.base)} ${prev.cx},${y(prev.top)} ${cx},${y(top)} ${cx},${y(base)}`}
													/>
												)}
												<line
													x1={prev.cx}
													y1={y(prev.top)}
													x2={cx}
													y2={y(top)}
													stroke="currentColor"
													strokeWidth={2.5}
												/>
											</>
										)}
										<circle cx={cx} cy={y(top)} r={dots ? 4.5 : 3} />
									</>
								)}
							</g>
						);
					})}
				</g>
			))}
			{dots ? (
				<>
					<text x={62} y={224}>
						{fmt(Math.min(...x))}
					</text>
					<text x={472} textAnchor="end" y={224}>
						{fmt(Math.max(...x))}
					</text>
				</>
			) : (
				labels(type === "histogram" ? names.map((name) => name.replace(", ", ",")) : names, 62)
			)}
		</svg>
	);
}

function Shares({ groups, type, names, unit }: Data) {
	const group = groups[0]!;
	const scale = extent(group.values.filter(numeric));
	const weights = group.values.map((v) => (v ?? 0) / scale);
	const total = weights.reduce((a, b) => a + b, 0);
	if (!total) return <span>No positive values</span>;
	const pie = type === "pie";
	let start = 0;
	const h = 208 / weights.length;
	return (
		<>
			<svg aria-hidden="true" viewBox="0 0 480 220">
				{weights.map((v, i) => {
					const size = (100 * v) / total,
						offset = start;
					start += size;
					return (
						<g key={i} data-ink={pie ? i % 7 : group.ink}>
							<title>{`${names[i]}: ${group.values[i] ?? "—"} ${unit}`}</title>
							{pie ? (
								<circle
									cx={240}
									cy={110}
									r={82}
									fill="none"
									stroke="currentColor"
									strokeWidth={48}
									pathLength={100}
									strokeDasharray={`${size} 100`}
									strokeDashoffset={-offset}
									transform="rotate(-90 240 110)"
								/>
							) : (
								<>
									<rect x={265 - 135 * v} width={270 * v} y={6 + i * h} height={h * 0.9} />
									{h >= 22 && (
										<text x={474} textAnchor="end" y={(i + 0.5) * h + 10}>
											{short(String(group.values[i] ?? "—"), 6)}
										</text>
									)}
									{h >= 22 && (
										<text
											x={120}
											textAnchor="end"
											y={(i + 0.5) * h + 10}
											textLength={names[i]!.length > 10 ? 110 : undefined}
											lengthAdjust="spacingAndGlyphs"
										>
											{short(names[i]!, 12)}
										</text>
									)}
								</>
							)}
						</g>
					);
				})}
			</svg>
			{(pie || h < 22) && (
				<div className={css.key}>
					{weights.map((v, i) => (
						<span key={i}>
							<i data-ink={pie ? i % 7 : group.ink} />
							{names[i]} · {pie ? `${+((100 * v) / total).toFixed(1)}%` : (group.values[i] ?? "—")}
						</span>
					))}
				</div>
			)}
		</>
	);
}

function Matrix({ groups, names }: Data) {
	const all = groups.flatMap((g) => g.values.filter(numeric));
	const scale = extent(all),
		lo = Math.min(...all) / scale,
		hi = Math.max(...all) / scale;
	const w = 384 / names.length,
		h = 198 / groups.length;
	return (
		<>
			<svg aria-hidden="true" viewBox="0 0 480 236">
				{groups.map((g, j) => (
					<g key={j}>
						<text x={89} textAnchor="end" y={(j + 0.5) * h + 7}>
							{short(g.name, 9)}
						</text>
						{g.values.map((v, i) =>
							v === null ? null : (
								<rect
									key={i}
									data-ink={0}
									x={96 + i * w}
									y={j * h + 2}
									width={w * 0.96}
									height={h * 0.95}
									opacity={hi === lo ? 0.65 : 0.12 + (0.88 * (v / scale - lo)) / (hi - lo)}
								>
									<title>{`${g.name} · ${names[i]}: ${v}`}</title>
								</rect>
							),
						)}
					</g>
				))}
				{labels(names, 96)}
			</svg>
			<small>
				Light to strong: {Math.min(...all)} – {Math.max(...all)}
			</small>
		</>
	);
}

function Radar({ groups, names }: Data) {
	const all = groups.flatMap((g) => g.values.filter(numeric));
	const scale = extent(all),
		lo = Math.min(0, ...all) / scale,
		hi = Math.max(0, ...all) / scale;
	function pos(i: number, radius: number) {
		const angle = (i * 2 * Math.PI) / names.length;
		return [240 + Math.sin(angle) * radius, 150 - Math.cos(angle) * radius] as const;
	}
	return (
		<>
			<svg aria-hidden="true" viewBox="0 0 480 300">
				{[0.25, 0.5, 0.75, 1].map((f) => (
					<polygon
						key={f}
						points={names.map((_, i) => pos(i, 110 * f).join(",")).join(" ")}
						stroke="currentColor"
						opacity={0.25}
						fill="none"
					/>
				))}
				{names.map((name, i) => {
					const [x, y] = pos(i, 110),
						[tx, ty] = pos(i, 134);
					return (
						<g key={i}>
							<line x1={240} y1={150} x2={x} y2={y} stroke="currentColor" opacity={0.25} />
							{i % Math.ceil(names.length / 10) === 0 && (
								<text x={tx} y={ty + 5} textAnchor={tx > 335 ? "start" : tx < 145 ? "end" : "middle"}>
									{short(name, 8)}
								</text>
							)}
						</g>
					);
				})}
				{groups.map((g, j) => {
					const points = names.map((_, i) => {
						const v = g.values[i];
						return numeric(v) ? pos(i, (110 * (v / scale - lo)) / (hi - lo || 1)) : null;
					});
					return (
						<g key={j} data-ink={g.ink}>
							{!points.includes(null) && <polygon points={points.join(" ")} opacity={0.16} />}
							{points.map((p, i) => {
								const next = points[(i + 1) % points.length];
								return (
									p && (
										<g key={i}>
											{next && (
												<line x1={p[0]} y1={p[1]} x2={next[0]} y2={next[1]} stroke="currentColor" strokeWidth={2} />
											)}
											<circle cx={p[0]} cy={p[1]} r={3}>
												<title>{`${g.name} · ${names[i]}: ${g.values[i]}`}</title>
											</circle>
										</g>
									)
								);
							})}
						</g>
					);
				})}
			</svg>
			<small>
				Center to edge: {Math.min(0, ...all)} – {Math.max(0, ...all)}
			</small>
		</>
	);
}

function Boxes({ groups }: Data) {
	const all = groups.flatMap((g) => g.values.filter(numeric));
	const scale = extent(all),
		lo = Math.min(...all) / scale,
		hi = Math.max(...all) / scale;
	const x = (n: number) => (hi === lo ? 296 : 126 + (340 * (n - lo)) / (hi - lo));
	const pitch = 200 / groups.length;
	return (
		<svg aria-hidden="true" viewBox="0 0 480 236">
			{groups.map((g, j) => {
				const vs = g.values
					.filter(numeric)
					.map((v) => v / scale)
					.sort((a, b) => a - b);
				if (!vs.length) return null;
				function q(f: number) {
					const k = f * (vs.length - 1),
						i = Math.floor(k);
					return vs[i]! + (vs[Math.ceil(k)]! - vs[i]!) * (k - i);
				}
				const a = q(0.25),
					b = q(0.75),
					margin = 1.5 * (b - a);
				const inner = vs.filter((v) => v >= a - margin && v <= b + margin);
				const start = Math.min(...inner),
					end = Math.max(...inner),
					mid = q(0.5);
				const h = Math.min(18, pitch * 0.3);
				return (
					<g key={j} transform={`translate(0 ${(j + 0.5) * pitch})`} data-ink={g.ink}>
						<title>{`${g.name} · Median ${fmt(mid * scale)}`}</title>
						<text x={115} textAnchor="end" y={5}>
							{short(g.name, 12)}
						</text>
						<line x1={x(start)} x2={x(end)} stroke="currentColor" />
						<rect
							x={x(a)}
							width={Math.max(1, x(b) - x(a))}
							y={-h}
							height={2 * h}
							fillOpacity={0.24}
							stroke="currentColor"
						/>
						{[start, mid, end].map((v, i) => (
							<line key={i} x1={x(v)} x2={x(v)} y1={-h} y2={h} stroke="currentColor" strokeWidth={i === 1 ? 3 : 1} />
						))}
						{vs.map((v, i) => (v < start || v > end ? <circle key={i} cx={x(v)} r={3} /> : null))}
					</g>
				);
			})}
			<text x={126} y={225}>
				{fmt(Math.min(...all))}
			</text>
			<text x={466} y={225} textAnchor="end">
				{fmt(Math.max(...all))}
			</text>
		</svg>
	);
}

export function Charts({ node }: ExtraProps) {
	const data = read(node);
	if (!data) return <span>No data</span>;
	const { type, groups, names, unit, note } = data;
	const source = node.props.source ?? node.props.loadedFrom;
	const attribution =
		typeof source === "string"
			? source
			: Array.isArray(source)
				? source.filter((v) => typeof v === "string").join(", ")
				: "";
	const Plot =
		type === "pie" || type === "funnel"
			? Shares
			: type === "heatmap"
				? Matrix
				: type === "box"
					? Boxes
					: type === "radar"
						? Radar
						: Cartesian;
	return (
		<figure className={css.chart}>
			<figcaption>
				{data.stacked && ["bar", "line", "area", "histogram"].includes(type) ? "Stacked " : ""}
				{type} chart{unit && ` · ${unit}`}
				{note && ` · ${note}`}
			</figcaption>
			{Plot !== Matrix &&
				Plot !== Shares &&
				Plot !== Boxes &&
				!(groups.length === 1 && groups[0]!.name === "Value") && (
					<div className={css.key}>
						{groups.map((g, i) => (
							<span key={i}>
								<i data-ink={g.ink} />
								{g.name}
							</span>
						))}
					</div>
				)}
			<Plot {...data} />
			<details>
				<summary>Chart data</summary>
				<div className={css.scroll}>
					<table>
						<thead>
							<tr>
								<th scope="col">{type === "histogram" ? `Interval ${unit}` : type === "scatter" ? "X" : "Label"}</th>
								{groups.map((g, i) => (
									<th key={i} scope="col">
										{g.name} {type === "histogram" ? "count" : unit}
									</th>
								))}
							</tr>
						</thead>
						<tbody>
							{names.map((name, i) => (
								<tr key={i}>
									<th scope="row">{name}</th>
									{groups.map((g, j) => (
										<td key={j}>{g.values[i] ?? "—"}</td>
									))}
								</tr>
							))}
						</tbody>
					</table>
				</div>
			</details>
			{attribution && <small>Source: {attribution}</small>}
		</figure>
	);
}
