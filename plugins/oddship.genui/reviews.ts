// SPDX-License-Identifier: MIT
import { validateBlock } from "./author.ts";

type Question = {
	prompt: string;
	options: readonly string[];
	multiple?: boolean;
	recommendation?: { option: string; reason: string };
};
type Step = { id: string; text: string; dependsOn?: readonly string[]; previous?: string };

// Only generated indices become identifiers. All authored content is literal data.
const quote = (value: string) => JSON.stringify(value);
const invalid = (error: string) => ({ ok: false as const, error });
const clean = (s: string) => s.trim() === s && s.length > 0 && !/[\x00-\x1f\x7f\u2028\u2029]/.test(s);
const defer = ["Decide later", "Need more information"];

class Review {
	states: string[] = [];
	items: string[] = [];
	blocked: string[] = [];
	lines: string[] = [];

	check(condition: string, message: string) {
		this.blocked.push(`(${condition})`);
		this.items.push(`${condition} ? Callout(${quote(message)}, "warn") : null`);
	}

	finish(title: string, kind: string) {
		if (!clean(title) || !this.lines.length) return invalid("Provide a title and at least one item.");
		const reply = `[${[quote(`${kind}: ${title}`), ...this.lines].join(", ")}].filter(line => line != "").join("\\n")`;
		this.items.push(`blocked ? null : Button("${kind}", Send(${reply}))`);
		return validateBlock([...this.states, `blocked = ${this.blocked.join(" || ")}`,
			`Card(${quote(title)}, [\n  ${this.items.join(",\n  ")}\n])`].join("\n"));
	}
}

export function decision({ title, questions }: { title: string; questions: readonly Question[] }) {
	const review = new Review();
	for (const [i, q] of questions.entries()) {
		const options = [...q.options, ...defer];
		if (!clean(q.prompt) || q.options.length < 2 || !options.every(clean) ||
			new Set(options.map(s => s.toLowerCase())).size !== options.length)
			return invalid(`Question ${i + 1}: use a prompt and distinct, single-line options. Deferrals are automatic.`);
		const pick = `$q${i}`, note = `$note${i}`;
		const label = `${i + 1}. ${q.prompt}`;
		review.states.push(`${pick} = ${q.multiple ? "[]" : "null"}`, `${note} = ""`);
		if (i) review.items.push("Divider()");
		review.items.push(`${q.multiple ? "Checklist" : "Radio"}(${pick}, ${JSON.stringify(options)}, ${quote(label)})`);
		if (!q.multiple) review.items.push(`${pick} == null ? null : Button("Clear choice ${i + 1}", Set(${pick}, null))`);
		if (q.recommendation) {
			const { option, reason } = q.recommendation;
			if (!q.options.includes(option) || !clean(reason)) return invalid(`Question ${i + 1}: recommend an exact option with a reason.`);
			review.items.push(`KeyValue([["Suggested", ${quote(option)}], ["Why", ${quote(reason)}]])`);
		}
		review.items.push(`Input(${note}, "Other answer or note ${i + 1}")`);
		const empty = q.multiple ? `${pick}.length == 0` : `${pick} == null`;
		review.blocked.push(`(${empty} && ${note}.trim() == "")`);
		if (q.multiple) {
			const deferred = defer.map(s => `${pick}.includes(${quote(s)})`).join(" || ");
			review.check(`${pick}.length > 1 && (${deferred})`, "Choose a deferral by itself.");
		}
		const selected = q.multiple ? `${pick}.join(", ")` : pick;
		review.lines.push(`${quote(label + " ")} + (${empty} ? ${note}.trim() : ${selected} + (${note}.trim() == "" ? "" : " — " + ${note}.trim()))`);
	}
	review.items.push('blocked ? Text("Answer each question, write your own answer or defer it.") : null');
	return review.finish(title, "Decisions");
}

export function plan({ title, steps }: { title: string; steps: readonly Step[] }) {
	const review = new Review();
	const seen = new Map<string, number>();
	for (const [i, step] of steps.entries()) {
		const { id, text, previous, dependsOn = [] } = step;
		if (!/^[A-Za-z0-9_-]+$/.test(id) || seen.has(id) || !clean(text) || (previous !== undefined && !clean(previous)))
			return invalid("Use unique alphanumeric step IDs (also - or _) and nonempty single-line text.");
		if (new Set(dependsOn).size !== dependsOn.length || dependsOn.some(key => !seen.has(key)))
			return invalid(`${id}: dependsOn must list distinct earlier step IDs.`);
		const keep = `$keep${i}`, edit = `$edit${i}`, note = `$note${i}`;
		review.states.push(`${keep} = true`, `${edit} = ${quote(text)}`, `${note} = ""`);
		if (i) review.items.push("Divider()");
		review.items.push(`Toggle(${keep}, ${quote(id + ": ")} + ${edit})`);
		if (previous !== undefined && previous !== text)
			review.items.push(`Details("Compare revision", [KeyValue([["Before", ${quote(previous)}], ["Now", ${edit}]])])`);
		if (dependsOn.length) {
			const missing = dependsOn.map(key => `!$keep${seen.get(key)}`).join(" || ");
			review.check(`${keep} && (${missing})`, `${id} needs ${dependsOn.join(", ")}. Include prerequisites or exclude ${id}.`);
		}
		review.items.push(`Details("Edit or comment on ${id}", [Input(${edit}, "Step ${id}"), Input(${note}, "Comment ${id}")])`);
		review.check(`${edit}.trim() == ""`, `Add a description for ${id}.`);
		review.lines.push(`(${keep} ? "Include " : "Exclude ") + "${id}: " + ${edit}.trim() + (${note}.trim() == "" ? "" : " — " + ${note}.trim())`);
		seen.set(id, i);
	}
	return review.finish(title, "Plan feedback");
}

// A citation is displayed as supplied, never fetched or treated as verified.
type Finding = { claim: string; support: string; source: string; date?: string; evidence: string };
export function research({ title, findings }: { title: string; findings: readonly Finding[] }) {
	const review = new Review();
	const active: string[] = [];
	for (const [i, { claim, support, source, date, evidence }] of findings.entries()) {
		if (![claim, support, source, evidence].every(clean) || (date !== undefined && !clean(date)))
			return invalid(`Finding ${i + 1}: use nonempty, single-line fields.`);
		if (i) review.items.push("Divider()");
		const request = `$request${i}`, note = `$note${i}`;
		review.states.push(`${request} = "Skip"`, `${note} = ""`);
		const pairs = [[`Finding ${i + 1}`, claim], [support, evidence], ["Source", date ? `${source} · ${date}` : source]];
		review.items.push(`KeyValue(${JSON.stringify(pairs)})`,
			`Select(${request}, ["Skip", "Verify", "Challenge", "Compare", "Investigate"], "Follow-up ${i + 1}")`,
			`Input(${note}, "Comment ${i + 1}")`);
		const include = `(${request} != "Skip" || ${note}.trim() != "")`;
		active.push(include);
		review.lines.push(`(${include} ? (${request} == "Skip" ? "Comment" : ${request}) + ${quote(`: ${claim} [${source}]`)} + (${note}.trim() == "" ? "" : " — " + ${note}.trim()) : "")`);
	}
	review.blocked.push(`!(${active.join(" || ")})`);
	review.items.push('blocked ? Text("Select a follow-up or comment to include a finding.") : null');
	return review.finish(title, "Research feedback");
}
