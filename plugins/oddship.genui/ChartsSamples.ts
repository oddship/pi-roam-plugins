// SPDX-License-Identifier: MIT
export const samples = {
	Chart: [
		"Data",
		`Chart("bar", ["North", "South", "East"], {Oak: [8, 4, 6], Pine: {values: [3, 7, 4], tone: "good"}}, stacked: true, unit: "trees", source: "Sample orchard")`,
		`Chart("line", ["Dawn", "Noon", "Dusk", "Night"], {Outside: [-3, 6, 2, -1], Shed: [1, 8, null, 3]}, unit: "°C")`,
		`Chart("area", ["May", "Jun", "Jul", "Aug"], {Plums: [2, 8, 11, 6], Pears: [1, 3, 5, 9]}, stacked: true, unit: "kg")`,
		`Chart("pie", ["Beds", "Paths", "Pond"], [48, 24, 8], unit: "m²")`,
		`Chart("scatter", [2, 3, 5, 8, 12], {Height: [4, 9, 8, 16, 22]}, unit: "cm")`,
		`Chart("radar", ["Sun", "Space", "Water", "Soil"], {PlotA: [8, 6, 3, 7], PlotB: [4, 9, 8, 5]})`,
		`Chart("funnel", ["Sown", "Sprouted", "Transplanted"], [120, 94, 58])`,
		`Chart("heatmap", ["Mon", "Tue", "Wed", "Thu"], {Gate: [4, 12, 9, 3], Pond: [9, 3, null, 6], Bench: [8, 2, 7, 11]}, unit: "visits")`,
		`Chart("histogram", [0, 5, 10, 15, 20], [2, 6, 6, 8, 9, 12, 14, 19], unit: "mm")`,
		`Chart("box", [], {Early: [1, 2, 2, 4, 5, 11], Late: [3, 4, 6, 7, 8, 9]}, unit: "days")`,
	],
} as const;
