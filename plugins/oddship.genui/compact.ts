// SPDX-License-Identifier: MIT
import { arr, bool, checkValue, obj, oneOf, opt, str, type Schema, type Static } from "@earendil-works/pi-roam/v1";
import { decision, plan, research } from "./reviews.ts";
import { analysis } from "./analysis.ts";
import { media } from "./media.ts";

const title = str({ min: 1, max: 100 });
const id = str({ min: 1, max: 20 });
const description = str({ min: 1, max: 240 });
const option = str({ min: 1, max: 80 });
const question = obj({
	prompt: description,
	options: arr(option, { min: 2, max: 6 }),
	multiple: opt(bool()),
	recommendation: opt(obj({ option, reason: description })),
});
const step = obj({ id, text: description, previous: opt(description), dependsOn: opt(arr(id, { max: 5 })) });

export const decisionSchema = obj({ title, questions: arr(question, { min: 1, max: 5 }) });
export const planSchema = obj({ title, steps: arr(step, { min: 1, max: 6 }) });
export const researchSchema = obj({
	title,
	findings: arr(obj({
		claim: description,
		support: oneOf("Direct", "Inference", "Disputed", "Unknown"),
		source: str({ min: 1, max: 320 }),
		date: opt(str({ min: 1, max: 40 })),
		evidence: str({ min: 1, max: 400 }),
	}), { min: 1, max: 5 }),
});

function checked<S extends Schema>(schema: S, value: unknown): Static<S> {
	const problem = checkValue(schema, value);
	if (problem) throw Error(problem);
	return value as Static<S>;
}

// Never trust a pasted or model-edited fence. Compile only locally generated DSL.
export function readCard(source: string) {
	if (source.length > 20000) throw Error("Reduce this card to 20,000 characters.");
	const parsed = JSON.parse(source);
	if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw Error("Expected a GenUI object.");
	const { kind, ...input } = parsed;
	if (kind === "analysis") return { kind: "analysis", data: analysis(input) } as const;
	if (kind === "media") return { kind: "media", data: media(input) } as const;
	const result = kind === "decision" ? decision(checked(decisionSchema, input))
		: kind === "plan" ? plan(checked(planSchema, input))
		: kind === "research" ? research(checked(researchSchema, input)) : undefined;
	if (!result) throw Error("Unknown GenUI card kind.");
	if (!result.ok) throw Error(result.error);
	return { kind: "review", source: result.fence.slice(6, -4) } as const;
}

export function compact(kind: string, input: object): { ok: true; fence: string } | { ok: false; error: string } {
	try {
		const source = JSON.stringify({ kind, ...input }).replaceAll("\u2028", "\\u2028").replaceAll("\u2029", "\\u2029");
		readCard(source);
		return { ok: true, fence: `\`\`\`genui\n${source}\n\`\`\`` };
	} catch (error) {
		return { ok: false, error: error instanceof Error ? error.message.slice(0, 500) : "Invalid card." };
	}
}
