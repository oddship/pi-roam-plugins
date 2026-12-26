// SPDX-License-Identifier: MIT
import {
	Button,
	Card,
	SegmentedControl,
	Grid,
	type GridColumns,
	Picker,
	Input,
	Separator,
	Stack,
	Switch,
	TextArea,
} from "./ui.tsx";
import { Markdown } from "@earendil-works/elanor-markdown/react";
import { renderers } from "./renderers.ts";
import { Glyph } from "./Content.tsx";
import { CopyButton } from "./ui.tsx";
import { validateValue } from "./engine.ts";
import { Fragment, type ReactNode } from "react";
import { Include } from "./Replies.tsx";
import { formMessage } from "./core/form.ts";
import type { Action, Binding, Scalar, UiNode, UiState, Value } from "./core/types.ts";
import css from "./views.module.css";

type Props = UiNode["props"];
type Controls = { change: (patch: UiState) => void; insert?: (text: string) => void };

// Markdown stays inside a display-only reader. Do not resolve media, links or diagrams.
const noLinks = () => null;
const inert = { diagram: ({ source }: { source: string }) => <pre>{source}</pre> };
function prose(value: Value | undefined) {
	const body = text(value);
	return /[*`_~]|^#{1,6} |^[-+] /m.test(body) ? (
		<Markdown text={body} urlTransform={noLinks} components={inert} breaks />
	) : (
		body
	);
}
function text(value: Value | undefined): string {
	return typeof value === "string" || typeof value === "number" || typeof value === "boolean" ? String(value) : "";
}

function check(condition: unknown, message: string): asserts condition {
	if (!condition) throw new Error(message);
}

function scalar(value: Value | undefined): value is Scalar {
	return value === null || typeof value === "string" || typeof value === "boolean" || Number.isFinite(value);
}

function record(value: Value | undefined): value is Props & { readonly kind?: never } {
	return !!value && typeof value === "object" && !Array.isArray(value) && !("kind" in value);
}

function list(value: Value | undefined, max = 200): readonly Value[] {
	check(Array.isArray(value) && value.length <= max, `Expected a list of at most ${max} items`);
	return value;
}

function Source({ value }: { value: Value | undefined }) {
	return text(value) ? <small className={css.muted}>Source: {text(value)}</small> : null;
}

function cell(value: Value, controls: Controls): ReactNode {
	if (scalar(value)) return value === null ? "—" : text(value);
	if ("kind" in value && value.kind === "node") return <View node={value as UiNode} controls={controls} />;
	throw Error("Expected a value or component in this cell");
}
function Table({ columns, rows, controls }: { columns: readonly Value[]; rows: readonly Value[]; controls: Controls }) {
	check(columns.length <= 24 && columns.every(scalar), "Table needs up to 24 scalar columns");
	check(
		rows.length <= 200 && rows.every((row) => Array.isArray(row) && row.length === columns.length),
		"Table needs up to 200 rows of cells matching the columns",
	);
	return (
		<div className={css.scroll}>
			<table className={css.table}>
				<thead>
					<tr>
						{columns.map((column, i) => (
							<th scope="col" key={i}>
								{text(column)}
							</th>
						))}
					</tr>
				</thead>
				<tbody>
					{rows.map((row, i) => (
						<tr key={i}>
							{list(row).map((entry, j) => (
								<td
									key={j}
									data-short={scalar(entry) && text(entry).length <= 12}
									data-wide={scalar(entry) && text(entry).length > 24}
								>
									{cell(entry, controls)}
								</td>
							))}
						</tr>
					))}
				</tbody>
			</table>
		</div>
	);
}

function KeyValue({ pairs, controls }: { pairs: Value | undefined; controls: Controls }) {
	const items = record(pairs) ? Object.entries(pairs) : list(pairs);
	check(items.length <= 200, "KeyValue supports up to 200 pairs");
	return (
		<dl className={css.pairs}>
			{items.map((pair, i) => {
				check(Array.isArray(pair) && pair.length === 2 && scalar(pair[0]), "KeyValue needs key/value pairs");
				return (
					<Fragment key={i}>
						<dt>{text(pair[0])}</dt>
						<dd>{cell(pair[1], controls)}</dd>
					</Fragment>
				);
			})}
		</dl>
	);
}

function List({ items, controls }: { items: Value | undefined; controls: Controls }) {
	return (
		<ul className={css.items}>
			{list(items).map((item, i) => {
				if (scalar(item)) return <li key={i}>{text(item)}</li>;
				check(record(item) && scalar(item.title), "List needs a title");
				const action = item.action;
				return (
					<li key={i} data-tone={text(item.tone)}>
						<div className={css.split}>
							<strong>
								{!!item.icon && <Glyph name={text(item.icon)} />}
								{text(item.title)}
							</strong>
							{item.value !== undefined && cell(item.value, controls)}
						</div>
						{text(item.detail) && <div className={css.muted}>{text(item.detail)}</div>}
						{!!action && (
							<ActionButton
								controls={controls}
								p={{ label: item.title, action: Array.isArray(action) ? action : [action] }}
							/>
						)}
					</li>
				);
			})}
		</ul>
	);
}

function Field({ node, change }: { node: UiNode; change: Controls["change"] }) {
	const p = node.props;
	const binding = p.value as Binding;
	check(binding?.kind === "binding" && scalar(binding.value), "Field needs a scalar binding");
	const { name, value } = binding;
	const update = (next: Value) => change({ [name]: next });
	const label = text(p.label) || name;
	if (node.type === "Slider") {
		const { min, max } = p;
		check(
			typeof min === "number" && typeof max === "number" && max > min && Number.isFinite(max - min),
			"Invalid slider range",
		);
		const step = p.step ?? (Number.isInteger(min) && Number.isInteger(max) ? 1 : (max - min) / 100);
		check(typeof step === "number" && Number.isFinite(step) && step > 0, "Invalid slider step");
		check(typeof value === "number" && value >= min && value <= max, `${label}: value outside slider range`);
		const ticks = (value - min) / step;
		check(
			Number.isSafeInteger(Math.round(ticks)) && Math.abs(ticks - Math.round(ticks)) <= 1e-8,
			`${label}: value does not match slider step`,
		);
		return (
			<label className={css.field}>
				<span className={css.split}>
					{label}
					<b className={css.count}>{text(value ?? min)}</b>
				</span>
				<span className={css.track}>
					<progress
						aria-hidden="true"
						max={1}
						value={Math.max(0, Math.min(1, (Number(value ?? min) - min) / (max - min)))}
					/>
					{/* ui-audit: control — Elanor has no slider; native range supports keyboard and touch. */}
					<input
						type="range"
						aria-label={label}
						min={min}
						max={max}
						step={step}
						value={Number(value ?? min)}
						onChange={(e) => update(e.currentTarget.valueAsNumber)}
					/>
				</span>
			</label>
		);
	}
	if (node.type === "Toggle")
		return (
			<div className={css.split}>
				{label}
				<Switch.Root aria-label={label} checked={value === true} onCheckedChange={update}>
					<Switch.Thumb />
				</Switch.Root>
			</div>
		);
	if (node.type === "Choice" || node.type === "Select") {
		const options = list(p.options);
		check(new Set(options).size === options.length, "Duplicate choices are ambiguous");
		check(
			options.every(
				(option) =>
					scalar(option) &&
					option !== null &&
					(value === null || typeof option === typeof value) &&
					(typeof option !== "string" || option.length <= 4096),
			),
			"Choice and Select need options matching the bound state type",
		);
		check(value === null || options.includes(value), `${label}: value is not an available option`);
		if (node.type === "Select" || options.length > 4 || options.map(text).join("").length > 24)
			return (
				<div className={css.field}>
					{label}
					<Picker
						label={label}
						labels={options.map(text)}
						index={options.indexOf(value)}
						choose={(i) => update(options[i])}
					/>
				</div>
			);
		return (
			<div className={css.choice}>
				<span>{label}</span>
				<SegmentedControl.Root
					density="compact"
					aria-label={label}
					value={[String(options.indexOf(value))]}
					onValueChange={([v]) => {
						if (v !== undefined) update(options[Number(v)]);
					}}
				>
					{options.map((item, i) => (
						<SegmentedControl.Item key={i} value={String(i)}>
							{text(item)}
						</SegmentedControl.Item>
					))}
				</SegmentedControl.Root>
			</div>
		);
	}
	const content = text(value);
	check(content.length <= 4096, "Input exceeds 4096 characters");
	const props = {
		value: content,
		placeholder: text(p.placeholder),
		maxLength: 4096,
		autoComplete: "off",
		onValueChange: update,
	};
	return (
		<label className={css.field}>
			{label}
			{node.type === "Input" ? <Input {...props} /> : <TextArea {...props} rows={4} />}
		</label>
	);
}

function ActionButton({ p, controls, message }: { p: Props; controls: Controls; message?: string }) {
	const actions = list(p.action ?? []) as readonly Action[];
	const patch: Record<string, Value> = Object.create(null);
	const lines: string[] = [];
	const extra = actions.filter((a) => a.type === "copy" || a.type === "openUrl");
	if (extra.length) {
		check(actions.length === 1, "Keep link and copy actions separate");
		const a = extra[0];
		if (a.type === "copy")
			return (
				<details>
					<summary>{text(p.label)} · Review copy</summary>
					<pre>{a.text}</pre>
					<CopyButton aria-label="Copy reviewed text" value={a.text} />
				</details>
			);
		let url: URL | undefined;
		try {
			url = new URL(a.url);
		} catch {
			/* unavailable */
		}
		if (!url || url.protocol !== "https:" || url.username || url.password || url.href.length > 2048)
			return <small>Unavailable link: {a.url}</small>;
		return (
			<details>
				<summary>{text(p.label)} · Review link</summary>
				<a target="_blank" rel="noopener noreferrer nofollow" referrerPolicy="no-referrer" href={url.href}>
					Open {url.href}
				</a>
			</details>
		);
	}
	for (const action of actions) {
		check(action?.kind === "action" && (action.type === "set" || action.type === "send"), "Expected an action");
		if (action.type === "set") {
			validateValue(action.value);
			patch[action.name] = action.value;
		} else lines.push(action.text);
	}
	const reply = message ?? (actions.length ? lines.join("\n") : text(p.label));
	const add = message !== undefined || lines.length > 0 || !actions.length;
	const set = Object.keys(patch).length > 0;

	const tooLong = reply.length > 8192;
	if (add && !controls.insert && message !== undefined) return null;
	return (
		<Stack className={css.actions} direction="row" wrap="wrap" align="center" gap="small">
			{add && message === undefined && (
				<strong>
					{!!p.icon && <Glyph name={text(p.icon)} />}
					{text(p.label)}
				</strong>
			)}
			{add && (
				<details>
					<summary>{tooLong ? "Reply exceeds 8192 characters" : "Preview reply"}</summary>
					<div className={css.preview}>{reply}</div>
				</details>
			)}
			<Button
				type="button"
				hierarchy={p.variant === "primary" ? "primary" : "secondary"}
				semantic={p.variant === "destructive" ? "negative" : "neutral"}
				disabled={add && (!controls.insert || !reply.trim() || tooLong)}
				onClick={() => {
					if (set) controls.change(patch);
					if (add) controls.insert?.(reply);
				}}
			>
				{!add && !!p.icon && <Glyph name={text(p.icon)} />}
				{add ? "Add to reply" : text(p.label)}
			</Button>
			{add && !set && <Include text={reply} />}
		</Stack>
	);
}

function View({ node, controls }: { node: UiNode; controls: Controls }): ReactNode {
	const p = node.props;
	const title = text(p.title),
		label = text(p.label),
		tone = text(p.tone);
	const children = () => renderNodes(p.children as readonly UiNode[], controls);
	switch (node.type) {
		case "Card":
			return (
				<Card className={css.panel}>
					<Stack gap="medium" align="stretch">
						{title && <strong>{title}</strong>}
						{children()}
					</Stack>
				</Card>
			);
		case "Stack":
			return <Stack align="stretch">{children()}</Stack>;
		case "Row":
			return (
				<Stack className={css.row} gap="large" direction="row" wrap="wrap" align="stretch">
					{children()}
				</Stack>
			);
		case "Grid": {
			const columns = Math.max(1, Math.min(6, Math.floor(Number(p.columns ?? 2))));
			return (
				<Grid.Root gap="small" columns={columns as GridColumns} className={css.grid}>
					{children()}
				</Grid.Root>
			);
		}
		case "Details":
			return (
				<details className={css.disclosure} open={p.open === true}>
					<summary>{title}</summary>
					<Stack align="stretch">{children()}</Stack>
				</details>
			);
		case "Divider":
			return <Separator />;
		case "Text":
			return (
				<div className={css.text} data-tone={tone}>
					{prose(p.text)}
				</div>
			);
		case "Badge":
			return (
				<div className={css.tag}>
					<span className={css.badge} data-tone={tone}>
						{text(p.text)}
					</span>
				</div>
			);
		case "Callout":
			return (
				<div className={css.callout} data-tone={tone}>
					{title && <strong>{title}</strong>}
					<div className={css.text}>{prose(p.text)}</div>
				</div>
			);
		case "Metric":
			return (
				<Stack className={css.total} gap="xxSmall" align="start">
					<span className={css.muted}>{label}</span>
					<strong className={css.metric} data-tone={tone}>
						{text(p.value)}
					</strong>
					{text(p.note) && <small>{text(p.note)}</small>}
					<Source value={p.source} />
				</Stack>
			);
		case "KeyValue":
			return <KeyValue controls={controls} pairs={p.pairs} />;
		case "List":
			return <List controls={controls} items={p.items} />;
		case "Table":
			return (
				<div>
					<Table controls={controls} columns={list(p.columns, 24)} rows={list(p.rows)} />
					<Source value={p.source} />
				</div>
			);
		case "Progress": {
			const max = Number(p.max ?? 100),
				value = Number(p.value);
			check(Number.isFinite(max) && max > 0 && Number.isFinite(value), "Invalid progress range");
			return (
				<label className={`${css.field} ${css.progress}`} data-tone={tone || "info"}>
					<span className={css.split}>
						{label}
						<b>{p.max == null ? `${value}%` : `${value} / ${max}`}</b>
					</span>
					<progress aria-label={label || "Progress"} max={max} value={value} />
				</label>
			);
		}
		case "Slider":
		case "Toggle":
		case "Choice":
		case "Select":
		case "Input":
		case "TextArea":
			return <Field node={node} change={controls.change} />;
		case "Button":
			return <ActionButton p={p} controls={controls} />;
		case "Form":
			return (
				<Stack gap="medium" align="stretch">
					{children()}
					<ActionButton p={p} controls={controls} message={formMessage(node)} />
				</Stack>
			);
		default: {
			const Renderer = renderers[node.type];
			if (!Renderer) throw new Error(`Unsupported component: ${node.type}`);
			return <Renderer node={node} controls={controls} render={(items) => renderNodes(items, controls)} />;
		}
	}
}

function renderNodes(nodes: readonly UiNode[], controls: Controls) {
	return nodes.map((node, i) => <View key={`${node.type}:${node.key}:${i}`} node={node} controls={controls} />);
}

export function Views({ nodes, ...controls }: Controls & { nodes: readonly UiNode[] }) {
	return (
		<Stack className={css.root} align="stretch">
			{renderNodes(nodes, controls)}
		</Stack>
	);
}
