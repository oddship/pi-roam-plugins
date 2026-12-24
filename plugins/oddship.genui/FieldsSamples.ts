// SPDX-License-Identifier: MIT
export const samples = {
	Stepper: [
		"Inputs",
		`$riders = 4
Card("Bike rental", [
  Stepper($riders, min: 1, max: 12, label: "Riders"),
  Metric("Daily total", "$" + fmt($riders * 15))
])`,
		`$distance = 2.5
Stepper($distance, min: 0, max: 12, step: 0.25, label: "Distance (km)")`,
	],
	Radio: [
		"Inputs",
		`$route = "River"
Form([Radio($route, [{value: "River", detail: "Flat · 8 km"}, {value: "Ridge", detail: "Steep · 14 km"}], label: "Route")])`,
	],
	Checklist: [
		"Inputs",
		`$packed = ["Helmet"]
gear = ["Helmet", "Water", "Lights", "Repair kit"]
Card("Before leaving", [Checklist($packed, gear, label: "Equipment"), Progress($packed.length, max: gear.length, label: "Packed")])`,
	],
	ListEditor: [
		"Inputs",
		`$stops = ["Boathouse", "Meadow"]
Form([ListEditor($stops, label: "Rest stops", placeholder: "Add a stop")])`,
	],
	DateInput: [
		"Inputs",
		`$ride = "2027-05-16"
Form([DateInput($ride, label: "Ride date")])`,
	],
	Rating: [
		"Inputs",
		`$score = 4
Form([Rating($score, label: "Trail quality")])`,
		`$effort = 6.5
Rating($effort, max: 10, label: "Effort")`,
	],
	Timer: ["Widgets", `Timer(30, label: "Warm-up")`, `Timer(label: "Lap time")`],
} as const;
