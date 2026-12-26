// SPDX-License-Identifier: MIT
import { ACTIONS, callSignature, FUNCTIONS } from "./core/catalog.ts";
import { prepare, renderTree } from "./engine.ts";
import { prompt } from "./registry.ts";

export function reference() {
	const actions = Object.entries(ACTIONS).map(([name, spec]) => callSignature(name, spec));
	return `${prompt}\nActions: ${actions.join(", ")}\nFunctions:\n${Object.values(FUNCTIONS).join("\n")}`;
}

type Validation = { ok: true; fence: string } | { ok: false; error: string };

// Validate exactly one self-contained block. Never run actions or resolve data sources.
export function validateBlock(input: string): Validation {
	const source = input.replace(/\r\n?/g, "\n");
	if (/^[\t ]*```/m.test(source) || source.includes("\0"))
		return { ok: false, error: "Provide only DSL source without Markdown fences or NUL characters." };
	try {
		const { program, defaults } = prepare(source);
		renderTree(program, defaults);
		return { ok: true, fence: `\`\`\`ui\n${source}\n\`\`\`` };
	} catch (error) {
		const message = error instanceof Error ? error.message : "Cannot evaluate this block.";
		return { ok: false, error: message.slice(0, 1500) };
	}
}
