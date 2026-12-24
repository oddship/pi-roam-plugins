// SPDX-License-Identifier: MIT
import { type RefObject, type ReactNode, useEffect, useRef, useState } from "react";
import type { ExtraProps } from "./extra.ts";
import type { Binding, UiState, Value } from "./core/types.ts";
import { Button, CopyButton, Input, Switch } from "./ui.tsx";
import { Local, Picture } from "./Media.tsx";
import css from "./Study.module.css";

type Controls = ExtraProps["controls"];
type Item = string | boolean | number;
function scalar(v: unknown): v is Item {
	return typeof v === "string" || typeof v === "boolean" || Number.isFinite(v);
}
function text(v: unknown) {
	return scalar(v) ? String(v).slice(0, 4096) : "";
}
function row(v: Value | undefined): UiState {
	if (!v || typeof v !== "object" || Array.isArray(v)) return {};
	if ("kind" in v && typeof v.kind === "string" && ["node", "binding", "action", "function"].includes(v.kind))
		return {};
	return v as UiState;
}
function list(v: Value | undefined, limit = 100): readonly Value[] {
	return Array.isArray(v) && v.length <= limit ? v : [];
}
function binding(v: Value | undefined) {
	if (v && typeof v === "object" && "kind" in v && v.kind === "binding" && typeof v.name === "string")
		return v as Binding;
	return undefined;
}

function question(v: Value) {
	const { q, options, answer, why } = row(v);
	const choices = list(options, 24).map(text);
	if (!text(q).trim() || choices.length < 2 || choices.some((s) => !s.trim())) return [];
	let index = typeof answer === "number" ? answer : -1;
	if (typeof answer === "string") {
		index = choices.indexOf(answer);
		if (index < 0) index = choices.findIndex((c) => c.trim().toLowerCase() === answer.trim().toLowerCase());
	}
	return Number.isInteger(index) && choices[index] !== undefined
		? [{ q: text(q), choices, index, why: text(why) }]
		: [];
}

function Quiz({ questions }: { questions: ReturnType<typeof question> }) {
	const [at, move] = useState(0);
	const [answers, setAnswers] = useState<number[]>([]);
	const root = useRef<HTMLDivElement>(null);
	const current = questions[at];
	const pick = answers[at];
	function go(n: number) {
		move(n);
		root.current?.focus({ preventScroll: true });
	}
	return (
		<div className={css.flow} role="group" ref={root} tabIndex={-1} aria-label="Quiz">
			{current ? (
				<>
					<div aria-live="polite">
						<small>
							Question {at + 1} of {questions.length}
						</small>
						<div>
							<strong>{current.q}</strong>
						</div>
					</div>
					{current.choices.map((choice, i) => (
						<Button
							key={i}
							className={css.tile}
							data-result={
								pick === undefined ? undefined : i === current.index ? "correct" : pick === i ? "incorrect" : undefined
							}
							disabled={pick !== undefined}
							focusableWhenDisabled
							aria-pressed={pick === i}
							onClick={() => {
								if (pick === undefined) setAnswers([...answers, i]);
							}}
						>
							<span>
								{choice}
								{pick !== undefined && i === current.index && (
									<small>✓ Correct answer{pick === i && " · Your pick"}</small>
								)}
								{pick === i && i !== current.index && <small>✕ Your pick</small>}
							</span>
						</Button>
					))}
					<div role="status">
						{pick !== undefined && (
							<>
								<strong>{pick === current.index ? "Correct" : "Incorrect"}</strong> {current.why}
							</>
						)}
					</div>
				</>
			) : (
				<div aria-live="polite">
					<strong>
						{questions.filter((q, i) => q.index === answers[i]).length} of {questions.length} correct
					</strong>
					<ol>
						{questions.map((q, i) => (
							<li key={i}>
								{q.q} — {answers[i] === q.index ? "Correct" : `Incorrect · ${q.choices[q.index]}`}
							</li>
						))}
					</ol>
				</div>
			)}
			<div className={css.actions}>
				<Button disabled={!at} onClick={() => go(at - 1)}>
					Back
				</Button>
				{current ? (
					<Button hierarchy="primary" disabled={pick === undefined} onClick={() => go(at + 1)}>
						{at + 1 === questions.length ? "See score" : "Next"}
					</Button>
				) : (
					<Button
						onClick={() => {
							setAnswers([]);
							go(0);
						}}
					>
						Retry
					</Button>
				)}
			</div>
		</div>
	);
}

