// SPDX-License-Identifier: MIT
import { agentKind, agentTool, defineFacet, lit, obj, str, union } from "@earendil-works/pi-roam/v1";
import { defineExtension, section } from "@earendil-works/pi-roam/v1/worker";
import { answered, defineTool, HarnessPlugins } from "@earendil-works/pi-roam/v1/worker/harness";
import { reference, validateBlock } from "./author.ts";
import { compact, decisionSchema, planSchema, researchSchema } from "./compact.ts";
import { analysisSchema } from "./analysis-schema.ts";
import { mediaSchema } from "./media-schema.ts";
import { LIMITS } from "./core/catalog.ts";
import { genuiPlugin } from "./plugin.ts";

const result = union([obj({ ok: lit(true), fence: str() }), obj({ ok: lit(false), error: str() })]);
const guidance = `In answers to people, use GenUI when changing an input, exploring data or filling a form helps. Prefer prose for simple answers; respect plain-text requests. Skip background and agent messages.
Inspect api("oddship__genui"). Use reference for DSL signatures and an example. Declare $state first, e.g. $n = 2 then on separate lines Stepper($n, 1, 10) and Metric("Total", fmt(5 * $n)). Use shareable inline data only, never secrets, HTML or JavaScript. Form and Send offer drafts, not submission or approval.
For independent choices use oddship__genui__decision; for implementation plan feedback use oddship__genui__plan. Use research for reviewing cited findings, analysis for interactive money tables and media for requested images or video. Use separate genui fences in the same answer to combine feedback. These tools return compact JSON fences; never translate them to DSL. No reply grants permission. For custom DSL call oddship__genui__validate with unfenced source. On success copy the returned fence verbatim at top level after a readable summary. Fix errors or fall back to prose if validation fails or is unavailable.`;

export default defineFacet((_host, self) => {
	self.contribute(HarnessPlugins, [
		defineExtension({
			name: genuiPlugin.id("author"),
			namespace: { name: agentKind("oddship.genui"), description: "Author interactive ui blocks for chat." },
			sections: [section("genui", () => guidance)],
			tools: [
				defineTool({
					name: agentTool("oddship.genui", "media"),
					description: "Preview a requested image or video. Use a working-folder relative path or the basename in this session’s uploads, never a URL. Loading requires an explicit click and Pi Files access.",
					replay: "safe",
					parameters: mediaSchema,
					structuredOutputSchema: result,
					execute: async input => answered(compact("media", input)),
				}),
				defineTool({
					name: agentTool("oddship.genui", "analysis"),
					description: "Explore shareable rows with linked bars, filters and pivots. Each row contains dimension strings in order then a decimal string in one currency (max two fractional digits). Never round or invent data.",
					replay: "safe",
					parameters: analysisSchema,
					structuredOutputSchema: result,
					execute: async input => answered(compact("analysis", input)),
				}),
				defineTool({
					name: agentTool("oddship.genui", "research"),
					description: "Review findings with source, optional date, evidence and strength of support. Distinguish direct support from inference or disagreement. Do not fabricate citations. Only selected feedback goes into the draft.",
					replay: "safe",
					parameters: researchSchema,
					structuredOutputSchema: result,
					execute: async input => answered(compact("research", input)),
				}),
				defineTool({
					name: agentTool("oddship.genui", "decision"),
					description: "Build one draft-only questionnaire. Use distinct options, multiple for checklists, and an exact option with reason for a recommendation. No preselection. Custom answers and deferrals included. Copy the returned fence unchanged.",
					replay: "safe",
					parameters: decisionSchema,
					structuredOutputSchema: result,
					execute: async input => answered(compact("decision", input)),
				}),
				defineTool({
					name: agentTool("oddship.genui", "plan"),
					description: "Build an editable plan review, not an approval. Use unique short IDs, single-line descriptions, earlier IDs in dependsOn and optional previous text per revised step. Copy the returned fence unchanged.",
					replay: "safe",
					parameters: planSchema,
					structuredOutputSchema: result,
					execute: async input => answered(compact("plan", input)),
				}),
				defineTool({
					name: agentTool("oddship.genui", "reference"),
					description: "Read the GenUI component, action and function signatures and a working example.",
					replay: "safe",
					parameters: obj({}),
					structuredOutputSchema: str(),
					execute: async () => answered(reference()),
				}),
				defineTool({
					name: agentTool("oddship.genui", "validate"),
					description: "Check one self-contained GenUI DSL source without fences, including initial evaluation. Returns a ready-to-copy ui fence or diagnostics. Does not check facts or later interactions.",
					replay: "safe",
					parameters: obj({ source: str({ max: LIMITS.sourceChars }) }),
					structuredOutputSchema: result,
					execute: async ({ source }) => answered(validateBlock(source)),
				}),
			],
		}),
	]);
});
