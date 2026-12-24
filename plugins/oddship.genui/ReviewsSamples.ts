// SPDX-License-Identifier: MIT
export const samples = {
	Changes: [
		"Project",
		`Changes(snapshot:{branch:"tune-scale", files:[{path:"src/scale.ts", kind:"modified", patch:"@@ -3,1 +3,1 @@\\n-return value\\n+return value * factor"},{path:"spec/scale.ts",kind:"added",patch:"+assert(scale(4, 2) === 8)"}]})`,
		`Changes("uncommitted", snapshot:[{path:"README.md",kind:"renamed",previousPath:"NOTES.md", additions:0,deletions:0}])`,
		`Changes(paths:["src"],snapshot:[{path:"src/time.ts",patch:"-format(0)\\n+format(now)"},{path:"notes.md",patch:"+Clock"}])`,
	],
	Commits: [
		"Project",
		`Commits(snapshot:{branch:"daylight",base:"main",ahead:2,behind:1,commits:[{sha:"3e52c8a",author:"Lee",subject:"Update daylight labels",files:[{path:"label.ts",patch:"-Dawn\\n+Sunrise"}]},{sha:"7f6c2da",author:"Ari",subject:"Add a dusk theme",files:[{path:"dusk.css",kind:"added",additions:16,deletions:0}]}]})`,
		`Commits(1,snapshot:[{sha:"165f38a",subject:"Adjust contrast",files:[{path:"theme.css",patch:"-opacity: .7;\\n+opacity: 1;"}]},{sha:"60032ed",subject:"Add theme"}])`,
	],
	PullRequest: [
		"Project",
		`PullRequest({number:27,title:"Add dusk palette",state:"Open",headRef:"dusk",baseRef:"main",review:"Changes requested",attention:"Check dark mode contrast",checks:[{name:"Typecheck",status:"Passed"},{name:"Contrast",status:"Failed"}],body:"Adds a palette for reading after sunset."})`,
	],
	Threads: [
		"Project",
		`Threads(snapshot:[{id:"a",title:"Inspect contrast",status:"running",lastMessage:{role:"Reviewer",text:"Checking the sidebar."}},{id:"b",title:"Plan release",status:"paused",needsInput:true,pending:{text:"Which channel?",options:["Preview","Stable"]}}])`,
		`Threads(["lighting","layout"],snapshot:[{id:"layout",title:"Layout checks",status:"complete",lastMessage:"All widths fit."}])`,
	],
	Tests: [
		"Project",
		`Tests([{name:"formats midnight",file:"clock.test.ts",status:"passed",ms:3},{name:"rolls over at noon",file:"clock.test.ts",line:17,status:"failed",ms:7,message:"Expected: 12 PM\\nReceived: 12 AM\\n    at clock.test.ts:17:3"},{name:"uses device time",status:"skip",message:"Needs a clock"}],"Clock tests")`,
		`Tests({testResults:[{name:"date.spec.ts",assertionResults:[{fullName:"leap year",status:"failed",duration:8,failureMessages:["Expected 29, received 28"]},{title:"next month",status:"passed",duration:2}]}]},"Vitest JSON")`,
		`Tests("<testsuite name='Calendar'><testcase name='Monday' time='0.005'/><testcase name='Sunday'><failure>Wrong index</failure></testcase></testsuite>","JUnit XML")`,
		`Tests("<testsuites><testsuite name='Time'><testcase name='offset'><skipped/></testcase><testcase name='UTC' time='0.002'/></testsuite></testsuites>","Vitest JUnit")`,
	],
	Json: [
		"Project",
		`Json({event:"sample.ready",sample:{name:"Glacier",values:[3,8,12],verified:true},"run index":14,notes:null},"Reading")`,
		`Json([{tag:"v2",draft:true,files:[{name:"notes.txt",bytes:56}]},{tag:"v1",draft:false,files:[]}],"Release history")`,
	],
	Logs: [
		"Dev",
		`Logs("[info] Compiling\\n[warn] Unused label\\n[error] Missing field in input.ts:14", "build",1)`,
		`Logs(["[info] Started", "[info] Heartbeat", "[info] Heartbeat", "[info] Heartbeat", "[warn] Slow response"],"monitor")`,
		`Logs("{\\"level\\":30,\\"msg\\":\\"ready\\"}\\n{\\"level\\":50,\\"msg\\":\\"timeout\\"}","worker")`,
		`Logs("INFO Starting export\\nDEBUG wrote 3 rows\\nINFO Complete", "python export.py",0)`,
	],
	StackTrace: [
		"Dev",
		`StackTrace("Error: Cannot read scale\\n    at plot (src/plot.ts:8:14)\\n    at run (node:internal/main:7:4)\\nCaused by: RangeError: Empty data\\n    at scale (src/scale.ts:9:2)")`,
		`StackTrace({name:"TypeError",message:"missing series",stack:"    at draw (plot.js:3:7)\\n    at Array.map (<anonymous>)\\n    at start (main.js:8:2)"},"Browser")`,
		`StackTrace("Traceback (most recent call last):\\n  File \\"plot.py\\", line 12, in draw\\n    sample = rows[0]\\nIndexError: list index out of range", "Python")`,
		`StackTrace("panic: empty series\\nmain.draw()\\n  charts/main.go:8 +0x20", "Go")`,
		`StackTrace("IllegalStateException: plot failed\\n at Plot.draw(Plot.java:5)\\nCaused by: IndexOutOfBoundsException\\n at Data.read(Data.java:21)", "Java")`,
		`StackTrace("thread 'main' panicked at src/chart.rs:8:2:\\nempty input\\nstack backtrace:\\n  0: core::panicking::panic_fmt\\n  1: chart::draw\\n     at src/chart.rs:8:2", "Rust")`,
		`StackTrace({name:"AggregateError",message:"Two sources failed",errors:[{message:"Bad units",stack:"at read (scale.ts:3:4)"},{message:"Missing file",stack:"at open (source.ts:7:1)"}]})`,
	],
} as const;