type Page = { title: string; body: string; code: string; language: string };
// A deliberately small inline vocabulary: all other markup stays inert text.
function inline(body: string) {
	return body.split(/(`[^`\n]+`|\*\*[^*\n]+\*\*)/g).map((part, i) => {
		if (!(i % 2)) return part;
		return part.startsWith("`") ? (
			<code key={i}>{part.slice(1, -1)}</code>
		) : (
			<strong key={i}>{part.slice(2, -2)}</strong>
		);
	});
}
function Step({ page, index, render }: { page: Page; index: number; render: ExtraProps["render"] }) {
	return (
		<section className={css.flow}>
			<strong>
				{page.title ? (
					<>
						{index + 1}. {inline(page.title)}
					</>
				) : (
					`Step ${index + 1}`
				)}
			</strong>
			{page.body && <div className={css.prose}>{inline(page.body)}</div>}
			{page.code &&
				render([
					{ kind: "node", type: "Code", key: `step-${index}`, props: { code: page.code, language: page.language } },
				])}
		</section>
	);
}
function Deck({ pages, flash, render }: { pages: Page[]; flash: boolean; render: ExtraProps["render"] }) {
	const [order, reorder] = useState(() => pages.map((_, i) => i));
	const [at, move] = useState(0);
	const [back, flip] = useState(false);
	const [all, expand] = useState(false);
	const root = useRef<HTMLDivElement>(null);
	const page = pages[order[at]!]!;
	const last = at === pages.length - 1;
	function go(n: number) {
		if (n < 0 || n >= pages.length) return;
		move(n);
		flip(false);
		root.current?.focus({ preventScroll: true });
	}
	function shuffle() {
		const next = [...order];
		for (let i = next.length - 1; i > 0; i--) {
			const j = Math.floor(Math.random() * (i + 1));
			[next[i], next[j]] = [next[j]!, next[i]!];
		}
		if (next.every((n, i) => order[i] === n)) next.push(next.shift()!);
		reorder(next);
		go(0);
	}
	return (
		<div
			className={css.flow}
			role="group"
			aria-label={flash ? "Flashcards" : "Walkthrough"}
			ref={root}
			tabIndex={-1}
			onKeyDown={(e) => {
				if (e.currentTarget !== e.target && !(e.target instanceof HTMLButtonElement)) return;
				if (all || e.altKey || e.ctrlKey || e.metaKey || !["ArrowLeft", "ArrowRight"].includes(e.key)) return;
				e.preventDefault();
				go(at + (e.key === "ArrowLeft" ? -1 : 1));
			}}
		>
			<div className={css.actions}>
				<small>{all ? `${pages.length} steps` : `${flash ? "Card" : "Step"} ${at + 1} of ${pages.length}`}</small>
				{pages.length > 1 &&
					(flash ? (
						<Button hierarchy="tertiary" onClick={shuffle}>
							Shuffle
						</Button>
					) : (
						<Button hierarchy="tertiary" onClick={() => expand(!all)}>
							{all ? "One at a time" : "Show all"}
						</Button>
					))}
			</div>
			{!all && pages.length > 1 && <progress aria-label="Position" max={pages.length} value={at + 1} />}
			<div aria-live="polite" className={css.flow}>
				{flash ? (
					<Button className={css.face} onClick={() => flip(!back)} aria-pressed={back}>
						<span>
							<strong>{back ? page.body || "(blank)" : page.title}</strong>
							<small>{back ? "Show front" : "Flip card"}</small>
						</span>
					</Button>
				) : all ? (
					pages.map((p, i) => <Step key={i} page={p} index={i} render={render} />)
				) : (
					<Step page={page} index={at} render={render} />
				)}
			</div>
			{!all && pages.length > 1 && (
				<div className={css.actions}>
					<Button disabled={!at} onClick={() => go(at - 1)}>
						{flash ? "Previous" : "Back"}
					</Button>
					<Button hierarchy="primary" disabled={flash && last} onClick={() => go(last ? 0 : at + 1)}>
						{last && !flash ? "Start over" : "Next"}
					</Button>
				</div>
			)}
		</div>
	);
}

