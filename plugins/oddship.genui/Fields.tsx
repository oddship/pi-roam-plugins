// SPDX-License-Identifier: MIT
import { useEffect, useLayoutEffect, useRef, useState, type PointerEvent } from "react";
import { CheckRow, RowList } from "@earendil-works/pi-roam/v1/web";
import type { Binding, Scalar, UiNode, Value } from "./core/types.ts";
import type { ExtraProps } from "./extra.ts";
import { Button, Input, Radio } from "./ui.tsx";
import css from "./Fields.module.css";

const limit = 200;
const finite = (v: unknown): v is number => typeof v === "number" && Number.isFinite(v);
const scalar = (v: unknown): v is Scalar => v === null || finite(v) || typeof v === "string" || typeof v === "boolean";
const display = (v: Scalar) => (v === null ? "None" : v === "" ? "(empty)" : String(v));
const clamp = (n: number, low: number, high: number) => Math.max(low, Math.min(n, high));

type Field = { label: string; value: Value; set: (v: Value) => void; p: UiNode["props"] };

function Stepper({ label, value, set, p }: Field) {
	const low = finite(p.min) ? p.min : -Infinity;
	const high = finite(p.max) ? Math.max(low, p.max) : Infinity;
	const step = finite(p.step) && p.step > 0 ? p.step : 1;
	const n = clamp(finite(value) ? value : 0, low, high);
	const move = (count: number) => {
		const raw = n + count * step;
		const rounded = Number(raw.toPrecision(15));
		const next = clamp(Math.abs(raw - rounded) < step / 100 ? rounded : raw, low, high);
		if (!finite(next) || next === n) return false;
		set(next);
		return true;
	};
	const latestMove = useRef(move);
	const hold = useRef<number | undefined>(undefined);
	const repeated = useRef(false);
	function release() {
		window.clearTimeout(hold.current);
		hold.current = undefined;
	}
	useLayoutEffect(() => {
		latestMove.current = move;
	});
	useEffect(() => {
		window.addEventListener("blur", release);
		return () => {
			release();
			window.removeEventListener("blur", release);
		};
	}, []);
	const stepButton = (direction: number) => ({
		onPointerDown(e: PointerEvent<HTMLElement>) {
			if (e.button !== 0 || !e.isPrimary) return;
			release();
			repeated.current = false;
			e.currentTarget.setPointerCapture(e.pointerId);
			const repeat = () => {
				repeated.current = true;
				if (!latestMove.current(direction)) return;
				hold.current = window.setTimeout(repeat, 110);
			};
			hold.current = window.setTimeout(repeat, 450);
		},
		onPointerUp: release,
		onPointerCancel: release,
		onLostPointerCapture: release,
		onBlur: release,
		onClick(e: { detail: number }) {
			if (!repeated.current || e.detail === 0) move(direction);
			repeated.current = false;
		},
	});
	const actions = new Map([
		["ArrowDown", -1],
		["ArrowLeft", -1],
		["ArrowUp", 1],
		["ArrowRight", 1],
		["PageUp", 10],
		["PageDown", -10],
		["Home", -Infinity],
		["End", Infinity],
	]);
	return (
		<div
			className={css.stepper}
			role="group"
			aria-label={label}
			onKeyDown={(e) => {
				const count = actions.get(e.key);
				if (count !== undefined) {
					e.preventDefault();
					move(count);
				}
			}}
		>
			<Button hierarchy="tertiary" disabled={n <= low} aria-label="Decrease" {...stepButton(-1)}>
				−
			</Button>
			<span
				className={css.count}
				role="spinbutton"
				tabIndex={0}
				aria-label={label}
				aria-valuenow={n}
				aria-valuemin={finite(low) ? low : undefined}
				aria-valuemax={finite(high) ? high : undefined}
			>
				{n}
			</span>
			<Button hierarchy="tertiary" disabled={n >= high} aria-label="Increase" {...stepButton(1)}>
				+
			</Button>
		</div>
	);
}

