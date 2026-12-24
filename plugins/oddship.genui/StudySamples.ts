// SPDX-License-Identifier: MIT
export const samples = {
	Quiz: [
		"Widgets",
		`Card("Map reading", [Quiz([
  {q: "Which instrument tells you where north is?", options: ["Barometer", "Compass", "Altimeter"], answer: 1, why: "The needle aligns with Earth's magnetic field."},
  {q: "A map scale is 1 cm to 500 m. How far is 6 cm?", options: ["3 km", "6 km", "30 km"], answer: 0, why: "6 × 500 m is 3,000 m."}
])])`,
	],
	Flashcards: [
		"Widgets",
		`Card("Around the harbour", [Flashcards([
  {front: "Port", back: "Left when facing the bow"},
  {front: "Starboard", back: "Right when facing the bow"},
  {front: "Stern", back: "Rear of the vessel"}
])])`,
	],
	OptionCards: [
		"Inputs",
		`$route = "ridge"
OptionCards($route, [
  {value: "ridge", title: "Ridge walk", detail: "Wide views · 8 km", image: "art:peaks"},
  {value: "lake", title: "Forest walk", detail: "Shaded and level · 5 km", image: "art:grove"}
], label: "Pick a route")
Text("Route: " + $route)`,
		`$kit = ["map"]
OptionCards($kit, [{value: "map", title: "Trail map", icon: "Map"}, {value: "water", title: "Water bottle", icon: "Droplet"}, {value: "torch", title: "Torch", icon: "Sun"}], label: "Pack for the walk")
Text("Packed: " + $kit.join(", "))`,
	],
	Swatches: [
		"Inputs",
		`Swatches([{value: "#1C4260", name: "Harbour"}, {value: "#74B7AB", name: "Sea glass"}, {value: "#EACB92", name: "Sand"}], label: "Coastal palette")`,
		`$accent = "coral"
Swatches(["coral", {value: "oklch(0.65 0.14 180)", name: "Lagoon"}, "#6A488C"], $accent, label: "Map marker")
Text("Accent: " + $accent)`,
		`$ink = "#163449"
Swatches([{value: "#163449", name: "Deep water (navigation labels and captions)"}, {value: "#E6F3FA", name: "Winter sky (background behind the route)"}], $ink, label: "Chart colours")`,
	],
	EditableTable: [
		"Inputs",
		`$gear = [{item: "Tent", weight: 2.3, packed: true}, {item: "Stove", weight: 0.4, packed: false}]
EditableTable($gear, ["item", {key: "weight", label: "Mass (kg)", type: "number"}, {key: "packed", type: "boolean"}], label: "Equipment")
Metric("Packed mass", fmt(sum($gear.filter(g => g.packed).map(g => g.weight || 0)), 2) + " kg")`,
	],
	FollowUps: [
		"Inputs",
		`Card("Trail notes", [Text("The return ferry departs at sunset."), FollowUps(["How early should we leave?", "What if the tide is high?", "Suggest a shorter route."])])`,
	],
	Walkthrough: [
		"Widgets",
		`Card("Convert a map distance", [Walkthrough([
  {title: "Measure", body: "Trace the route on the map. Our line measures 12 cm."},
  {title: "Apply the scale", body: "One centimetre represents **250 metres**.", code: "metres = 12 * 250", language: "python"},
  {title: "Convert to kilometres", body: "Divide \`metres\` by 1,000. The route is **3 km** long.", code: "kilometres = metres / 1000\\nprint(kilometres)", language: "python"}
])])`,
	],
} as const;