function FollowUps({ prompts, controls }: { prompts: string[]; controls: Controls }) {
	const [selected, select] = useState("");
	return (
		<div role="group" aria-label="Suggested follow-ups" className={css.flow}>
			{prompts.map((s) => (
				<Button
					hierarchy="tertiary"
					className={css.prompt}
					key={s}
					aria-pressed={s === selected}
					onClick={() => select(selected === s ? "" : s)}
				>
					<span>{s}</span>
					<span aria-hidden="true">{s === selected ? "✓" : "→"}</span>
				</Button>
			))}
			{selected && prompts.includes(selected) && (
				<div className={css.actions}>
					{controls.insert && <Button onClick={() => controls.insert?.(selected)}>Insert into draft</Button>}
					<CopyButton density="compact" value={selected}>
						Copy question
					</CopyButton>
				</div>
			)}
		</div>
	);
}

const symbols = new Map([
	["Map", "⌖"],
	["Sun", "☀"],
	["Droplet", "◊"],
	["UserRoundPlus", "＋"],
	["ArrowReloadHorizontal", "↻"],
	["Search", "⚲"],
	["Workflow", "⇢"],
]);
// Keep the selected pixels in Local, and only paint the sibling selection button.
function PaintPreview({ data, target }: { data: ImageData | null; target: RefObject<HTMLCanvasElement | null> }) {
	useEffect(() => {
		const canvas = target.current;
		if (!canvas) return;
		canvas.width = data?.width ?? 0;
		canvas.height = data?.height ?? 0;
		if (data) canvas.getContext("2d")?.putImageData(data, 0, 0);
	}, [data, target]);
	return null;
}
function Option({
	image,
	title,
	pressed,
	disabled,
	choose,
	children,
}: {
	image: string;
	title: string;
	pressed: boolean;
	disabled: boolean;
	choose: () => void;
	children: ReactNode;
}) {
	const artwork = /^art:(harbor|peaks|grove|dusk|dawn)$/.test(image) ? image.slice(4) : null;
	const target = useRef<HTMLCanvasElement>(null);
	return (
		<div className={css.flow}>
			<Button className={css.tile} disabled={disabled} aria-pressed={pressed} onClick={choose}>
				<span>
					{artwork ? (
						<Picture id={artwork} alt={title} />
					) : (
						image && <canvas className={css.preview} aria-hidden="true" ref={target} />
					)}
					{children}
				</span>
			</Button>
			{image && !artwork && (
				<details>
					<summary>Local image for {title}</summary>
					<small>
						Reference only · <bdi>{image}</bdi>
					</small>
					<Local>{(data) => <PaintPreview data={data} target={target} />}</Local>
				</details>
			)}
		</div>
	);
}
function Options({ items, field, controls }: { items: readonly Value[]; field: Binding; controls: Controls }) {
	const choices = items.flatMap((item) => {
		const r = row(item);
		const value = scalar(item) ? item : scalar(r.value) ? r.value : text(r.title);
		if (typeof value === "string" && (!value.trim() || value.length > 4096)) return [];
		return [
			{
				value,
				title: text(r.title) || text(value),
				detail: text(r.detail),
				image: text(r.image).trim(),
				icon: text(r.icon),
			},
		];
	});
	const multi = Array.isArray(field.value);
	const selected = multi ? list(field.value) : [field.value];
	if (multi && Array.isArray(field.value) && field.value.length > 100) return <>Too many selections.</>;
	function pick(item: Item) {
		let next: Value = item;
		if (multi) {
			const ordered = [...new Set<Value>(choices.map((c) => c.value))];
			next = selected.includes(item)
				? selected.filter((v) => v !== item)
				: [
						...ordered.filter((v) => item === v || selected.includes(v)),
						...selected.filter((v) => !ordered.includes(v)),
					];
		}
		controls.change({ [field.name]: next });
	}
	return (
		<>
			{multi && <small>Choose any</small>}
			<div className={css.tiles}>
				{choices.map((c, i) => (
					<Option
						key={JSON.stringify([field.name, i, c.value, c.image])}
						image={c.image}
						title={c.title}
						disabled={multi && selected.length >= 100 && !selected.includes(c.value)}
						pressed={selected.includes(c.value)}
						choose={() => pick(c.value)}
					>
						<span className={css.choice}>
							<span>
								<strong>
									{c.icon && `${symbols.get(c.icon) ?? c.icon} `}
									{c.title}
								</strong>
								{c.detail && <small>{c.detail}</small>}
							</span>
							{selected.includes(c.value) && <strong aria-hidden="true">✓</strong>}
						</span>
					</Option>
				))}
				{!choices.length && "No available options."}
			</div>
		</>
	);
}

