// SPDX-License-Identifier: MIT
export const samples = {
	Findings: [
		"Dev",
		`Findings([
  {severity: "high", title: "Total ignores the final day", file: "summary.ts", line: 31, detail: "One-day ranges are always empty.", fix: "Include the end date in the interval."},
  {severity: "medium", title: "Date picker has no label", file: "Filter.tsx", line: 12, status: "confirmed"},
  {severity: "low", title: "Unused import", file: "Filter.tsx", line: 2, status: "fixed"}
], "Calendar review")`,
		`Findings({verdict: "Revise", findings: [
  {severity: "P1", area: "Navigation", issue: "Focus jumps on refresh", evidence: "Focus returns to the first row.", fix: "Keep stable row keys."}
]})`,
		`Findings([{filePath: "view.ts", messages: [{severity: 1, message: "Unused binding", ruleId: "unused", line: 3}]}], "Lint")`,
	],
	Coverage: [
		"Dev",
		`Coverage({files: [
  {path: "calendar/interval.ts", lines: {covered: 36, total: 40}, branches: {covered: 7, total: 10}, missing_lines: [12, 13, 23, 28]},
  {path: "calendar/clock.ts", lines: {covered: 25, total: 25}, branches: {covered: 6, total: 6}},
  {path: "views/Filter.tsx", lines: {covered: 7, total: 14}, branches: {covered: 2, total: 8}}
]})`,
		`Coverage("SF:clock.ts\\nDA:4,1\\nDA:6,0\\nDA:8,5\\nend_of_record")`,
		`Coverage({files: [{path: "clock.py", summary: {num_statements: 16, covered_lines: 14}, missing_lines: [2, 8]}]})`,
	],
	Dependencies: [
		"Dev",
		`Dependencies([
  {name: "time-grid", current: "1.3.0", wanted: "1.4.0", latest: "2.1.0", note: "New layout API"},
  {name: "date-input", current: "5.0.1", latest: "5.0.4", severity: "high", note: "Fix included in patch"},
  {name: "range-spec", current: "3.0.2", latest: "3.2.0", type: "dev"}
])`,
		`Dependencies({audit: {vulnerabilities: {clock: {severity: "moderate", range: "<2.1", via: [{title: "Incorrect offset validation"}], fixAvailable: true}}}, outdated: {clock: {current: "2.0", latest: "2.1"}}})`,
	],
	Pipeline: [
		"Dev",
		`Pipeline({name: "Calendar", branch: "preview", stages: [
  {name: "Prepare", jobs: [{name: "Build", status: "passed", duration: 42}]},
  {name: "Verify", jobs: [
    {name: "Types", status: "passed", duration: 18},
    {name: "Interaction tests", status: "failed", duration: 35, steps: [
      {name: "Setup", status: "passed", duration: 11},
      {name: "Select range", status: "failed", message: "Expected 7 days, received 6"}
    ]}
  ]},
  {name: "Release", jobs: [{name: "Publish", status: "skipped"}]}
]})`,
		`Pipeline([{workflow: "Preview", name: "Build", state: "SUCCESS"}, {workflow: "Preview", name: "Checks", state: "IN_PROGRESS"}])`,
	],
	Benchmark: [
		"Dev",
		`Benchmark([
  {name: "First paint", before: [240, 260], after: [175, 185], unit: "ms", context: {cache: "cold"}},
  {name: "Navigation", before: 50, after: 62, unit: "ms", stddev: 2},
  {name: "Scrolling", before: 42, after: 58, better: "higher", unit: "fps"}
])`,
		`Benchmark({groupBy: "size", metrics: {rate: {label: "Throughput", unit: "rows/s", better: "higher"}}, runs: [
  {name: "Baseline", context: {size: "Small"}, metrics: {rate: 140, memory: 12}},
  {name: "Batched", context: {size: "Small"}, metrics: {rate: 220, memory: 16}},
  {name: "Batched", context: {size: "Large"}, status: "failed", note: "Timeout"}
]})`,
		`Benchmark({results: [{command: "Cold start", mean: 0.4, times: [0.3, 0.5]}, {command: "Warm start", mean: 0.2, times: [0.2, 0.2]}]})`,
	],
	Board: [
		"Manage",
		`Board([
  {key: "C-5", title: "Week numbers", status: "todo", owner: "Design", priority: "medium"},
  {key: "C-6", title: "Range selection", status: "in_progress", owner: "Web", priority: "high", labels: ["interaction"], detail: "Include both endpoints.", due: "2027-03-14"},
  {key: "C-4", title: "Today indicator", status: "done", owner: "Web"}
])`,
		`Board([{title: "Filter shortcuts", number: 13, state: "OPEN", isDraft: true}, {title: "Day header", number: 10, state: "MERGED"}], ["Draft", "Open", "Merged"])`,
	],
	Roadmap: [
		"Manage",
		`Roadmap([
  {title: "Sketches", lane: "Design", start: "2027-03-01", days: 4, status: "done", owner: "Studio"},
  {title: "Calendar grid", lane: "Web", start: "2027-03-05", end: "2027-03-13", status: "active", progress: 65, after: "Sketches", owner: "UI"},
  {title: "Keyboard review", lane: "Web", start: "2027-03-10", days: 5, status: "at-risk", detail: "Pending focus fixes", owner: "QA"},
  {title: "Preview", lane: "Web", milestone: "2027-03-16", after: "Keyboard review"}
])`,
	],
} as const;
