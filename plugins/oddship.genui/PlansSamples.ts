// SPDX-License-Identifier: MIT
export const samples = {
	Status: [
		"Manage",
		`Status([
 {name:"Trail map", status:"on-track", progress:75, owner:"Design"},
 {name:"Signage", status:"blocked", progress:20, owner:"Workshop", due:"2026-03-05", note:"Waiting for the revised map."},
 {name:"Guide training", status:"at-risk", progress:35},
 {name:"Permits", status:"done", progress:100}
])`,
	],
	Plan: [
		"Manage",
		`Plan([
 {title:"Sketch route", detail:"Include the two accessible entrances.", files:["map.txt"], risk:"low", estimate:"45m"},
 {title:"Walk route", risk:"medium", estimate:"2h"},
 {title:"Add a scenic detour", estimate:"30m", optional:true}
])`,
	],
	Decision: [
		"Manage",
		`Decision([
 {name:"Ferry", scores:[5,2,4], pros:["No transfers"], cons:["Weather dependent"]},
 {name:"Train", scores:[3,4,5], pros:["Hourly service"]},
 {name:"Bike", scores:[2,5,3], note:"Requires a lock"}
], [{name:"Speed",weight:3},{name:"Cost",weight:2},{name:"Reliability"}])`,
		`Decision([{name:"Express",scores:{Speed:9,Cost:4}},{name:"Local",scores:{Speed:6,Cost:8}}],[{name:"Speed",weight:60},{name:"Cost",weight:40}])`,
	],
	Estimate: [
		"Manage",
		`Estimate([{title:"Measure",low:1,likely:2,high:4},{title:"Cut",low:2,high:6},{title:"Assemble",low:4,likely:6,high:9}], "h")`,
		`Estimate([{title:"Prototype", low:8, likely:5, high:3},{title:"Review", low:1,high:3}], "pts")`,
	],
	Environments: [
		"Manage",
		`Environments([{branch:"main",status:"Clean",changes:0},{branch:"daylight",status:"In review",changes:3,ahead:2,threads:["Check contrast","Verify layout"]}])`,
	],
	Acceptance: [
		"Evidence",
		`Acceptance({title:"Map release", complete:true, columns:["Desktop","Phone"], criteria:[
 {name:"Legible labels", cells:{Desktop:{status:"passed",by:"Reviewer",evidence:{text:"All 12 labels visible"}},Phone:{status:"failed",note:"Pier label clipped"}}},
 {name:"Keyboard navigation",cells:{Desktop:"verified",Phone:"N/A"}},
 {name:"Offline search",cells:{Desktop:"claimed",Phone:{status:"blocked",needs:"Test on a device"}}}
]})`,
		`Acceptance([{name:"Handout proofread",status:"passed",by:"Editor"},{name:"Print run",status:"done"},{name:"Translations",required:false,status:"pending"}])`,
	],
	Compare: [
		"Evidence",
		`Compare([{src:"tile:day",label:"Morning"},{src:"tile:edit",label:"Two tiles repainted"}])`,
		`Compare([{src:"tile:day",label:"Original"},{src:"tile:edit",label:"Edited"},{src:"tile:day",label:"Restored"}])`,
		`Compare([{src:"tile:day",label:"Day"},{src:"tile:night",label:"Night"}])`,
	],
	Transcript: [
		"Evidence",
		`Transcript([{name:"Script",text:"Meet at the north gate at noon"},{name:"Notes",text:"Meet near the gate at noon"}])`,
		`Transcript([{name:"Script",words:[{text:"Ready",start:0,end:1,speaker:"A"},{text:"Yes",start:1,end:2,speaker:"B"}]},{name:"Capture",words:[{text:"Ready",start:0,end:1,speaker:"B"},{text:"Now",start:1,end:2,speaker:"A"}]}])`,
		`Transcript([{name:"Cue sheet",words:[{text:"First",start:0,end:1},{text:"Second",start:1,end:2},{text:"Third",start:2,end:3}]}], "recording.wav")`,
	],
	Provenance: [
		"Evidence",
		`Provenance([
 {name:"Checkout",status:"done", facts:{branch:"main",sha:"aa11bb22"}},
 {name:"Build",status:"done",duration:"2m",facts:{sha:"aa11bb22", build:47}, evidence:{text:"Package 47 produced"}},
 {name:"Install",status:"done", facts:{build:46,device:"Lab tablet"}},
 {name:"Launch",note:"No response recorded"}
], {branch:"main",build:47})`,
		`Provenance([{name:"Build",status:"done",facts:{build:18}},{name:"Deploy",status:"done",facts:{build:18}}],{build:18})`,
	],
} as const;
