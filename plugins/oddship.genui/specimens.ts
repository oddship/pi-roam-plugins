// SPDX-License-Identifier: MIT
import type { registry } from "./registry.ts";

// Keep fixtures deterministic and independent of conversation data.
import { samples as Fields } from "./FieldsSamples.ts";
import { samples as Study } from "./StudySamples.ts";
import { samples as Media } from "./MediaSamples.ts";
import { samples as Graphics } from "./GraphicsSamples.ts";
import { samples as Content } from "./ContentSamples.ts";
import { samples as Plots } from "./PlotsSamples.ts";
import { samples as Reviews } from "./ReviewsSamples.ts";
import { samples as Builds } from "./BuildsSamples.ts";
import { samples as Plans } from "./PlansSamples.ts";
import { samples as Charts } from "./ChartsSamples.ts";
export const specimens = {
	...Fields,
	...Study,
	...Media,
	...Graphics,
	...Content,
	...Plots,
	...Reviews,
	...Builds,
	...Plans,
	...Charts,
	Card: [
		"Layout",
		`Card("Harbour express", [
 Row([Metric("Departure", "09:15"), Metric("Platform", "4"), Metric("Journey", "42 min")]),
 Divider(),
 KeyValue({Destination:"East pier", Service:Badge("On time",tone:"good")})
])`,
	],
	Row: [
		"Layout",
		`Card("Coastal trail", [Row([Metric("Distance", "18 km"),Metric("Ascent", "240 m"),Metric("Time", "4 h")])])`,
	],
	Stack: [
		"Layout",
		`Card("Day one", [Stack([Text("**Harbour to lighthouse**"),Text("Take the cliff path past the old signal station."), Progress(3,8,label:"Waypoints visited")])])`,
	],
	Grid: [
		"Layout",
		`Grid([Card("North loop",[Badge("Easy",tone:"good"),Metric("Distance","6.2 km"),Text("Follow the promenade to the pier.")]),Card("South loop",[Badge("Moderate",tone:"warn"),Metric("Distance","11 km"),Text("Climb the steps to the lookout.")])], columns:2)`,
	],
	Details: [
		"Layout",
		`Card("Before you leave",[Details("Packing list",[List(["Water bottle","Trail map","Raincoat"])],open:true),Details("Return train",[Text("Leaves East pier at 18:40.")])])`,
	],
	Divider: [
		"Layout",
		`Card("Ferry schedule",[KeyValue({Outbound:"08:15",From:"East pier"}),Divider(),KeyValue({Return:"17:30",From:"West bay"})])`,
	],
	Text: [
		"Content",
		`Card("Morning walk",[Text("A narrow path follows the **old harbour** and climbs to the lighthouse. Allow **45 minutes** each way."),Text("The upper trail is open.",tone:"good")])`,
	],
	Callout: [
		"Content",
		`Callout("The bridge closes at high tide. Take the upper trail after noon.",tone:"warn",title:"Tidal crossing")
Callout("The last train leaves East pier at 18:40.",tone:"info",title:"Return journey")`,
	],
	Badge: [
		"Content",
		`Card("Trip checklist",[KeyValue({Tickets:Badge("Confirmed",tone:"good"),Hotel:Badge("Pending",tone:"warn"),Transfer:Badge("Cancelled",tone:"bad"),Insurance:Badge("In review",tone:"info")})])`,
	],
	Metric: [
		"Content",
		`Card("Elevation profile",[Row([Metric("Summit","1,280 m",note:"Above sea level"),Metric("Ascent","+420 m",note:"From the trailhead",tone:"good"),Metric("Grade","8.4%",note:"Average")])])`,
		`Metric("Estimated annual maintenance cost", "$1,240,500.00",note:"Includes labour and equipment")`,
	],
	KeyValue: [
		"Content",
		`Card("Ferry ticket",[KeyValue({From:"East pier",To:"West bay",Departure:"08:15",Fare:"$12.50",Status:Badge("Confirmed",tone:"good")})])`,
	],
	List: [
		"Content",
		`Card("Route highlights",[List([{title:"East pier",detail:"Meet by the ticket office.",value:"08:15"},{title:"Lookout",detail:"Follow the blue markers to the upper viewing platform.",value:"09:20"},{title:"Lighthouse",detail:"Guided visit included.",value:"10:30"}])])`,
	],
	Table: [
		"Data",
		`Table(["Station","Time","Fare","Service"],[["East pier","08:35","$12",Badge("On time",tone:"good")],["West end","09:20","$15",Badge("Delayed",tone:"warn")],["Harbour","10:05","$18",Badge("On time",tone:"good")]])`,
		`Table(["Reference","Status"],[["ABCDEFGH1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ","Pending"]])`,
	],
	Progress: [
		"Data",
		`Card("Trip preparation",[Progress(10,10,label:"Tickets issued",tone:"good"),Progress(6,10,label:"Seats assigned",tone:"info"),Progress(2,10,label:"Bags checked",tone:"warn"),Progress(0,10,label:"Boarding")])`,
	],
	Slider: [
		"Controls",
		`$n = 3
Card("Group fare",[Slider($n,1,8,label:"Travellers"),Metric("Total fare","$"+fmt($n*12),note:"$12 per traveller")])`,
	],
	Toggle: [
		"Controls",
		`$on = true
Card("Ferry ticket",[Toggle($on,"Include the return journey"),Metric("Ticket price",$on ? "$24" : "$12")])`,
	],
	Choice: [
		"Controls",
		`$unit="km"
Card("Distance",[Choice($unit,["km","mi"],label:"Units"),Metric("Coastal trail",$unit=="km"?"18 km":"11.2 mi")])`,
		`$trip="Coastal trail"
Choice($trip,["Coastal trail","Lighthouse and harbour loop"],label:"Route")`,
	],
	Select: [
		"Controls",
		`$day="Friday"
Card("Choose a sailing",[Select($day,["Friday","Saturday","Sunday"],label:"Departure"),Text("First departure: **"+($day=="Friday"?"07:45":"09:15")+"**")])`,
	],
	Input: [
		"Controls",
		`$name=""
Card("Passenger details",[Input($name,label:"Full name",placeholder:"Name on your ticket"),Text($name==""?"Enter a name to preview your ticket.":"Ticket for "+$name)])`,
	],
	TextArea: [
		"Controls",
		`$note="Meet by the ticket office."
Card("Pickup instructions",[TextArea($note,label:"Notes",placeholder:"Where should we meet?")])`,
	],
	Button: [
		"Controls",
		`$n=0
Card("Plan a route",[Metric("Stops",fmt($n)),Button("Add stop",Set($n,$n+1),variant:"primary")])`,
		`Button("Take this route",Send("Let's take the coastal route."))`,
	],
	Form: [
		"Controls",
		`$day="Saturday"
$bike=false
$name=""
Card("Reserve a crossing",[Form([Input($name,label:"Passenger",placeholder:"Full name"),Choice($day,["Saturday","Sunday"],label:"Day"),Toggle($bike,"Reserve a bike")])])`,
	],
} satisfies Record<keyof typeof registry, readonly [string, string, ...string[]]>;