function Options({ label, value, set, p, multiple }: Field & { multiple: boolean }) {
	if (!Array.isArray(p.options) || p.options.length > limit) return <span>Expected up to {limit} options.</span>;
	const choices: { item: Scalar; detail: string }[] = [];
	for (const entry of p.options) {
		if (scalar(entry)) choices.push({ item: entry, detail: "" });
		else if (!multiple && entry && typeof entry === "object" && scalar(entry.value)) {
			choices.push({
				item: entry.value,
				detail: scalar(entry.detail) && entry.detail != null ? String(entry.detail) : "",
			});
		}
	}
	if (!choices.length) return <span>No options</span>;
	if (!multiple && value !== null && !choices.some((c) => c.item === value))
		throw Error(`${label}: value is no longer available`);
	if (!multiple)
		return (
			<Radio.Group
				aria-label={label}
				value={String(choices.findIndex((c) => c.item === value))}
				onValueChange={(key) => {
					const choice = choices[Number(key)];
					if (choice) set(choice.item);
				}}
			>
				{choices.map(({ item, detail }, i) => (
					<label key={i} className={css.option}>
						<Radio.Root disabled={value !== null && typeof item !== typeof value} value={String(i)}>
							<Radio.Indicator />
						</Radio.Root>
						<span>
							{display(item)}
							{detail && <span className={css.detail}>{detail}</span>}
						</span>
					</label>
				))}
			</Radio.Group>
		);
	if (!Array.isArray(value) || value.length > limit) return <span>Expected a list of up to {limit} items.</span>;
	const selected = new Set<Value>(value);
	const available = new Set<Value>(choices.map((c) => c.item));
	return (
		<div role="group" aria-label={label}>
			<RowList>
				{choices.map(({ item }, i) => (
					<CheckRow
						key={i}
						label={display(item)}
						checked={selected.has(item)}
						disabled={value.length >= limit && !selected.has(item)}
						onChange={(on) => {
							if (!on) set(value.filter((v) => v !== item));
							else
								set([
									...Array.from(available).filter((v) => selected.has(v) || v === item),
									...value.filter((v) => !available.has(v)),
								]);
						}}
					/>
				))}
			</RowList>
		</div>
	);
}

function ListEditor({ label, value, set, p }: Field) {
	const input = useRef<HTMLInputElement>(null);
	const [draft, write] = useState("");
	const [editing, edit] = useState<{ index: number; original: string } | null>(null);
	if (!Array.isArray(value) || value.length > limit || !value.every((v) => typeof v === "string" && v.length <= 4096))
		return <span>Expected up to {limit} short text items.</span>;
	const items: string[] = value;
	const index = editing && items[editing.index] === editing.original ? editing.index : -1;
	const text = draft.trim();
	const duplicate = items.some((v, i) => i !== index && v.trim() === text);
	const full = index < 0 && items.length >= limit;
	function reset() {
		edit(null);
		write("");
		input.current?.focus();
	}
	function submit() {
		if (!text || duplicate || full) return;
		set(index < 0 ? [...items, text] : items.map((v, i) => (i === index ? text : v)));
		reset();
	}
	return (
		<div className={css.field} role="group" aria-label={label}>
			{items.map((v, i) => (
				<div key={i} className={css.item}>
					<span className={css.grow}>{v || "(empty)"}</span>
					<Button
						hierarchy="tertiary"
						aria-label={`Edit ${v}`}
						onClick={() => {
							edit({ index: i, original: v });
							write(v);
							input.current?.focus();
						}}
					>
						Edit
					</Button>
					<Button
						hierarchy="tertiary"
						aria-label={`Remove ${v}`}
						onClick={() => {
							set(items.filter((_, j) => j !== i));
							reset();
						}}
					>
						Remove
					</Button>
				</div>
			))}
			<div className={css.line}>
				<div className={css.grow}>
					<Input
						ref={input}
						value={draft}
						onValueChange={write}
						autoComplete="off"
						maxLength={4096}
						placeholder={typeof p.placeholder === "string" ? p.placeholder : "Add an item"}
						aria-label={index < 0 ? label : `Edit ${items[index]}`}
						onKeyDown={(e) => {
							if (e.nativeEvent.isComposing) return;
							if (e.key === "Enter") {
								e.preventDefault();
								submit();
							}
							if (e.key === "Escape") {
								e.stopPropagation();
								reset();
							}
						}}
					/>
				</div>
				<Button disabled={!text || duplicate || full} onClick={submit}>
					{index < 0 ? "Add" : "Save"}
				</Button>
				{index >= 0 && (
					<Button hierarchy="tertiary" onClick={reset}>
						Cancel
					</Button>
				)}
			</div>
			{(duplicate || full) && <span role="status">{full ? "List is full" : "Already listed"}</span>}
		</div>
	);
}

