// SPDX-License-Identifier: MIT
export const samples = {
	Image: ["Content", `Image("art:harbor", alt: "A sailboat passing the breakwater")`],
	File: ["Content", `File("drafts/itinerary.md", line: 18)`],
	ImageSearch: [
		"Media",
		`ImageSearch("mountain", alt: "Summit", aspect: "wide")`,
		`ImageSearch("forest", aspect: "wide")`,
	],
	Gallery: [
		"Media",
		`Gallery([{src: "art:harbor", caption: "Launch"}, {query: "trees", caption: "Shore walk"}, {src: "art:peaks", caption: "Ascent"}, {query: "sunset", caption: "Return"}], columns: 2)`,
		`Gallery(["art:peaks", "art:grove", "art:harbor", "art:dusk"])`,
	],
	Map: [
		"Media",
		`Map([
 {name:"Lisbon", lat:38.713, lng:-9.139, note:"Start at Rossio Square."},
 {name:"Belém", lat:38.692, lng:-9.216, note:"Walk along the river to the tower."},
 {name:"Cascais", lat:38.698, lng:-9.422, note:"Stop for lunch by the marina."},
 {name:"Cabo da Roca", lat:38.78, lng:-9.499, note:"Follow the cliff path to the lighthouse."},
 {name:"Sintra", lat:38.797, lng:-9.391, note:"End the day in the old town."}
], route:true, tour:true)`,
		`Map([
 {name:"Golden Gate Park", lat:37.769, lng:-122.486, note:"Botanical gardens and lakes."},
 {name:"Presidio", lat:37.798, lng:-122.462, note:"Trails overlooking the bay."},
 {name:"Pier 39", lat:37.809, lng:-122.41, note:"Sea lions on the floating docks."},
 {name:"Ferry Building", lat:37.795, lng:-122.393, note:"Farmers’ market on the Embarcadero."}
])`,
	],
	Hotspots: [
		"Media",
		`Hotspots("art:harbor", [{x: 36, y: 35, title: "Sun", text: "A low evening sun."}, {x: 60, y: 56, title: "Mainsail", text: "The larger sail catches the wind."}, {x: 63, y: 74, title: "Hull", text: "The boat sits low in the water."}])`,
	],
	Entity: [
		"Content",
		`Entity("Pine shelter", kind: "place", image: "art:grove", facts: {Beds: 6, Water: "Seasonal", Fee: "Free"}, note: "Bring a sleeping bag.", url: "https://example.org/shelter")`,
	],
	Sources: [
		"Content",
		`Sources([{url: "https://example.org/tide", title: "Tide tables", note: "All times local."}, "https://example.org/weather"])`,
	],
	Carousel: [
		"Layout",
		`Carousel([Card("At sea", [Image("art:harbor"), Text("Depart at sunrise.")]), Card("On foot", [Image("art:grove"), Text("Follow the green markers.")]), Card("High point", [Image("art:peaks"), Text("Rest before the return trip.")])])`,
	],
} as const;
