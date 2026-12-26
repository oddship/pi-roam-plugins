// SPDX-License-Identifier: MIT
import { useState } from "react";
import { type analysis, crossTab, decimal, pivot } from "./analysis.ts";
import { Button, Picker } from "./ui.tsx";
import css from "./Analysis.module.css";

type Props = { data: ReturnType<typeof analysis>; offer?: (text: string) => void };

export function Analysis(props: Props) {
	// A replacement block must not inherit the previous block's selections.
	return <Slice key={JSON.stringify(props.data)} {...props} />;
}

function Slice({ data, offer }: Props) {
	const { title, dimensions, measure, currency, rows } = data;
	const [axis, setAxis] = useState(0);
	const [column, setColumn] = useState(dimensions.length > 1 ? 1 : 0);
	const [split, setSplit] = useState(-1);
	const [filters, setFilters] = useState(() => dimensions.map(() => ""));
	const select = (index: number, value: string) =>
		setFilters(current => current.map((v, i) => i !== index ? v : v === value ? "" : value));
	// Keep peer bars available to switch selections without resetting the other filters.
	const peers = rows.filter(row => filters.every((v, i) => !v || i === axis || row[i] === v));
	const slice = peers.filter(row => !filters[axis] || row[axis] === filters[axis]);
	const bars = pivot(peers, axis).groups;
	const { groups, total } = pivot(slice, column);
	const options = dimensions.map((_, i) => i).filter(i => i !== column);
	const matrix = split < 0 ? undefined : crossTab(slice, column, split);
	const active = filters.flatMap((v, i) => v ? [`${dimensions[i]}: ${v}`] : []);
	const summary = `${measure}: ${currency} ${decimal(total)} · ${slice.length} of ${rows.length} rows`;
	const reply = [title, ...active, summary].join("\n");

	// Only chart coordinates use floating point. The baseline spans both signs.
	const values = bars.map(bar => Number(bar.sum));
	const low = Math.min(0, ...values);
	const span = Math.max(0, ...values) - low || 1;
	const zero = -100 * low / span;
	return (
		<section className={css.root} aria-label={title}>
			<strong>{title}</strong>
			<div className={css.line}>
				{dimensions.length > 1 ? <>
					Chart by <Picker label="Chart by" labels={dimensions} index={axis} choose={setAxis} />
				</> : dimensions[0]}
				<span>{measure} ({currency}) · Select a bar to filter</span>
			</div>
			<div className={css.scroll} role="group" aria-label={`${measure} by ${dimensions[axis]}`}>
				{bars.map(({ name, sum }) => {
					const end = zero + 100 * Number(sum) / span;
					const selected = filters[axis] === name;
					return (
						// ui-audit: control — Elanor buttons cannot align a signed SVG axis across wrapping chart rows.
						<button key={name} type="button" className={css.bar} aria-pressed={selected}
							aria-label={`Filter ${dimensions[axis]}: ${name}`} aria-description={`${currency} ${decimal(sum)}`}
							onClick={() => select(axis, name)}>
							<span>{selected && "✓ "}{name}</span>
							<svg aria-hidden="true" viewBox="0 0 100 10" preserveAspectRatio="none">
								<rect x={Math.min(zero, end)} width={Math.abs(end - zero)} height="10" />
								<path d={`M${zero} 0v10`} stroke="currentColor" vectorEffect="non-scaling-stroke" />
							</svg>
							<span>{decimal(sum)}</span>
						</button>
					);
				})}
			</div>
			{active.length > 0 && <div className={css.line}>
				{filters.map((value, i) => value && <div className={css.line} key={i}>
					<span>{dimensions[i]}: {value}</span>
					<Button aria-label={`Clear ${dimensions[i]} filter`} onClick={() => select(i, value)}>Clear</Button>
				</div>)}
			</div>}
			<strong role="status">{summary}</strong>
			{dimensions.length > 1 && <div className={css.line}>
				Pivot by <Picker label="Pivot by" labels={dimensions} index={column} choose={i => {
					setColumn(i);
					if (split === i) setSplit(-1);
				}} />
				Split columns <Picker label="Split columns" labels={["None", ...options.map(i => dimensions[i]!)]}
					index={options.indexOf(split) + 1} choose={i => setSplit(options[i - 1] ?? -1)} />
			</div>}
			{matrix === null && <span role="status">Showing totals only. Filter to 12 or fewer {dimensions[split]} values to split columns.</span>}
			<div className={css.scroll}>
				<table aria-label={`Selected ${measure} by ${dimensions[column]}`}>
					{matrix && <caption>{measure} ({currency}) by {dimensions[column]} and {dimensions[split]}</caption>}
					<thead><tr>
						<th>{dimensions[column]}</th><th>Rows</th>
						{matrix?.columns.map(field => <th key={field}>{field}</th>)}
						<th>{matrix ? "Total" : `${measure} (${currency})`}</th>
					</tr></thead>
					<tbody>{groups.map(({ name, count, sum }) => (
						<tr key={name}>
							<th scope="row">{name}</th><td>{count}</td>
							{matrix?.columns.map(field => {
								const value = matrix.cells.get(name)?.get(field);
								return <td key={field}>{value === undefined ? "—" : decimal(value)}</td>;
							})}
							<td>{decimal(sum)}</td>
						</tr>
					))}</tbody>
				</table>
			</div>
			<details>
				<summary>Selected rows ({slice.length})</summary>
				<div className={css.scroll}>
					<table aria-label="Selected rows">
						<thead><tr>{dimensions.map(name => <th key={name}>{name}</th>)}<th>{measure} ({currency})</th></tr></thead>
						<tbody>{slice.map((row, i) => <tr key={i}>{row.map((cell, j) => <td key={j}>{cell}</td>)}</tr>)}</tbody>
					</table>
				</div>
			</details>
			{offer && <div><Button onClick={() => offer(reply)}>Include slice in preview</Button></div>}
		</section>
	);
}
