// SPDX-License-Identifier: MIT
// Bundle the real plugin and Elanor into an isolated document. Only the Pi host
// contracts are stand-ins. Intercept every request, including the test origin.
import { build } from "esbuild";
import { chromium } from "playwright-core";
import { registry } from "../registry.ts";
import { specimens } from "../specimens.ts";
import assert from "node:assert/strict";
const host = `
import {createElement as h} from 'react';
export const Translations={}, SessionParts={}, sidePart=p=>{window.Audit=p.component;return p},RowHeading=({children})=>h('h3',null,children);
export const CodeText=({code})=>h('code',null,code),CheckRow=({label,checked,disabled,onChange})=>h('li',null,h('button',{disabled,onClick:()=>onChange(!checked)},label));
export const AddIcon=()=>null, ArchiveIcon=()=>null, ArrowBackIcon=()=>null, ArrowDownwardIcon=()=>null, ArrowUpwardIcon=()=>null, AutoAwesomeIcon=()=>null, BoltIcon=()=>null, BuildIcon=()=>null, CalendarMonthIcon=()=>null, ChatBubbleIcon=()=>null, CheckIcon=()=>null, ChevronLeftIcon=()=>null, CloudIcon=()=>null, CloudOffIcon=()=>null, CloudSyncIcon=()=>null, CodeIcon=()=>null, ComputerIcon=()=>null, DataObjectIcon=()=>null, DeleteIcon=()=>null, DescriptionIcon=()=>null, DownloadIcon=()=>null, EditIcon=()=>null, ErrorIcon=()=>null, ExpandLessIcon=()=>null, ExpandMoreIcon=()=>null, FolderIcon=()=>null, FolderOpenIcon=()=>null, GroupIcon=()=>null, HistoryIcon=()=>null, HomeIcon=()=>null, ImageIcon=()=>null, InboxIcon=()=>null, InfoIcon=()=>null, KeyIcon=()=>null, KeyboardIcon=()=>null, LanIcon=()=>null, LayersIcon=()=>null, LinkIcon=()=>null, LockIcon=()=>null, MenuBookIcon=()=>null, MenuIcon=()=>null, MonitoringIcon=()=>null, MoreHorizIcon=()=>null, OpenInNewIcon=()=>null, PersonAddIcon=()=>null, PersonIcon=()=>null, PublicIcon=()=>null, RefreshIcon=()=>null, ReplyIcon=()=>null, SearchIcon=()=>null, SettingsIcon=()=>null, SmartToyIcon=()=>null, StopCircleIcon=()=>null, TaskAltIcon=()=>null, TerminalIcon=()=>null, UploadFileIcon=()=>null, VisibilityIcon=()=>null, VisibilityOffIcon=()=>null, WarningIcon=()=>null;
export const ChevronRightIcon=()=>null;
export const RowList=({children})=>h('ul',null,children);
export const ChoiceRow=({name,description,onChoose,current,data})=>h('li',null,h('button',{type:'button',...data,onClick:onChoose,'aria-current':current},h('span',null,name),h('small',null,description)));
export const plugin=()=>({id:s=>s,sidePart:s=>s,messages:()=>({message:s=>s})}), defineFacet=fn=>fn({},{contribute:()=>{}});
export const AnswerFoot={}, Components={}, componentOf=(_,f)=>window.Foot=f;
export const useMe=()=>({kind:'person',person:'reader'}), AppsIcon=()=>null, CloseIcon=()=>null;
export const useOverlayCommandScope=()=>({}), CommandScopeProvider=({children})=>children;
export const composerPart=(_,{slot,component})=>{if(slot!=="below")throw Error("Unexpected composer control");window.Part=component};
export const AgentConversation={}, conversationKey=k=>k;
export const useWatch=view=>view && window.live;
const read={view:{},entries:async()=>({items:window.entries})};
// This isolated renderer tests interactions. Real host schema checks run in the worker tests.
export const str=()=>({}),arr=str,opt=str,bool=str,oneOf=str,obj=str,checkValue=()=>undefined;
export const Files={};
export const useConversationLocation=()=>({kind:'ready',chosen:{machine:'test',folder:'/project'}});
window.fileCalls=[];
const files={data:{home:{kind:'found',scratch:'/data/scratch'}},plain:{
 info:async({path})=>{window.fileCalls.push(path);return {kind:'file',path:path.endsWith('/link.png')?'/elsewhere.png':path}},
 download:async({path,lasts})=>{window.fileCalls.push(lasts);return {url:path.endsWith('webm')?'/movie':'/picture'}}
}};
export const useHeld=token=>({kind:'ready',held:token===Files?files:{can:{read}}});
export const useAction=()=>({overlap:async f=>({kind:'done',value:await f({})})});`;
const result = await build({
	stdin: {
		loader: "tsx",
		resolveDir: process.cwd(),
		contents: `
import '@earendil-works/design-tokens/pi.css';
import '@earendil-works/elanor-react/elanor.min.css';
import '@earendil-works/elanor-markdown/markdown.css';
import './web.tsx';
import * as reviews from './reviews.ts';
window.reviews=reviews;
// Exercise the standalone gallery without putting its launcher in the composer.
import {Gallery} from './Gallery.tsx';
import {Modal,Button} from './ui.tsx';
import {prompt} from './registry.ts';
import {useState} from 'react';
import css from './gallery.module.css';
function GalleryFixture(){
 const [open,setOpen]=useState(false);
 const insert=text=>{window.draft+=text;setOpen(false)};
 return <Modal.Root open={open} onOpenChange={setOpen}>
 <Modal.Trigger render={<Button/>}>Test gallery</Modal.Trigger>
 <Modal.Portal><Modal.Backdrop/><Modal.Viewport><Modal.Popup className={css.popup}>
 <Modal.Title>Gallery</Modal.Title><Button onClick={()=>insert(prompt)}>Insert prompt</Button>
 <Modal.Body><Gallery insert={insert} scope={JSON.stringify(['reader','s','a'])} where={{session:'s',conversation:'a'}}/></Modal.Body>
 </Modal.Popup></Modal.Viewport></Modal.Portal></Modal.Root>;
}
import {Markdown,MarkdownEnginesProvider} from '@earendil-works/elanor-markdown/react';
import {peleDiagrams} from '@earendil-works/elanor-markdown/engines';
const engines={diagram:peleDiagrams(async()=>{await window.waitForPele;return import('pele/lazy')})};
import {createRoot} from 'react-dom/client';
import {examples} from './registry.ts';
const spec='\u0060\u0060\u0060ui\\n'+examples['Seat estimate']+'\\n\u0060\u0060\u0060';
const body='Before\\n'+spec+'\\nBetween\\n'+spec+'\\nAfter';
window.entries=['user','assistant'].map((role,id)=>({kind:'pi.'+role,id,conversationId:'a',model:[{role,timestamp:123,content:[{type:'text',text:body}]}]}));
window.draft='existing: ';
const app=createRoot(document.querySelector('main'));
const root={render:children=>app.render(<MarkdownEnginesProvider engines={engines}>{children}</MarkdownEnginesProvider>)};
const answer={key:'a:123',markdown:body};
window.show=(text,final=true,target=true)=>root.render(<div data-coding-session="s"><section data-transcript="a">
{ text && <div data-row-key="a:456" data-scroll-anchor={final?"entry:1":window.anchor || "a:456"}><article data-transcript-answer={final?'final':'note'}><div data-transcript-markdown=""><Markdown text={text} writing={!final}/></div>{final && <window.Foot answer={text===body&&final?answer:{key:'a:456',markdown:text}} BuiltIn={()=> <span>Foot</span>}/>}</article></div> }
</section><div id="composer">{target && <window.Part where={{session:'s',conversation:'a'}} focus={()=>{}} insert={s=>window.draft+=s}/>}</div><GalleryFixture/></div>);
window.show(null);
// Session view has an auto-height wrapper inside the host scrollport.
window.audit=()=>root.render(<div style={{height:"calc(100dvh - 16px)",display:"flex",flexDirection:"column"}}>
 <div data-pane-body="" style={{flex:1,minHeight:0,overflow:"auto"}}><div style={{display:"contents"}}>
 <div data-coding-view="gallery"><window.Audit session="s" conversation="a"/></div>
 </div></div></div>);
window.example=body;
window.stream=(text,role='assistant')=>{
 window.live={docs:{'pi.live':{generation:{message:{role,timestamp:456,content:[{type:'text',text}]}}}}};
 window.show(text,false);
};
`,
	},
	bundle: true,
	outdir: "out",
	write: false,
	jsx: "automatic",
	define: { "process.env.NODE_ENV": '"production"' },
	plugins: [
		{
			name: "stand-in",
			setup(b) {
				b.onResolve({ filter: /^@earendil-works\/pi-roam\// }, () => ({ path: "host", namespace: "stub" }));
				b.onLoad({ filter: /.*/, namespace: "stub" }, () => ({ contents: host, resolveDir: process.cwd() }));
			},
		},
	],
});
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_BIN });
try {
	const page = await browser.newPage({ hasTouch: true });
	page.setDefaultTimeout(4000);
	const errors = [];
	page.on("pageerror", (e) => {
		console.error(e);
		errors.push(e);
	});
	await page.route("**/*", (r) =>
		r.request().url() === "https://test.invalid/"
			? r.fulfill({
					contentType: "text/html",
					body: "<!doctype html><style>:root{--semantic-font-family-ui:var(--primitive-font-family-sans-serif)} *{box-sizing:border-box}</style><main></main>",
				})
			: r.abort(),
	);
	async function mount() {
		await page.goto("https://test.invalid/");
		await page.addStyleTag({ content: result.outputFiles.find((f) => f.path.endsWith(".css")).text });
		await page.addStyleTag({
			content: ":root{--semantic-font-family-ui:var(--primitive-font-family-sans-serif)!important}",
		});
		await page.addScriptTag({ content: result.outputFiles.find((f) => f.path.endsWith(".js")).text });
		await page.locator("#composer").waitFor({ state: "attached" });
		assert.equal(await page.locator("#composer button, #composer [role=button]").count(), 0);
		await click("Test gallery");
	}
	const tab = (name) => page.getByRole("tab", { name, exact: true }).click();
	const click = (name) => page.getByRole("button", { name, exact: true }).first().click();
	const expect = (text) => page.getByText(text, { exact: true }).first().waitFor();
	await mount();
	await page.keyboard.press("Escape");
	const testReviews = async () => {
		const initial = await page.evaluate(() => window.draft);
		const add = page.getByRole("button", { name: "Add to reply", exact: true });
		await page.setViewportSize({ width: 360, height: 800 });
		await page.evaluate(() => window.show(window.reviews.decision({ title: "Report", questions: [
			{ prompt: "When?", options: ["Now", "Tomorrow"], recommendation: { option: "Now", reason: "Fresh data" } },
			{ prompt: "Formats?", options: ["CSV", "JSON"], multiple: true },
		] }).fence));
		await expect("Fresh data");
		assert.equal(await add.count(), 0);
		await page.getByText("Tomorrow", { exact: true }).tap();
		await click("CSV");
		await click("Clear choice 1");
		assert.equal(await add.count(), 0);
		await page.getByText("Tomorrow", { exact: true }).tap();
		await page.getByLabel("Other answer or note 1").fill("at noon");
		await add.waitFor();
		assert.equal(await page.evaluate(() => window.draft), initial);
		await add.click();
		const first = initial + "Decisions: Report\n1. When? Tomorrow — at noon\n2. Formats? CSV";
		assert.equal(await page.evaluate(() => window.draft), first);
		await page.setViewportSize({ width: 980, height: 800 });
		await page.evaluate(() => window.show(window.reviews.plan({ title: "Plan", steps: [
			{ id: "a", text: "Prepare" }, { id: "b", text: "Review", previous: "Read", dependsOn: ["a"] },
		] }).fence));
		await page.getByText("Compare revision", { exact: true }).click();
		await expect("Read");
		const toggle = page.getByRole("switch", { name: "a: Prepare" });
		await toggle.press("Space");
		await expect("b needs a. Include prerequisites or exclude b.");
		assert.equal(await add.count(), 0);
		await toggle.click();
		await page.getByText("Edit or comment on b", { exact: true }).click();
		await page.getByLabel("Step b", { exact: true }).fill("Verify");
		await page.getByLabel("Comment b", { exact: true }).fill("twice");
		assert.equal(await page.evaluate(() => window.draft), first);
		await add.click();
		assert.equal(await page.evaluate(() => window.draft), first + "Plan feedback: Plan\nInclude a: Prepare\nInclude b: Verify — twice");
		await page.evaluate(value => { window.show(null); window.draft = value; }, initial);
		await page.locator("article").waitFor({ state: "detached" });
		assert.deepEqual(errors, []);
	};
	await testReviews();
	const testCompact = async () => {
		const initial = await page.evaluate(() => window.draft);
		const showCards = (...cards) => page.evaluate(items => window.show(items.map(card =>
			"```genui\n" + JSON.stringify(card) + "\n```").join("\n\n")), cards);
		await page.setViewportSize({ width: 360, height: 750 });
		await showCards(
			{ kind: "decision", title: "Schedule", questions: [{ prompt: "When?", options: ["Monday", "Friday"] }] },
			{ kind: "analysis", title: "Sales", dimensions: ["Region", "Channel"], measure: "Revenue", currency: "USD",
				rows: [["East", "Online", "0.10"], ["East", "Store", "0.20"], ["West", "Online", "-0.05"]] },
			{ kind: "research", title: "Evidence", findings: [{ claim: "Sales improved", support: "Inference",
				source: "Example report", evidence: "Only two days sampled" }] }
		);
		await expect("Revenue: USD 0.25 · 3 of 3 rows");
		await page.getByLabel("Split columns", { exact: true }).click();
		await page.getByRole("option", { name: "Region", exact: true }).click();
		await expect("Revenue (USD) by Channel and Region");
		await click("Filter Region: East");
		await expect("Revenue: USD 0.30 · 2 of 3 rows");
		await page.getByText("Selected rows (2)", { exact: true }).click();
		assert.equal(await page.getByRole("table", { name: "Selected rows", exact: true }).locator("tbody tr").count(), 2);
		await click("Include slice in preview");
		await click("Clear Region filter");
		await expect("Revenue: USD 0.25 · 3 of 3 rows");
		await page.getByText("Monday", { exact: true }).tap();
		await click("Include in combined reply");
		await page.getByLabel("Comment 1", { exact: true }).fill("Check a full week");
		await page.getByRole("button", { name: "Include in combined reply" }).last().click();
		const preview = page.getByRole("region", { name: "Reply preview" });
		assert.equal(await preview.locator("pre").count(), 3);
		await click("Remove card 1");
		assert.equal(await preview.locator("pre").count(), 2);
		assert.equal(await page.evaluate(() => window.draft), initial);
		await page.setViewportSize({ width: 960, height: 800 });
		await click("Add preview to draft");
		assert.equal(await page.evaluate(() => window.draft), initial + "Sales\nRegion: East\nRevenue: USD 0.30 · 2 of 3 rows\n\nResearch feedback: Evidence\nComment: Sales improved [Example report] — Check a full week");
		await preview.waitFor({ state: "detached" });
		await page.route("https://test.invalid/picture", route => route.fulfill({ contentType: "image/png",
			body: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=", "base64") }));
		await showCards({ kind: "media", source: "working", path: "assets/plot.png", alt: "Plot" });
		await expect("Load preview");
		assert.deepEqual(await page.evaluate(() => window.fileCalls), []);
		await click("Load preview");
		await page.getByRole("img", { name: "Plot" }).evaluate(image => image.decode());
		assert.deepEqual(await page.evaluate(() => window.fileCalls), ["/project/assets/plot.png", "once"]);
		await click("Hide preview");
		// Encode a tiny silent video in Chromium; no external fixture or service.
		const movie = await page.evaluate(async () => {
			const canvas = document.createElement("canvas");
			canvas.width = canvas.height = 32;
			const stream = canvas.captureStream(10);
			const recorder = new MediaRecorder(stream, { mimeType: "video/webm" });
			const chunks = [];
			recorder.ondataavailable = event => chunks.push(event.data);
			const stopped = new Promise(resolve => { recorder.onstop = resolve; });
			recorder.start();
			for (let frame = 0; frame < 4; frame++) {
				canvas.getContext("2d").fillRect(frame * 8, 0, 8, 32);
				await new Promise(resolve => setTimeout(resolve, 110));
			}
			recorder.stop();
			await stopped;
			stream.getTracks().forEach(track => track.stop());
			return Array.from(new Uint8Array(await new Blob(chunks).arrayBuffer()));
		});
		await page.route("https://test.invalid/movie", route => route.fulfill({ contentType: "video/webm", body: Buffer.from(movie) }));
		await showCards({ kind: "media", source: "uploads", path: "clip.webm" });
		await expect("clip.webm");
		await click("Load preview");
		await page.waitForFunction(() => document.querySelector("video")?.readyState >= 1);
		const player = page.locator("video");
		assert.ok(await player.evaluate(v => v.controls && !v.autoplay && v.paused));
		await player.evaluate(v => v.play());
		await player.evaluate(v => v.pause());
		assert.deepEqual(await page.evaluate(() => window.fileCalls.slice(-2)), ["/data/uploads/s/clip.webm", "hour"]);
		await showCards({ kind: "media", source: "working", path: "link.png" });
		await expect("link.png");
		await click("Load preview");
		await expect("Preview unavailable. Check the file and your Files access.");
		assert.equal(await page.evaluate(() => window.fileCalls.at(-1)), "/project/link.png");
		await page.evaluate(value => { window.show(null); window.draft = value; }, initial);
		await page.locator("article").waitFor({ state: "detached" });
		assert.deepEqual(errors, []);
	};
	await testCompact();
	const diagram = source => page.evaluate(spec => window.show("```ui\n" + spec + "\n```"), source);
	await page.evaluate(() => { window.waitForPele = new Promise(resolve => window.releasePele = resolve); });
	await diagram('Diagram(`flowchart LR\nsun[Sun] --> leaf[Leaf]`, {leaf:"Makes sugar"})');
	const rendering = page.getByRole("status", {name:"Drawing diagram"});
	await rendering.waitFor();
	assert.equal(await page.locator("[data-code-snippet]:visible").count(), 0);
	await page.evaluate(() => window.releasePele());
	await rendering.waitFor({state:"hidden"});
	const leaf = page.getByRole("button", {name:"Leaf", exact:true});
	await leaf.click();
	await expect("Makes sugar");
	await page.setViewportSize({width:360,height:700});
	await leaf.press("Enter");
	await page.getByText("Makes sugar", {exact:true}).waitFor({state:"hidden"});
	await diagram('Diagram(`sequenceDiagram\nReader->>Library: Request book`, {Library:"Loans"})');
	await page.locator('svg .pele-node[data-id="Library"][role="button"]').first().tap();
	await expect("Loans");
	await diagram('Diagram(`pie title Fruit\n"Apples" : 3\n"Pears" : 2`)');
	await page.locator('[data-state="drawn"] svg').filter({hasText:'Apples'}).first().waitFor();
	// A tall graph should scroll with the transcript, not inside a clipped preview.
	await diagram('Diagram(`flowchart TD\nA --> B --> C --> D --> E --> F --> G --> H --> I --> J[Last node]`, {J:"Reached the end"})');
	const lastNode = page.getByRole("button", {name:"Last node", exact:true});
	for (const width of [860, 360]) {
		await page.setViewportSize({width, height:700});
		await lastNode.scrollIntoViewIfNeeded();
		assert.ok(await lastNode.evaluate(node => {
			const svg = node.closest("svg");
			const drawing = svg.closest("figure").parentElement;
			return svg.getBoundingClientRect().height > 512 && drawing.scrollHeight <= drawing.clientHeight + 1;
		}), `Nested scroll in tall diagram at ${width}px`);
		await lastNode.tap();
		await expect("Reached the end");
		await lastNode.press("Enter");
	}
	await diagram('Diagram("not a diagram")');
	await page.locator('[data-state="source"]').filter({hasText:"not a diagram"}).first().waitFor();
	assert.deepEqual(errors, []);
	await page.setViewportSize({width:1280,height:720});
	await mount();
	await expect("$290");
	const slider = page.getByRole("slider").first();
	await slider.press("ArrowRight");
	await slider.press("ArrowRight");
	await expect("$348");
	await click("Basic");
	await expect("$144");
	assert.equal(await page.evaluate(() => window.draft), "existing: ");
	await mount();
	await expect("$144");
	await click("Add to reply");
	assert.equal(await page.evaluate(() => window.draft), "existing: Plan: Basic\nSeats: 12");
	await click("Test gallery");
	await page.getByText("UI options", { exact: true }).first().click();
	await click("Reset");
	await expect("$290");
	await tab("Recent answers");
	await expect("Between");
	assert.equal(await page.getByRole("slider").count(), 2);
	assert.equal(await page.getByLabel("Assistant answer").count(), 0);
	await click("Basic");
	await expect("$120");
	await expect("$290");
	await page.keyboard.press("Escape");
	await page.getByRole("dialog").waitFor({ state: "hidden" });
	await page.getByRole("button", { name: "Test gallery" }).press("Enter");
	await tab("Components");
	for (const width of [1100, 360]) {
		await page.setViewportSize({ width, height: 740 });
		if (width === 360) await page.getByText("Back to examples").waitFor();
		await page.emulateMedia({ colorScheme: width === 360 ? "dark" : "light" });
		for (const name of ["Reading progress", "Weekly traffic", "Event RSVP", "Trip outline", "Seat estimate"]) {
			if (width === 360 && (await page.getByText("Back to examples").isVisible())) {
				await click("Back to examples");
				assert(await page.locator("[data-example]:focus").count());
			}
			await page.getByText(name, { exact: true }).click();
			if (width === 360) assert(await page.locator("[data-back]:focus").count());
			assert.equal(await page.getByRole("alert").count(), 0, name);
			assert(await page.getByRole("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth + 1), name + " overflow");
			if (process.env.CAPTURE && ["Weekly traffic", "Seat estimate"].includes(name)) {
				await page
					.getByRole("dialog")
					.screenshot({ path: `${process.env.CAPTURE}/${width}-${name}.png`, animations: "disabled" });
			}
			if (name === "Event RSVP" && width === 360) {
				await page.getByLabel("First name").fill("Avery");
				await page.getByRole("switch").tap();
				await page.getByRole("combobox").click();
				await page.getByRole("option", { name: "Sunday" }).click();
				await page.getByText("Preview reply", { exact: true }).first().click();
				await page.getByText(/Day: Sunday/).waitFor();
				await page.getByText(/Bringing a guest: Yes/).waitFor();
			}
			if (name === "Weekly traffic")
				assert.equal(await page.locator('svg[aria-hidden=true][viewBox^="0 0 480"]').count(), 2);
			if (name === "Reading progress") {
				await click("Next page");
				await expect(width === 360 ? "14" : "13");
			}
		}
	}
	await click("Edit example");
	const activeTab = page.getByRole("tab", { selected: true });
	assert.equal(await activeTab.innerText(), "Playground");
	assert(await activeTab.evaluate((el) => el === document.activeElement));
	await activeTab.press("ArrowLeft");
	await page.keyboard.press("Enter");
	assert.equal(await activeTab.innerText(), "Components");
	await tab("Playground");
	const input = page.getByLabel("UI source or Markdown");
	await input.fill('```ui\nText(\n```\n\n```ui\nMetric("Still works", "42")\n```');
	await click("Preview");
	await expect("Cannot render this block");
	await expect("Still works");
	await input.fill('> ```ui\n> Text("quoted")\n> ```\n\n```ui\nText("open")');
	await click("Preview");
	assert.equal(await page.getByLabel("Interactive UI").count(), 0);
	for (const field of [
		"$x = 99\nSlider($x,1,10)",
		"$x = 2\nSlider($x,1,9,step: 2)",
		'$x = "Z"\nSelect($x,["A","B"])',
	]) {
		const [init, control] = field.split("\n");
		await input.fill(`${init}\nForm([${control}])`);
		await click("Preview");
		await expect("Cannot render this block");
		assert.equal(await page.getByRole("button", { name: "Add to reply" }).count(), 0);
	}
	await input.fill('Form([Text("No fields")])');
	await click("Preview");
	assert(await page.getByRole("button", { name: "Add to reply" }).isDisabled());
	await input.fill('Text("' + "X".repeat(512) + '")');
	await click("Preview");
	await page.evaluate(() => {
		document.body.style.zoom = "1.2";
	});
	assert(await page.getByRole("dialog").evaluate((d) => d.scrollWidth <= d.clientWidth + 1));
	await tab("Recent answers");
	await expect("Between");
	await tab("Components");
	await page.evaluate(() => {
		window.savedEntries = window.entries;
		window.entries = [];
	});
	await tab("Recent answers");
	await page.getByText(/No UI blocks/).waitFor();
	await click("Insert prompt");
	assert.match(await page.evaluate(() => window.draft), /complete top-level fenced ui/);
	await page.getByRole("dialog").waitFor({ state: "hidden" });
	await page.evaluate(() => {
		window.draft = "keep ";
		window.entries = savedEntries;
		window.show(window.example, true, false);
	});
	await expect("$120");
	assert.equal(await page.getByRole("button", { name: "Add to reply" }).count(), 0);
	await page.evaluate(() => window.show(window.example));
	await page.getByText("Add to reply").first().waitFor();
	await expect("$290");
	assert.equal(await page.getByRole("slider").count(), 2);
	assert.equal(await page.locator("[data-code-snippet]:visible").count(), 0);
	for (const width of [360, 760]) {
		await page.evaluate(() => {
			document.body.style.zoom = "1";
		});
		await page.setViewportSize({ width, height: 850 });
		await page.emulateMedia({ colorScheme: width === 360 ? "dark" : "light" });
		const card = page.getByLabel("Interactive UI").first();
		assert(await card.evaluate((e) => e.scrollWidth <= e.clientWidth + 1));
		if (process.env.CAPTURE) await card.screenshot({ path: `${process.env.CAPTURE}/${width}-inline.png` });
	}
	await click("Pro");
	await click("Test gallery");
	await tab("Recent answers");
	const dialog = page.getByRole("dialog");
	await dialog.getByText("Between").waitFor();
	assert.equal(await dialog.getByText("$290").count(), 2);
	await dialog.getByText("Basic", { exact: true }).first().click();
	await page.keyboard.press("Escape");
	await dialog.waitFor({ state: "hidden" });
	await expect("$120");
	await click("Add to reply");
	assert.equal(await page.evaluate(() => window.draft), "keep Plan: Basic\nSeats: 10");
	await page.evaluate(() => window.show(window.example, true, false));
	await page.getByRole("button", { name: "Add to reply" }).first().waitFor({ state: "detached" });
	await page.evaluate(() => window.show(window.example, false));
	await page.locator("[data-code-snippet]:visible").first().waitFor();
	assert.equal(await page.getByRole("slider").count(), 0);
	await page.evaluate(() => window.show(window.example.replaceAll("```ui", "```ts")));
	await page.locator("article[data-transcript-answer=final]").waitFor();
	assert.equal(await page.getByRole("slider").count(), 0);
	await page.evaluate(() => window.show(window.example));
	await expect("$120");
	await page.evaluate(() => window.show(null));
	await page.locator("article").waitFor({ state: "detached" });
	await page.evaluate(() => {
		window.partial = window.example.split("Between")[0];
		window.stream(window.partial.slice(0, -3));
	});
	const loading = page.getByRole("status", {name:"Building preview"});
	await loading.waitFor();
	assert.equal(await page.locator("[data-code-snippet]:visible").count(), 0);
	assert.equal(await slider.count(), 0);
	await page.evaluate(() => window.stream("```ui\nDiagram(`flowchart TD\nA --> B"));
	const drawing = page.getByRole("status", {name:"Drawing diagram"});
	await drawing.waitFor();
	await drawing.evaluate(el => window.loader = el);
	assert.equal(await drawing.textContent(), "");
	const placeholders = drawing.locator('[aria-hidden="true"] > span');
	for (const reducedMotion of ["reduce", "no-preference"]) {
		await page.emulateMedia({reducedMotion});
		assert.equal(await placeholders.count(), 3);
		assert(await placeholders.evaluateAll(nodes => nodes.every(n => n.offsetWidth > 0 && n.offsetHeight === 36)));
	}
	// The host paints Markdown and delivers live tokens on separate clocks.
	for (const [live, painted] of [["B --> C", "B"], ["B --> C", "B --> C --> D"]]) {
		await page.evaluate(([live, painted]) => {
			const prefix = "```ui\nDiagram(`flowchart TD\nA --> ";
			window.stream(prefix + live);
			window.show(prefix + painted, false);
		}, [live, painted]);
		await page.evaluate(() => new Promise(done => requestAnimationFrame(() => requestAnimationFrame(() => done(true)))));
		assert(await page.evaluate(() => window.loader.isConnected && window.loader.getClientRects().length > 0), "Loader flickered between tokens");
		assert.equal(await page.locator("[data-code-snippet]:visible").count(), 0);
	}
	await page.evaluate(() => window.stream("```ui\nDiagram(`flowchart TD\nA --> B --> C"));
	await page.waitForFunction(() => document.querySelector("[data-code-snippet] code")?.textContent.endsWith("C"));
	assert(await drawing.evaluate(el => el === window.loader));
	await page.evaluate(() => window.stream("```ui\nDiagram(`flowchart TD\nA --> B --> C`)\n```\n"));
	await page.locator("svg .pele-node").first().waitFor();
	await drawing.waitFor({state:"hidden"});
	await page.evaluate(() => window.stream(window.partial.slice(0, -3)));
	await loading.waitFor();
	await page.evaluate(() => {
		window.live = undefined;
		window.show(window.partial.slice(0, -3));
	});
	await loading.waitFor({state:"hidden"});
	await page.locator("[data-code-snippet]:visible").first().waitFor();
	await page.evaluate(() => window.stream(window.partial, "user"));
	await loading.waitFor({state:"hidden"});
	await page.getByText("Before", { exact: true }).waitFor();
	assert.equal(await slider.count(), 0);
	await page.evaluate(() => {
		window.anchor = "entry:2";
		window.stream(window.partial + "Old note");
	});
	await expect("Old note");
	assert.equal(await slider.count(), 0);
	await page.evaluate(() => {
		window.anchor = undefined;
		window.stream(window.partial + "Still");
	});
	await slider.waitFor();
	await click("Basic");
	await expect("$120");
	await slider.evaluate((e) => (window.originalSlider = e));
	await page.evaluate(() => window.stream(window.partial + "Still writing"));
	await expect("Still writing");
	assert(await slider.evaluate((e) => e === window.originalSlider));
	await page.evaluate(() => {
		window.live = undefined;
		window.show(window.partial + "Finished");
	});
	await expect("Finished");
	await expect("$120");
	assert.equal(await page.getByRole("slider").count(), 1);
	await page.evaluate(() => window.show(null));
	await page.locator("article").waitFor({ state: "detached" });
	const original = await page.evaluate(() => window.draft);
	await page.evaluate(() => {
		document.body.style.zoom = "1";
		window.audit();
	});
	const search = page.getByLabel("Filter components");
	const heading = page.locator("[data-title]");
	const blocked = [];
	page.on("request", (r) => {
		if (/^https?:/.test(r.url())) blocked.push(r.url());
	});
	await page.setViewportSize({ width: 861, height: 1330 });
	const hostPane = page.locator("[data-pane-body]");
	const calendar = page.locator('[data-specimen="Calendar"]');
	await calendar.evaluate((el) => el.scrollIntoView({ block: "center" }));
	await calendar.click();
	const paneState = () =>
		hostPane.evaluate((el) => {
			const pane = el.querySelector("[data-coding-view]").firstElementChild;
			return {
				outer: el.scrollTop,
				list: pane.firstElementChild.scrollTop,
				preview: pane.lastElementChild.scrollTop,
				excess: el.scrollHeight - el.clientHeight,
			};
		});
	const initial = await paneState();
	assert.equal(initial.outer, 0, "scrolling the catalog moved the entire host pane");
	assert(initial.list > 0 && initial.excess <= 1 && initial.preview === 0);
	assert(await heading.evaluate((el) => el.getBoundingClientRect().top >= 0));
	await page.locator('[data-specimen="Chart"]').click();
	await heading.evaluate((el) => (el.parentElement.parentElement.scrollTop = 420));
	const chart = await paneState();
	assert(chart.preview > 0 && chart.list === initial.list && chart.outer === 0);
	await calendar.click();
	assert.deepEqual(await paneState(), initial);
	if (process.env.CAPTURE) await hostPane.screenshot({ path: `${process.env.CAPTURE}/calendar-scroll.png` });
	for (const [width, theme] of [
		[980, "light"],
		[320, "dark"],
	]) {
		await page.setViewportSize({ width, height: 800 });
		await page.emulateMedia({ colorScheme: theme });
		await search.waitFor();
		if (width === 320) await heading.waitFor({ state: "hidden" });
		const rows = page.locator("[data-specimen]");
		const names = await rows.allTextContents();
		assert.deepEqual(names.sort(), Object.keys(registry).sort());
		for (const name of names) {
			const row = page.locator(`[data-specimen="${name}"]`);
			await row.tap();
			await heading.filter({ hasText: new RegExp("^" + name + "$") }).waitFor();
			assert.deepEqual(await page.getByRole("alert").allTextContents(), [], name);
			const samples = page.getByLabel("Interactive UI");
			assert.equal(await samples.count(), specimens[name].length - 1);
			assert(await samples.evaluateAll((els) => els.every((el) => el.scrollWidth <= el.clientWidth + 1)), name);
			if (name === "Table") {
				const table = samples.first().getByRole("table");
				assert(
					await table.getByText("Delayed", { exact: true }).evaluate((el) => el.clientHeight < 32),
					"Badge broke across lines",
				);
			}
			if (name === "Table")
				assert(
					await samples
						.last()
						.getByRole("table")
						.evaluate((el) => el.parentElement.scrollWidth <= el.parentElement.clientWidth + 1),
				);
			if (process.env.CAPTURE)
				await heading
					.locator("../..")
					.screenshot({ path: `${process.env.CAPTURE}/${width}-${name}.png`, animations: "disabled" });
			if (name === "Slider") {
				const widget = samples.first();
				const slider = widget.getByRole("slider");
				const before = Number(await slider.inputValue());
				await slider.press("ArrowRight");
				await widget.getByText("$" + (before + 1) * 12, { exact: true }).waitFor();
			}
			if (name === "OptionCards") {
				assert.equal(await samples.first().locator("canvas:visible").count(), 2);
			}
			if (name === "Snippet") {
				await samples
					.first()
					.locator("pre")
					.filter({ hasText: /const tickets = 12/ })
					.first()
					.waitFor();
			}
			if (name === "Progress") {
				assert.equal(await samples.first().getByRole("progressbar").count(), 4);
			}
			if (name === "CalendarHeatmap") {
				const chart = samples.first().getByRole("group").first();
				await chart.locator('button[aria-pressed="true"]').press("ArrowLeft");
				assert.equal(await chart.locator('button:focus[aria-pressed="true"]').count(), 1);
			}
			if (name === "Decision") {
				const widget = samples.first();
				await widget.getByLabel("Weight: Speed").fill("0");
				await widget.getByText("Tied for first").waitFor();
				await widget.getByRole("region", { name: "Decision" }).getByText("Reset", { exact: true }).tap();
				await widget.getByText("Ferry ranks first").waitFor();
			}
			if (name === "Status") {
				const widget = samples.first();
				await widget.getByRole("switch").tap();
				assert.equal(await widget.getByRole("progressbar").count(), 2);
			}
			if (name === "Tests") {
				const widget = samples.first();
				await widget.getByText("1 passed", { exact: true }).tap();
				assert.equal(await widget.locator("summary").filter({ hasText: "rolls over at noon" }).count(), 0);
			}
			if (name === "Gallery") {
				const widget = samples.first();
				await widget.getByLabel("View 1: Launch").tap();
				await widget.getByText("Back to gallery").tap();
			}
			if (name === "Compare") {
				const widget = samples.first();
				await widget.getByText("2 changed regions · 2% of pixels differ").waitFor();
				await widget.getByText(/1,152 of 57,600/).waitFor();
				await widget.getByText("Inspect changes").tap();
				await widget.getByText("Fit", { exact: true }).tap();
				await widget.getByText("Wipe", { exact: true }).tap();
				await widget.getByRole("slider").press("ArrowRight");
				await widget.getByText("Difference", { exact: true }).tap();
				await widget.getByText(/White = changed/).waitFor();
			}
			if (name === "Map") {
				const map = samples.first();
				assert.equal(await map.locator("button[aria-pressed]:visible").count(), 5);
				await map.getByText("Start tour").tap();
				await map.getByText("End tour").waitFor();
				await map.getByRole("button", { name: "Next stop" }).tap();
				await map.getByText("Walk along the river to the tower.", { exact: true }).waitFor();
				await map.getByText("All stops").tap();
				assert.equal(await map.getByRole("link").count(), 5);
			}
			if (name === "Json") {
				const tree = samples.first();
				await tree.getByText("Expand all").tap();
				await tree.getByText("Collapse all").tap();
				await tree.getByLabel("Expand $.sample", { exact: true }).tap();
				await tree.getByLabel("More actions for $.sample.name", { exact: true }).tap();
				await page.getByRole("menuitem", { name: "Copy path" }).waitFor();
				await page.keyboard.press("Escape");
			}
			if (name === "Stepper") {
				const spin = page.getByRole("spinbutton").first();
				const value = Number(await spin.getAttribute("aria-valuenow"));
				await spin.press("ArrowUp");
				assert.equal(Number(await spin.getAttribute("aria-valuenow")), value + 1);
			}
			if (name === "Swatches")
				assert(
					await samples
						.first()
						.getByText("Harbour", { exact: true })
						.evaluate((el) => el.getBoundingClientRect().height < 48),
				);
			if (name === "Coverage") await expect("calendar/interval.ts");
			if (name === "Dependencies") await expect("time-grid");
			if (name === "Text") {
				await samples.first().getByText("Edit example").click();
				const code = page.getByLabel("Example source").first();
				await code.fill('Text("**Test formatting** ![offline](https://example.invalid/disabled.png)")');
				await click("Preview changes");
				await expect("Test formatting");
				await code.fill('Json(Load("sample.json"))');
				await click("Preview changes");
				await page.getByLabel("sample.json").fill('{"offline":true}');
				await click("Preview with pasted data");
				assert.equal(await page.getByRole("alert").count(), 0);
				await click("Restore example");
			}
			if (name === "Button") {
				await click("Add stop");
				await expect(width === 980 ? "1" : "2");
				await click("Add to reply");
				await expect("Simulated reply: Let's take the coastal route.");
			}
			if (width === 320) {
				await page.keyboard.press("Escape");
				await row.waitFor();
				assert(await row.evaluate((el) => el === document.activeElement));
			}
		}
		await search.fill("no such component");
		await expect("No matching components");
		await search.fill("Stepper");
		assert.equal(await rows.count(), 1);
		await search.fill("");
	}
	await page.locator('[data-specimen="Card"]').click();
	await click("Next component");
	await expect("Row");
	await click("Previous component");
	await expect("Card");
	assert.deepEqual(blocked, []);
	assert.equal(await page.evaluate(() => window.draft), original);
	assert.deepEqual(errors, []);
	console.log("Browser smoke passed");
} finally {
	await browser.close();
}