function Rating({ label, value, set, p }: Field) {
	const points = "10,1 13,7 19,8 14.5,12 16,19 10,15.5 4,19 5.5,12 1,8 7,7";
	const [hover, preview] = useState<number | null>(null);
	const max = finite(p.max) ? clamp(Math.round(p.max), 1, 10) : 5;
	const n = clamp(finite(value) ? value : 0, 0, max);
	return (
		<div className={css.rating}>
			<div className={css.caption}>
				<span>{label}</span>
				<span className={css.detail}>
					{n} / {max}
				</span>
			</div>
			<div
				className={css.stars}
				role="radiogroup"
				aria-label={label}
				onPointerLeave={() => preview(null)}
				onKeyDown={(e) => {
					const direction = ["ArrowRight", "ArrowUp"].includes(e.key)
						? 1
						: ["ArrowLeft", "ArrowDown"].includes(e.key)
							? -1
							: 0;
					if (!direction) return;
					e.preventDefault();
					preview(null);
					const next = clamp(Math.round(n) + direction, 0, max);
					set(next);
					e.currentTarget.querySelectorAll<HTMLElement>('[role="radio"]')[Math.max(0, next - 1)]?.focus();
				}}
			>
				{Array.from({ length: Math.ceil(max / 5) }, (_, group) => (
					<span className={css.cluster} key={group}>
						{Array.from({ length: Math.min(max - group * 5, 5) }, (_, j) => {
							const i = group * 5 + j;
							const star = i + 1;
							const fill = clamp((hover ?? n) - i, 0, 1);
							return (
								<Button
									key={star}
									hierarchy="tertiary"
									role="radio"
									aria-checked={star === n}
									aria-label={`${star} ${star === 1 ? "star" : "stars"}`}
									tabIndex={star === Math.max(1, Math.round(n)) ? 0 : -1}
									onPointerEnter={(e) => {
										if (e.pointerType === "mouse") preview(star);
									}}
									onClick={() => {
										preview(null);
										set(star === n ? 0 : star);
									}}
								>
									<svg aria-hidden="true" width="18" height="18" viewBox="0 0 20 20">
										<polygon points={points} stroke="currentColor" fill="none" />
										<svg width={fill * 20} height="20" overflow="hidden">
											<polygon points={points} fill="currentColor" />
										</svg>
									</svg>
								</Button>
							);
						})}
					</span>
				))}
			</div>
		</div>
	);
}