// Only literal color syntax, never a style declaration, URL, variable or nested function.
function color(s: string) {
	if (
		s.length > 100 ||
		!/^(?:#[a-f\d]{3,8}|[a-z]+|(?:rgba?|hsla?|hwb|oklch|oklab|lab|lch)\([\d+.,% /a-z-]+\))$/i.test(s)
	)
		return false;
	if (/^(inherit|initial|unset|revert|currentcolor)$/i.test(s)) return false;
	return typeof CSS !== "undefined" && CSS.supports("color", s);
}
function Palette({ items, field, controls }: { items: readonly Value[]; field?: Binding; controls: Controls }) {
	if (!items.length) return <>Expected 1–100 colours.</>;
	return (
		<div className={css.tiles}>
			{items.map((v, i) => {
				const value = text(typeof v === "string" ? v : row(v).value).trim();
				if (!color(value)) return <small key={i}>Unsupported colour: {value || "(empty)"}</small>;
				const selected = text(field?.value).trim().toLowerCase() === value.toLowerCase();
				const swatch = (
					<span className={css.chip}>
						{/* ui-audit: inline — literal swatch data has no fixed theme colour */}
						<span className={css.paint} style={{ backgroundColor: value }} />
						<span>
							<strong>
								{selected && "✓ "}
								{text(row(v).name) || value}
							</strong>
							{text(row(v).name) && <small>{value}</small>}
						</span>
					</span>
				);
				return field ? (
					<Button
						className={css.tile}
						aria-pressed={selected}
						key={i}
						onClick={() => controls.change({ [field.name]: value })}
					>
						{swatch}
					</Button>
				) : (
					<div key={i} className={css.swatch}>
						{swatch}
						<CopyButton density="compact" aria-label={`Copy ${value}`} value={value} />
					</div>
				);
			})}
		</div>
	);
}

function NumberCell({ label, value, save }: { label: string; value: string; save: (n: Value) => void }) {
	const [draft, edit] = useState<{ raw: string; committed: string; invalid: boolean }>();
	const current = draft?.committed === value ? draft : undefined;
	return (
		<Input
			aria-label={label}
			aria-invalid={!!current?.invalid}
			value={current?.raw ?? value}
			maxLength={64}
			inputMode="decimal"
			autoComplete="off"
			onBlur={() => edit(undefined)}
			onValueChange={(raw) => {
				const compact = raw.replace(/[\s']/g, "");
				const normalized = /^[+-]?[1-9]\d{0,2}(,\d{3})+(\.\d+)?$/.test(compact)
					? compact.replaceAll(",", "")
					: compact.replace(",", ".");
				if (
					normalized &&
					(!/^[+-]?(?:\d+\.)?\d+$|^[+-]?\.\d+$/.test(normalized) || !Number.isFinite(Number(normalized)))
				) {
					edit({ raw, committed: value, invalid: true });
					return;
				}
				const n = normalized ? Number(normalized) : null;
				edit({ raw, committed: text(n), invalid: false });
				save(n);
			}}
		/>
	);
}

function Table({ field, columns, controls }: { field: Binding; columns: readonly Value[]; controls: Controls }) {
	const rows = list(field.value);
	const root = useRef<HTMLDivElement>(null);
	if (!Array.isArray(field.value) || rows.length !== field.value.length || rows.some((v) => v !== row(v)))
		return <>Expected up to 100 row objects.</>;
	const keys = new Set<string>();
	const cols = columns.flatMap((v) => {
		const spec = row(v);
		const key = text(scalar(v) ? v : spec.key).trim();
		if (!key || key.length > 100 || key in Object.prototype || key === "prototype" || keys.has(key)) return [];
		keys.add(key);
		const sample = rows.map((r) => row(r)[key]).find((x) => x != null);
		const inferred = typeof sample === "boolean" || typeof sample === "number" ? typeof sample : "text";
		return [
			{ key, label: text(spec.label) || key[0]!.toUpperCase() + key.slice(1), type: text(spec.type) || inferred },
		];
	});
	if (!cols.length) return <>Expected 1–12 columns.</>;
	const change = (next: readonly Value[]) => controls.change({ [field.name]: next });
	function focus(selector: string) {
		requestAnimationFrame(() => root.current?.querySelector<HTMLElement>(selector)?.focus());
	}
	return (
		<div className={css.table} ref={root}>
			{!rows.length && "No rows yet"}
			{rows.map((r, i) => (
				<div key={i} role="group" aria-label={`Row ${i + 1}`} className={css.line} data-row={i}>
					{cols.map(({ key, label, type }) => {
						const value = row(r)[key];
						const save = (v: Value) => change(rows.map((old, j) => (j === i ? { ...row(old), [key]: v } : old)));
						const name = `${label}, row ${i + 1}`;
						return (
							<div key={key} className={css.cell}>
								<small>{label}</small>
								{type === "boolean" ? (
									<Switch.Root aria-label={name} checked={value === true} onCheckedChange={save}>
										<Switch.Thumb />
									</Switch.Root>
								) : type === "number" ? (
									<NumberCell label={name} value={text(value)} save={save} />
								) : (
									<Input
										aria-label={name}
										value={text(value)}
										maxLength={4096}
										autoComplete="off"
										onValueChange={save}
									/>
								)}
							</div>
						);
					})}
					<Button
						hierarchy="tertiary"
						data-remove=""
						aria-label={`Remove row ${i + 1}`}
						onClick={() => {
							change(rows.filter((_, j) => j !== i));
							focus(i < rows.length - 1 ? `[data-row="${i}"] [data-remove]` : "[data-add]");
						}}
					>
						Remove
					</Button>
				</div>
			))}
			<Button
				data-add=""
				disabled={rows.length >= 100}
				onClick={() => {
					change([
						...rows,
						Object.fromEntries(
							cols.map((c) => [c.key, c.type === "boolean" ? false : c.type === "number" ? null : ""]),
						),
					]);
					focus(`[data-row="${rows.length}"] :is(input,button)`);
				}}
			>
				Add row
			</Button>
		</div>
	);
}

export function Study({ node, controls, render }: ExtraProps) {
	const p = node.props;
	const field = binding(p.value);
	const label = text(p.label);
	if (node.type === "Quiz") {
		const items = list(p.questions);
		const questions = items.flatMap(question);
		return questions.length ? (
			<>
				{items.length > questions.length && <small>Skipped {items.length - questions.length} invalid questions.</small>}
				<Quiz key={JSON.stringify(questions)} questions={questions} />
			</>
		) : (
			<>No valid questions (limit 100).</>
		);
	}
	if (node.type === "Flashcards" || node.type === "Walkthrough") {
		const flash = node.type === "Flashcards";
		const items = list(flash ? p.cards : p.steps);
		const pages = items
			.map((item) => {
				const r = row(item);
				const body = typeof item === "string" || typeof item === "number" ? item : (r.body ?? r.text);
				return {
					title: text(flash ? r.front : r.title).trim(),
					body: text(flash ? r.back : body).trim(),
					code: flash ? "" : typeof r.code === "string" ? r.code.trimEnd() : text(r.code),
					language: text(r.language).trim(),
				};
			})
			.filter((r) => r.title || (!flash && (r.body || r.code.trim())));
		return pages.length ? (
			<>
				<Deck key={node.type + JSON.stringify(pages)} pages={pages} flash={flash} render={render} />
				{items.length > pages.length && (
					<small>
						Skipped {items.length - pages.length} invalid {flash ? "cards" : "steps"}.
					</small>
				)}
			</>
		) : (
			<>No valid {flash ? "cards" : "steps"} (limit 100).</>
		);
	}
	if (node.type === "FollowUps") {
		const prompts = [
			...new Set(
				list(p.prompts)
					.filter((v) => (typeof v === "string" && v.length <= 4096) || typeof v === "number")
					.map((v) => text(v).trim())
					.filter(Boolean),
			),
		];
		return prompts.length ? <FollowUps prompts={prompts} controls={controls} /> : <>No suggestions.</>;
	}
	return (
		<div role="group" aria-label={label || field?.name || node.type} className={css.flow}>
			{label && <strong>{label}</strong>}
			{node.type === "Swatches" ? (
				<Palette items={list(p.colors)} field={field} controls={controls} />
			) : !field ? (
				"A state binding is required."
			) : node.type === "OptionCards" ? (
				<Options items={list(p.options)} field={field} controls={controls} />
			) : (
				<Table field={field} columns={list(p.columns, 12)} controls={controls} />
			)}
		</div>
	);
}
