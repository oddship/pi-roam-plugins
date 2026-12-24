// SPDX-License-Identifier: MIT
import { compile, evaluate, formatDiagnostics, initialState, type Program } from "./core/index.ts";
import { ACTIONS, FUNCTIONS } from "./core/catalog.ts";
import { collectLoads, dataKey, type LoadedData } from "./core/data.ts";
import type { UiState } from "./core/types.ts";
import { registry } from "./registry.ts";

// Count expanded references too: a short spec may reuse a large list many times.
function inspect(value: unknown, program?: Program) {
	let left = 16000,
		chars = 160000,
		nodes = 256;
	function walk(item: unknown, depth: number) {
		if (--left < 0 || depth > 64 || (typeof item === "string" && (chars -= item.length) < 0))
			throw Error("This block is too large or deeply nested.");
		if (!item || typeof item !== "object") return;
		if (program && "type" in item && item.type === "call" && "name" in item) {
			const name = String(item.name);
			if (
				!(
					Object.hasOwn(registry, name) ||
					Object.hasOwn(ACTIONS, name) ||
					Object.hasOwn(FUNCTIONS, name) ||
					program.named.has(name)
				)
			)
				throw Error(`Unsupported call: ${name}`);
		}
		if (!program && "kind" in item && item.kind === "node") {
			if (--nodes < 0) throw Error("Too many components.");
			if (!("type" in item) || typeof item.type !== "string" || !Object.hasOwn(registry, item.type))
				throw Error("Unsupported component.");
		}
		for (const val of Object.values(item)) walk(val, depth + 1);
	}
	walk(value, 0);
}

export function compileSpec(source: string) {
	const { program, diagnostics } = compile(source);
	if (!program) throw Error(formatDiagnostics(diagnostics));
	inspect([program.states, [...program.named.values()], program.roots], program);
	const requests = collectLoads(program).filter((request) => !request.raw);
	if (requests.length > 8) throw Error("Use at most eight data sources per block.");
	return { program, requests };
}
export function prepare(source: string, data = new Map<string, LoadedData>()) {
	const { program, requests } = compileSpec(source);
	for (const request of requests) if (!data.has(dataKey(request))) throw Error("Load requires pasted data.");
	const defaults = initialState(program, data);
	validateState(defaults, defaults);
	return { program, defaults };
}

// Persist only bounded data. Never allow restored JSON to impersonate a node,
// action, closure or binding, even when nested in an editable table.
export function validateValue(value: unknown, depth = 0): void {
	if (depth > 12) throw Error("State nesting limit exceeded.");
	if (
		value === null ||
		typeof value === "boolean" ||
		(typeof value === "number" && Number.isFinite(value)) ||
		(typeof value === "string" && value.length <= 4096)
	)
		return;
	if (Array.isArray(value) && value.length <= 200) {
		for (const item of value) validateValue(item, depth + 1);
		return;
	}
	if (value && typeof value === "object" && !Array.isArray(value) && Object.keys(value).length <= 100) {
		for (const [key, item] of Object.entries(value)) {
			if (
				["__proto__", "prototype", "constructor"].includes(key) ||
				key.length > 256 ||
				(key === "kind" && typeof item === "string" && ["node", "action", "function", "binding"].includes(item))
			)
				throw Error("Reserved state property.");
			validateValue(item, depth + 1);
		}
		return;
	}
	throw Error("State must contain short strings, finite numbers, booleans, lists or data records.");
}
export function validateState(state: UiState, defaults: UiState) {
	if (
		!state ||
		typeof state !== "object" ||
		Array.isArray(state) ||
		Object.keys(state).length !== Object.keys(defaults).length
	)
		throw Error("Invalid state.");
	inspect(state);
	validateValue(state);
	for (const [key, value] of Object.entries(state)) {
		const original = defaults[key];
		if (
			!Object.hasOwn(defaults, key) ||
			(original !== null &&
				(typeof original !== typeof value || Array.isArray(original) !== Array.isArray(value) || value === null))
		)
			throw Error(`$${key} needs its original state type.`);
	}
	return state;
}
export function renderTree(program: Program, state: UiState, data?: ReadonlyMap<string, LoadedData>) {
	const { roots, diagnostics } = evaluate(program, state, data);
	if (diagnostics.some((d) => d.severity === "error")) throw Error(formatDiagnostics(diagnostics));
	if (!roots.length) throw Error("No components to display.");
	inspect(roots);
	return roots;
}
