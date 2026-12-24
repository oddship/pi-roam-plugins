// The Seat estimate spec is Apache-2.0 (see NOTICE); other examples and the registry are MIT.
import { COMPONENTS, callSignature, type ComponentName } from "./core/catalog.ts";

export const examples = {
	"Seat estimate": `$seats = 10
$plan = "Pro"
price = $plan == "Pro" ? 29 : 12
Card("Estimate", [Form([
  Row([Choice($plan, ["Basic", "Pro"], label: "Plan"), Slider($seats, 1, 50, label: "Seats")]),
  Metric("Total", "$" + fmt(price * $seats))
])])`,
	"Reading progress": `$pages = 12
Stack([
  Row([Metric("Pages read", fmt($pages)), Badge($pages == 40 ? "Complete" : "Reading")]),
  Progress($pages, 40, label: "Chapter one"),
  Button("Next page", Set($pages, min(40, $pages + 1))),
  Details("About this chapter", [Text("How to read a tide chart.")])
])`,
	"Weekly traffic": `$growth = 15
days = ["Mon", "Tue", "Wed", "Thu", "Fri"]
visits = [28, 46, 32, 57, 51]
next = visits.map(v => round(v * (100 + $growth) / 100))
Slider($growth, 0, 100, label: "Growth (%)")
Grid([Chart("bar", days, {Visits: visits}), Chart("line", days, {Projected: next})], columns: 2)
Table(["Period", "Visits"], [["This week", sum(visits)], ["Projected", sum(next)]])`,
	"Event RSVP": `$name = ""
$day = "Saturday"
$guest = false
$note = ""
Form([
  Input($name, label: "First name"),
  Select($day, ["Friday", "Saturday", "Sunday"], label: "Day"),
  Toggle($guest, "Bringing a guest"),
  TextArea($note, label: "Notes")
])`,
	"Trip outline": `Card("Coastal walk", [
  KeyValue({Start: "South Pier", Distance: "6 km"}),
  Divider(),
  List([{title: "Lighthouse", detail: "Lookout at 2 km"}, {title: "Old harbour", detail: "Lunch stop"}]),
  Callout("Pack water and a rain jacket."),
  Button("Use this route", Send("Let's take the coastal walk."))
])`,
} as const;

// Names, syntax and the interpreter share one authoritative catalog.
export const registry = Object.fromEntries(
	(Object.keys(COMPONENTS) as ComponentName[]).map((name) => [
		name,
		callSignature(name, COMPONENTS[name]).slice(name.length + 1, -1),
	]),
) as Record<ComponentName, string>;

export const prompt = `For this reply, use a complete top-level fenced ui block for interactive content.
Use the declarative GenUI DSL, not JavaScript or HTML. Declare $state first (short strings, finite numbers, booleans or bounded lists/records); children are arrays.
Only these calls (? = optional; use named arguments to skip parameters):
${Object.entries(registry)
	.map(([name, args]) => `${name}(${args})`)
	.join("\n")}
Use fmt(number) for formatted strings. Form and Send offer to insert a draft, never submit.
Use inline data. No automatic file, workspace or network access. Project views use snapshot data. Example:
\`\`\`ui
${examples["Seat estimate"]}
\`\`\``;
