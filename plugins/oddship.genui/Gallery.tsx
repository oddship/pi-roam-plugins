// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from "react";
import { ChevronRightIcon, ChoiceRow, RowList } from "@earendil-works/pi-roam/v1/web";
import { Button, Tabs, TextArea } from "./ui.tsx";
import { examples } from "./registry.ts";
import { GenUI, InlineAnswer } from "./Inline.tsx";
import { Recent, type GalleryProps } from "./Recent.tsx";
import css from "./gallery.module.css";

const views = ["Components", "Playground", "Recent answers"] as const;
type Example = keyof typeof examples;
const names = Object.keys(examples) as Example[];
const descriptions: Record<Example, string> = {
	"Seat estimate": "Plan and price calculator",
	"Reading progress": "Counter and progress bar",
	"Weekly traffic": "Charts and table",
	"Event RSVP": "Form and reply preview",
	"Trip outline": "List and callout",
};

export function Gallery(props: GalleryProps) {
	const [tab, choose] = useState<string>(views[0]);
	const [name, select] = useState<Example>("Seat estimate");
	const [source, edit] = useState<string>(examples[name]);
	const [preview, show] = useState(source);
	const editorRequested = useRef(false);
	const gallery = useRef<HTMLDivElement>(null);
	const [narrow, resize] = useState(false);
	const [detail, open] = useState(false);
	const focus = useRef<"list" | "detail" | null>(null);
	useLayoutEffect(() => {
		const el = gallery.current!;
		const observe = new ResizeObserver(([entry]) => resize(entry.contentRect.width <= 580));
		observe.observe(el);
		return () => observe.disconnect();
	}, []);
	useLayoutEffect(() => {
		const current = gallery.current?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]');
		current?.scrollIntoView({ block: "nearest", inline: "nearest" });
		if (editorRequested.current && tab === views[1]) {
			editorRequested.current = false;
			current?.focus();
		}
	}, [tab, narrow]);
	useLayoutEffect(() => {
		if (!focus.current) return;
		const target = focus.current === "list" ? `[data-example="${names.indexOf(name)}"]` : "[data-back]";
		gallery.current?.querySelector<HTMLElement>(target)?.focus();
		focus.current = null;
	}, [detail, name]);
	return (
		<div className={css.gallery} ref={gallery}>
			<Tabs.Root className={css.tabs} value={tab} onValueChange={(next) => choose(String(next))}>
				<div className={css.tabStrip}>
					<Tabs.List aria-label="GenUI views">
						{views.map((title) => (
							<Tabs.Tab key={title} value={title}>
								{title}
							</Tabs.Tab>
						))}
						<Tabs.Indicator />
					</Tabs.List>
				</div>
				<Tabs.Panel className={css.panel} value={views[0]}>
					<div className={narrow ? undefined : css.layout}>
						{(!narrow || !detail) && (
							<RowList>
								{names.map((key, i) => (
									<ChoiceRow
										Icon={undefined}
										key={key}
										name={key}
										description={descriptions[key]}
										data={{ "data-example": String(i) }}
										current={!narrow && key === name}
										end={narrow ? <ChevronRightIcon /> : undefined}
										onChoose={() => {
											if (narrow) focus.current = "detail";
											select(key);
											open(true);
										}}
									/>
								))}
							</RowList>
						)}
						{(!narrow || detail) && (
							<div className={css.detail}>
								{narrow && (
									<Button
										data-back=""
										hierarchy="tertiary"
										onClick={() => {
											focus.current = "list";
											open(false);
										}}
									>
										Back to examples
									</Button>
								)}
								<GenUI scope={`${props.scope}:example:${name}`} source={examples[name]} insert={props.insert} />
								<Button
									onClick={() => {
										edit(examples[name]);
										show(examples[name]);
										editorRequested.current = true;
										choose(views[1]);
									}}
								>
									Edit example
								</Button>
							</div>
						)}
					</div>
				</Tabs.Panel>
				<Tabs.Panel className={css.panel} value={views[1]}>
					<TextArea
						aria-label="UI source or Markdown"
						monospace
						rows={8}
						maxLength={64000}
						value={source}
						onValueChange={edit}
					/>
					<div className={css.tools}>
						<Button onClick={() => show(source)}>Preview</Button>
						<small>Paste a spec or Markdown with fenced ui blocks.</small>
					</div>
					{/^ {0,3}(`{3,}|~{3,})/m.test(preview) ? (
						<InlineAnswer text={preview} message="preview" role="assistant" scope={props.scope} insert={props.insert} />
					) : (
						<GenUI source={preview} scope={`${props.scope}:playground`} insert={props.insert} />
					)}
				</Tabs.Panel>
				<Tabs.Panel className={css.panel} value={views[2]}>
					<Recent {...props} />
				</Tabs.Panel>
			</Tabs.Root>
			<small>Edits stay in this tab. Add to reply never sends. Don’t enter secrets.</small>
		</div>
	);
}
