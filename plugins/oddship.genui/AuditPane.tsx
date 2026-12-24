// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState } from "react";
import { ChevronRightIcon, ChoiceRow, RowHeading, RowList, useMe } from "@earendil-works/pi-roam/v1/web";
import type { SidePartProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { Button, Input, TextArea } from "./ui.tsx";
import { GenUI } from "./Inline.tsx";
import { specimens } from "./specimens.ts";
import { COMPONENTS, callSignature } from "./core/catalog.ts";
import css from "./audit.module.css";

const catalog = Object.keys(COMPONENTS) as (keyof typeof COMPONENTS)[];

const groups = [...new Set(catalog.map((name) => COMPONENTS[name].group))];
const names = groups.flatMap((group) => catalog.filter((name) => COMPONENTS[name].group === group));

export function AuditPane({ session, conversation }: SidePartProps<undefined>) {
	const me = useMe();
	const scope = JSON.stringify([me?.kind === "person" ? me.person : null, session, conversation]);
	return <Catalog key={scope} scope={scope} />;
}

function Catalog({ scope }: { scope: string }) {
	const [query, filter] = useState("");
	const [selected, select] = useState(names[0]);
	const [detail, open] = useState(false);
	const [narrow, resize] = useState(true);
	const root = useRef<HTMLDivElement>(null);
	const focus = useRef<string | null>(null);
	const matches = names.filter((name) =>
		`${name} ${COMPONENTS[name].group} ${name === "Compare" ? "image comparison image compare before after difference wipe overlay" : ""}`
			.toLowerCase()
			.includes(query.trim().toLowerCase()),
	);
	const current = matches.includes(selected) ? selected : matches[0];
	const position = matches.indexOf(current);
	function move(step: number) {
		const next = matches[position + step];
		if (!next) return;
		focus.current = "[data-title]";
		select(next);
		open(true);
	}
	useLayoutEffect(() => {
		const observer = new ResizeObserver(([entry]) => resize(entry.contentRect.width < 600));
		observer.observe(root.current!);
		return () => observer.disconnect();
	}, []);
	useLayoutEffect(() => {
		if (focus.current === "[data-title]" && !narrow) {
			root.current?.querySelector<HTMLElement>(`[data-specimen="${current}"]`)?.scrollIntoView({ block: "nearest" });
		}
		if (focus.current) root.current?.querySelector<HTMLElement>(focus.current)?.focus();
		focus.current = null;
	}, [detail, current, narrow]);
	function back() {
		focus.current = `[data-specimen="${current}"]`;
		open(false);
	}
	return (
		<div
			className={css.pane}
			ref={root}
			onKeyDown={(event) => {
				if (event.key === "Escape" && !event.defaultPrevented && narrow && detail) {
					event.stopPropagation();
					back();
				}
			}}
		>
			{(!narrow || !detail || !current) && (
				<div className={css.list}>
					<details className={css.coverage}>
						<summary>
							{names.length} components · {groups.length} groups
						</summary>
						<p>
							Local previews only. Replies stay here. Files, web services and live project data are not fetched. Media
							and graphics support is limited.
						</p>
					</details>
					<div className={css.filter}>
						<Input
							aria-label="Filter components"
							placeholder="Filter components"
							value={query}
							onValueChange={(value) => {
								filter(value);
								open(false);
							}}
						/>
					</div>
					{!current && <p role="status">No matching components</p>}
					{groups.map((group) => {
						const items = matches.filter((name) => COMPONENTS[name].group === group);
						return (
							items.length > 0 && (
								<div key={group}>
									<RowHeading>{group}</RowHeading>
									<RowList>
										{items.map((name) => (
											<ChoiceRow
												key={name}
												Icon={undefined}
												name={name}
												data={{ "data-specimen": name }}
												current={!narrow && current === name}
												end={narrow ? <ChevronRightIcon /> : undefined}
												onChoose={() => {
													if (narrow) focus.current = "[data-back]";
													select(name);
													open(true);
												}}
											/>
										))}
									</RowList>
								</div>
							)
						);
					})}
				</div>
			)}
			{current && (!narrow || detail) && (
				<div className={css.samples} key={current}>
					{narrow && (
						<Button data-back="" hierarchy="tertiary" onClick={back}>
							Back to components
						</Button>
					)}
					<div className={css.pager}>
						<span className={css.group}>{COMPONENTS[current].group} /</span>
						<h2 data-title="" tabIndex={-1}>
							{current}
						</h2>
						{matches.length > 1 && (
							<>
								<Button
									hierarchy="tertiary"
									aria-label="Previous component"
									disabled={position === 0}
									onClick={() => move(-1)}
								>
									Previous
								</Button>
								<Button
									hierarchy="tertiary"
									aria-label="Next component"
									disabled={position === matches.length - 1}
									onClick={() => move(1)}
								>
									Next
								</Button>
							</>
						)}
					</div>
					<div className={css.about}>
						<code className={css.signature}>{callSignature(current, COMPONENTS[current])}</code>
						<small>
							{specimens[current].length - 1} {specimens[current].length === 2 ? "example" : "examples"}
						</small>
					</div>
					{specimens[current].slice(1).some(needsPreview) && (
						<small className={css.caution}>Preview only. Replies stay in the gallery.</small>
					)}
					{specimens[current].slice(1).map((source, index) => (
						<Sample key={index} source={source} scope={`audit:${scope}:${current}:${index}`} />
					))}
				</div>
			)}
		</div>
	);
}

const needsPreview = (spec: string) => /\b(Send|Form|Button|FollowUps|Acceptance|Decision|Plan|Estimate)\(/.test(spec);
function Sample({ source, scope }: { source: string; scope: string }) {
	const [reply, preview] = useState("");
	const [edit, update] = useState(source);
	const [spec, display] = useState(source);
	return (
		<div className={css.example}>
			{needsPreview(spec) && !needsPreview(source) && <small>Preview only. Replies stay in the gallery.</small>}
			<GenUI
				source={spec}
				scope={scope}
				insert={preview}
				onReset={() => preview("")}
				editor={
					<div className={css.editor}>
						<TextArea
							aria-label="Example source"
							rows={6}
							monospace
							maxLength={20000}
							value={edit}
							onValueChange={update}
						/>
						<Button
							onClick={() => {
								preview("");
								display(edit);
							}}
						>
							Preview changes
						</Button>
						<Button
							hierarchy="tertiary"
							onClick={() => {
								preview("");
								update(source);
								display(source);
							}}
						>
							Restore example
						</Button>
					</div>
				}
			/>
			{reply && <output>Simulated reply: {reply}</output>}
		</div>
	);
}