function Clock({ duration, label }: { duration: number | null; label: string }) {
	const [elapsed, show] = useState(0);
	const [origin, start] = useState<number | null>(null);
	const running = origin !== null;
	const done = duration !== null && elapsed >= duration;
	useEffect(() => {
		if (origin === null) return;
		const refresh = () => {
			const delta = Math.max(0, Date.now() - origin);
			show(delta);
			if (duration !== null && delta >= duration) start(null);
		};
		const timer = window.setInterval(refresh, 250);
		document.addEventListener("visibilitychange", refresh);
		return () => {
			window.clearInterval(timer);
			document.removeEventListener("visibilitychange", refresh);
		};
	}, [origin, duration]);
	const seconds = duration === null ? Math.floor(elapsed / 1000) : Math.max(0, Math.ceil((duration - elapsed) / 1000));
	const parts = [Math.floor(seconds / 60) % 60, seconds % 60];
	if (seconds >= 3600 || (duration ?? 0) >= 3600000) parts.unshift(Math.floor(seconds / 3600));
	return (
		<div className={css.field} role="group" aria-label={label}>
			<span className={css.detail}>{label}</span>
			<div className={css.caption}>
				{done ? (
					<strong className={css.time} role="status">
						Done
					</strong>
				) : (
					<strong role="timer" className={css.time}>
						{parts.map((t) => String(t).padStart(2, "0")).join(":")}
					</strong>
				)}

				<div className={css.line}>
					{!done && (
						<Button
							hierarchy="primary"
							onClick={() => {
								if (origin === null) start(Date.now() - elapsed);
								else {
									show(Math.max(0, Date.now() - origin));
									start(null);
								}
							}}
						>
							{running ? "Pause" : elapsed ? "Resume" : "Start"}
						</Button>
					)}
					<Button
						hierarchy="tertiary"
						disabled={!running && !elapsed}
						onClick={() => {
							start(null);
							show(0);
						}}
					>
						Reset
					</Button>
				</div>
			</div>
			{duration !== null && <progress aria-label={label} max={duration} value={Math.min(elapsed, duration)} />}
		</div>
	);
}

export function Fields({ node, controls }: ExtraProps) {
	const p = node.props;
	const caption = typeof p.label === "string" ? p.label : "";
	if (node.type === "Timer") {
		const seconds = p.seconds;
		if (seconds != null && (!finite(seconds) || seconds <= 0 || seconds > Number.MAX_SAFE_INTEGER / 1000))
			return <span>Expected a positive duration in seconds.</span>;
		const duration = seconds == null ? null : Math.ceil(seconds * 1000);
		return (
			<Clock
				key={duration ?? "watch"}
				duration={duration}
				label={caption || (duration === null ? "Stopwatch" : "Countdown")}
			/>
		);
	}
	const binding = p.value as Binding;
	if (binding?.kind !== "binding" || typeof binding.name !== "string") return <span>Expected a state binding.</span>;
	const { name, value } = binding;
	const label = caption || name;
	const set = (v: Value) => controls.change({ [name]: v });
	const field = { p, label, value, set };
	if (
		node.type === "Stepper" &&
		(!finite(value) ||
			(finite(p.min) && value < p.min) ||
			(finite(p.max) && value > p.max) ||
			(finite(p.step) && p.step <= 0))
	)
		throw Error(`${label}: invalid step or value outside range`);
	if (
		node.type === "Rating" &&
		(!finite(value) ||
			value < 0 ||
			value > (finite(p.max) ? p.max : 5) ||
			(finite(p.max) && (!Number.isInteger(p.max) || p.max < 1 || p.max > 10)))
	)
		throw Error(`${label}: invalid rating`);
	if (node.type === "DateInput") {
		const iso = typeof value === "string" && /^\d{4}-\d\d-\d\d$/.test(value) ? value : "";
		return (
			<label className={css.field}>
				{label}
				{/* // ui-audit: control — Elanor Input only supports text types, not the native calendar picker. */}
				<input
					className={css.date}
					type="date"
					min="0001-01-01"
					max="9999-12-31"
					value={iso}
					onChange={(e) => {
						if (e.currentTarget.validity.valid) set(e.currentTarget.value);
					}}
				/>
			</label>
		);
	}
	if (node.type === "Rating") return <Rating key={name} {...field} />;
	return (
		<div key={name} className={node.type === "Stepper" ? css.caption : css.field}>
			<span>{label}</span>
			{node.type === "Stepper" && <Stepper {...field} />}

			{node.type === "ListEditor" && <ListEditor {...field} />}
			{(node.type === "Radio" || node.type === "Checklist") && (
				<Options {...field} multiple={node.type === "Checklist"} />
			)}
		</div>
	);
}
