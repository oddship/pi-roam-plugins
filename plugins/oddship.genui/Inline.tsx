// SPDX-License-Identifier: MIT
import { Component, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button, CopyButton, TextArea } from "./ui.tsx";
import { parseBlock, type MarkdownBlock as Block } from "@earendil-works/elanor-markdown/core";
import { MarkdownRoot, MarkdownBlock, useMarkdownBlocks } from "@earendil-works/elanor-markdown/react";
import { dataKey, parseDataFile, type LoadedData } from "./core/data.ts";
import { compileSpec, prepare, renderTree, validateState } from "./engine.ts";
import type { UiState } from "./core/types.ts";
import { Views } from "./Views.tsx";
import css from "./gallery.module.css";

type Target = { scope: string; insert?: (text: string) => void };
type Spec = Target & { source: string };

export class Boundary extends Component<{ children: ReactNode; source: string }> {
	state = { message: "" };
	static getDerivedStateFromError(error: unknown) {
		return { message: error instanceof Error ? error.message || "Invalid UI" : "Invalid UI" };
	}
	render() {
		return this.state.message ? (
			<div role="alert">
				<strong>Cannot render this block</strong>
				<pre>{this.state.message}</pre>
				<pre>{this.props.source}</pre>
			</div>
		) : (
			this.props.children
		);
	}
}

// One record per location. Never restore another revision's bindings. Only save
// explicit edits, not every spec typed in the playground. Storage can be denied.
function restore(key: string, source: string, defaults: UiState) {
	try {
		const item = JSON.parse(sessionStorage.getItem(key) ?? "null");
		if (item?.source === source) return validateState(item.state, defaults);
	} catch {
		/* Corrupt or inaccessible storage; start fresh. */
	}
	return defaults;
}

// Notify other mounted readers in this tab, even if storage is unavailable.
const edits = new Set<(key: string, spec: string, value?: UiState) => void>();
function publish(key: string, spec: string, value?: UiState) {
	for (const receive of edits) receive(key, spec, value);
}
// Load resolves only to data the user explicitly pastes here. Neither it nor
// state derived from it is published to another reader or persisted.
function DataGate(props: Spec) {
	const { requests } = useMemo(() => compileSpec(props.source), [props.source]);
	const [values, setValues] = useState<string[]>([]);
	const [data, setData] = useState<Map<string, LoadedData>>();
	const [error, report] = useState("");
	if (!requests.length || data) return <Interactive {...props} data={data} />;
	function preview() {
		const next = new Map<string, LoadedData>();
		for (const [i, r] of requests.entries()) {
			if (!values[i]?.trim()) {
				report("Provide data for each source.");
				return;
			}
			const parsed = parseDataFile(r.path, values[i]);
			if (!parsed.ok) {
				report(parsed.error);
				return;
			}
			next.set(dataKey(r), parsed);
		}
		setData(next);
	}
	return (
		<>
			<small>This block requests data. No files are read. Paste non-sensitive values for this preview only.</small>
			{requests.map((r, i) => (
				<label key={r.path}>
					{r.path}
					<TextArea
						rows={4}
						maxLength={64000}
						value={values[i] ?? ""}
						onValueChange={(value) => setValues((old) => Object.assign([...old], { [i]: value }))}
					/>
				</label>
			))}
			{error && <div role="alert">{error}</div>}
			<Button onClick={preview}>Preview with pasted data</Button>
		</>
	);
}
function Interactive({ source, scope, insert, data }: Spec & { data?: Map<string, LoadedData> }) {
	const { program, defaults } = useMemo(() => prepare(source, data), [source, data]);
	const [state, set] = useState(() => (data ? defaults : restore(scope, source, defaults)));
	useEffect(() => {
		if (data) return;
		function receive(key: string, spec: string, value?: UiState) {
			if (key === scope && spec === source) set(value ?? defaults);
		}
		edits.add(receive);
		return () => {
			edits.delete(receive);
		};
	}, [scope, source, defaults, data]);
	const nodes = useMemo(
		() => renderTree(program, validateState(state, defaults), data),
		[program, state, data, defaults],
	);
	function change(patch: UiState) {
		const next = { ...state, ...patch };
		set(next);
		if (data) return;
		publish(scope, source, next);
		try {
			sessionStorage.setItem(scope, JSON.stringify({ source, state: validateState(next, defaults) }));
		} catch {
			/* In-memory interaction still works; render validates before evaluation. */
		}
	}
	return <Views nodes={nodes} change={change} insert={insert} />;
}

export function GenUI({ scope, source, insert, editor, onReset }: Spec & { editor?: ReactNode; onReset?: () => void }) {
	const [revision, reset] = useState(0);
	const key = `oddship.genui:1:${scope}`;
	return (
		<section className={css.block} aria-label="Interactive UI">
			<Boundary key={JSON.stringify([key, source, revision])} source={source}>
				<DataGate scope={key} source={source} insert={insert} />
			</Boundary>
			<details className={css.options}>
				<summary>{editor ? "Edit example" : "UI options"}</summary>
				{editor}
				<div className={css.tools}>
					<Button
						type="button"
						hierarchy="tertiary"
						onClick={() => {
							try {
								sessionStorage.removeItem(key);
							} catch {
								/* unavailable */
							}
							onReset?.();
							publish(key, source);
							reset((v) => v + 1);
						}}
					>
						Reset
					</Button>
					<CopyButton aria-label="Copy UI source" value={source} />
					{!editor && (
						<details>
							<summary>Source</summary>
							<pre>{source}</pre>
						</details>
					)}
				</div>
			</details>
		</section>
	);
}

export function fence(block: Block, growing = false, compact = false) {
	const { nodes } = parseBlock(block, { open: growing });
	const node = nodes[0];
	return nodes.length === 1 && node?.type === "codeBlock" && (node.language === "ui" || (compact && node.language === "genui"))
		? node
		: undefined;
}

type AnswerProps = Target & { text: string; role: "assistant" | "user"; message: string; writing?: boolean };
function Blocks({ text, role, message, scope, insert, writing }: AnswerProps) {
	const { settled, open, growing } = useMarkdownBlocks(text, { writing });
	let count = 0;
	return [...settled, ...open].map((block) => {
		const node = role === "assistant" && count < 12 ? fence(block) : undefined;
		const source = node && !node.open ? node.code : undefined;
		if (source === undefined) return <MarkdownBlock key={block.start} block={block} open={block === growing} />;
		count++;
		return (
			<GenUI key={block.start} scope={JSON.stringify([scope, message, block.start])} source={source} insert={insert} />
		);
	});
}

const noLinks = () => null;
const safeComponents = { diagram: ({ source }: { source: string }) => <pre>{source}</pre> };
export function InlineAnswer(props: AnswerProps) {
	return (
		<MarkdownRoot breaks components={safeComponents} urlTransform={noLinks}>
			<Blocks {...props} />
		</MarkdownRoot>
	);
}
