// SPDX-License-Identifier: MIT
export const samples = {
	Sparkline: [
		"Data",
		`Card("Visitors by hour", [Sparkline([13, 8, 11, 25, 33, 20, 39, 42], tone: "good")])`,
		`Table(["Section", "Weekly readership"], [["Essays", Sparkline([4, 9, 7, 12, 17], tone: "good")], ["Reviews", Sparkline([18, 14, 16, 9, 10], tone: "warn")]])`,
	],
	Gauge: [
		"Data",
		`Grid([Gauge(43, label: "Capacity %"), Gauge(11, max: 12, label: "Seats filled", tone: "warn"), Gauge(4.7, min: 1, max: 5, label: "Rating", tone: "good")], columns: 3)`,
	],
	Calendar: [
		"Data",
		`Calendar([{date: "2026-04-02", title: "Draft due", tone: "warn"}, {date: "2026-04-02", title: "Peer review"}, {date: "2026-04-14", title: "Print proofs"}, {date: "2026-04-29", title: "Publication", tone: "good"}, {date: "2026-05-05", title: "Reading"}])`,
	],
	CalendarHeatmap: [
		"Data",
		`CalendarHeatmap(${JSON.stringify(Array.from({ length: 140 }, (_, i) => ({ date: new Date(Date.UTC(2026, 0, 4 + i)).toISOString().slice(0, 10), value: i % 7 === 6 || i % 9 === 2 ? 0 : Math.floor((Math.sin(i * 2.71) + 1) * 16) + (i % 13) })))}, label: "Pages read", tone: "good")`,
		`CalendarHeatmap({"2026-01-11": 1, "2026-01-15": 4, "2026-02-25": 8, "2026-03-06": 5}, label: "Field notes")`,
	],
	SegmentedBar: [
		"Data",
		`SegmentedBar([{label: "Editing", value: 7}, {label: "Research", value: 4.5}, {label: "Design", value: 2}], unit: "h")`,
		`SegmentedBar([{label: "Ready", value: 97, tone: "good"}, {label: "Pending", value: 2, tone: "warn"}, {label: "Blocked", value: 1, tone: "bad"}])`,
	],
	Waterfall: [
		"Dev",
		`Waterfall([{name: "Print", start: 0, duration: 136}, {name: "Prepare", start: 2, duration: 48, depth: 1}, {name: "Fonts", start: 3, duration: 20, depth: 2}, {name: "Images", start: 5, duration: 43, depth: 2, tone: "warn", detail: "Large cover photo"}, {name: "Layout", start: 53, duration: 60, depth: 1}, {name: "Export", start: 114, duration: 22, depth: 1}])`,
		`Waterfall({log: {entries: [{startedDateTime: "2026-04-06T12:00:00Z", time: 48, request: {method: "GET", url: "/catalog"}, response: {status: 200}, timings: {wait: 35, receive: 13}}, {startedDateTime: "2026-04-06T12:00:00.040Z", time: 18, request: {method: "GET", url: "/covers"}, response: {status: 404}}]}})`,
		`Waterfall({traceEvents: [{ph: "X", name: "Build", ts: 8000, dur: 7000, tid: 1}, {ph: "X", name: "Typeset", ts: 9300, dur: 4000, tid: 1}]})`,
	],
	Treemap: [
		"Dev",
		`Treemap([{path: "art/cover", bytes: 8500}, {path: "art/maps", bytes: 4700}, {path: "text/index", bytes: 3200}, {path: "text/body", bytes: 9800}, {path: "fonts", bytes: 15900}])`,
		`Treemap([{name: "Materials", size: 180, children: [{name: "Paper", size: 110}, {name: "Ink", size: 40}]}, {name: "Shipping", size: 90}], "$")`,
		`Treemap("12K book/art\\n36K book/text\\n64K book\\n16K extras")`,
		`Treemap({outputs: {bundle: {bytes: 900, inputs: {"src/main": {bytesInOutput: 450}, "src/view": {bytesInOutput: 330}}}}})`,
	],
} as const;
