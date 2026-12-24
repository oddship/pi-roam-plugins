// SPDX-License-Identifier: MIT
export const samples = {
	Tabs: [
		"Layout",
		`Tabs(["Outline", "Materials"], [Steps(["Sketch", "Cut", "Assemble"]), Text("Two sheets of card and a ruler")])`,
	],
	Icon: [
		"Content",
		`Stack([Row([Icon("Cloud", tone: "good"), Text("Connected")]), Row([Icon("AlertTriangle", tone: "warn"), Text("Low bandwidth")]), Row([Icon("X", tone: "bad"), Text("Disconnected")])])`,
	],
	Steps: [
		"Data",
		`Steps([{title:"Measure",status:"done"},{title:"Trim",status:"current",detail:"Leave a 2 mm margin"},{title:"Glue",status:"blocked",detail:"Waiting for clamps"},"Polish"])`,
	],
	Timeline: [
		"Data",
		`Timeline([{time:"11:10",title:"Rovers deployed"},{time:"11:25",title:"High winds",tone:"warn",detail:"Pause sampling"},{time:"12:06",title:"Sampling resumed",tone:"good"}])`,
	],
	Tree: [
		"Data",
		`Tree(["maps/coast.svg","maps/hills.svg","notes/index.md",{label:"Survey",note:"draft",children:["plots/a.csv","plots/b.csv"]}])`,
	],
	Code: ["Data", `Code("function area(side: number) {\\n  return side * side;\\n}", "typescript")`],
	Snippet: ["Data", `Snippet("sample:fare.ts", 2, 5)`],
	Diff: [
		"Data",
		`Diff("--- a/scale.js\\n+++ b/scale.js\\n@@ -5,3 +5,3 @@\\n function scale(x) {\\n-  return x;\\n+  return x * 2;\\n }")`,
	],
	Diagram: [
		"Data",
		`Diagram(\`flowchart LR
sun[Sun] --> leaf[Leaf]
root[Roots] -.-> leaf
leaf --> fruit[Fruit]\`, {leaf:[Text("Leaves turn sunlight into sugars."),Text("Roots supply water.")], fruit:"Seeds develop here."})`,
		`Diagram(\`flowchart TD
input((Reading)) --> gate{In range?}
gate -->|yes| store[(Store)]
gate -->|no| alert>Alert]
subgraph station [Station]
gate
store
end\`, {gate:"Accept 5 to 15 degrees.", alert:"Review the sensor."})`,
		`Diagram(\`sequenceDiagram
participant Reader
participant Library
participant Shelf
Reader->>Library: Request book
Library->>Shelf: Check stock
Shelf-->>Library: Available
Library-->>Reader: Book reserved\`, {Library:"Coordinates loans.", Shelf:"Tracks available copies."})`,
	],
} as const;
