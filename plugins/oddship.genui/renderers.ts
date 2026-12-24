// SPDX-License-Identifier: MIT
import type { ComponentType } from "react";
import type { ExtraProps } from "./extra.ts";
import type { UiNode } from "./core/types.ts";
import { Fields } from "./Fields.tsx";
import { Study } from "./Study.tsx";
import { Media } from "./Media.tsx";
import { Graphics } from "./Graphics.tsx";
import { Stage } from "./Stage.tsx";
import { Content } from "./Content.tsx";
import { Plots } from "./Plots.tsx";
import { Reviews } from "./Reviews.tsx";
import { Builds } from "./Builds.tsx";
import { Plans } from "./Plans.tsx";
import { Charts } from "./Charts.tsx";

export const renderers: Partial<Record<UiNode["type"], ComponentType<ExtraProps>>> = {
	Stepper: Fields,
	Radio: Fields,
	Checklist: Fields,
	ListEditor: Fields,
	DateInput: Fields,
	Rating: Fields,
	Timer: Fields,
	Quiz: Study,
	Flashcards: Study,
	OptionCards: Study,
	Swatches: Study,
	EditableTable: Study,
	FollowUps: Study,
	Walkthrough: Study,
	Image: Media,
	File: Media,
	ImageSearch: Media,
	Gallery: Media,
	Map: Media,
	Hotspots: Media,
	Entity: Media,
	Sources: Media,
	Carousel: Media,
	Scene: Stage,
	Shader: Graphics,
	Tabs: Content,
	Icon: Content,
	Steps: Content,
	Timeline: Content,
	Tree: Content,
	Code: Content,
	Snippet: Content,
	Diff: Content,
	Diagram: Content,
	Sparkline: Plots,
	Calendar: Plots,
	Gauge: Plots,
	CalendarHeatmap: Plots,
	SegmentedBar: Plots,
	Waterfall: Plots,
	Treemap: Plots,
	Changes: Reviews,
	Commits: Reviews,
	PullRequest: Reviews,
	Threads: Reviews,
	Tests: Reviews,
	Json: Reviews,
	Logs: Reviews,
	StackTrace: Reviews,
	Findings: Builds,
	Coverage: Builds,
	Dependencies: Builds,
	Pipeline: Builds,
	Benchmark: Builds,
	Board: Builds,
	Roadmap: Builds,
	Status: Plans,
	Plan: Plans,
	Decision: Plans,
	Estimate: Plans,
	Environments: Plans,
	Acceptance: Plans,
	Compare: Plans,
	Transcript: Plans,
	Provenance: Plans,
	Chart: Charts,
};
