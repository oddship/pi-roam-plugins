// SPDX-License-Identifier: MIT
import { useLayoutEffect, useRef, useState, useSyncExternalStore } from "react";
import { createPortal } from "react-dom";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type LiveState, useHeld, useWatch, useMe } from "@earendil-works/pi-roam/v1/web";
import type { AnswerFootProps, ComposerButtonProps } from "@earendil-works/pi-roam/v1/web/transcript";
import { useMarkdownBlocks } from "@earendil-works/elanor-markdown/react";
import { CompactCard } from "./CompactCard.tsx";
import { Contribution, ReplyPreview } from "./Replies.tsx";
import { Boundary, fence, GenUI } from "./Inline.tsx";
import { LoadingPreview } from "./ui.tsx";
import css from "./gallery.module.css";

// Bind only the exact visible session/conversation. No dispatch to a global active composer.
const composers = new Map<Element, Pick<ComposerButtonProps, "where" | "insert">>();
const targetsChanged = new Set<() => void>();
function subscribe(notify: () => void) {
	targetsChanged.add(notify);
	return () => {
		targetsChanged.delete(notify);
	};
}
function notifyTargets() {
	for (const notify of targetsChanged) notify();
}
export function DraftTarget({ where, insert }: Pick<ComposerButtonProps, "where" | "insert">) {
	const ref = useRef<HTMLSpanElement>(null);
	useLayoutEffect(() => {
		const marker = ref.current;
		if (!marker) return;
		composers.set(marker, { where, insert });
		notifyTargets();
		return () => {
			composers.delete(marker);
			notifyTargets();
		};
	}, [where, insert]);
	return (
		<>
			<span hidden ref={ref} />
			<Stream where={where} marker={ref} />
		</>
	);
}

type Marker = { readonly current: HTMLSpanElement | null };
function Stream({ where, marker }: { where: ComposerButtonProps["where"]; marker: Marker }) {
	const me = useMe();
	const { session, conversation } = where;
	const hold = useHeld(AgentConversation, session && conversation ? { session, conversation } : undefined, []);
	const view = useWatch(hold.kind === "ready" ? hold.held.can.read?.view : undefined) as
		| { docs?: { "pi.live"?: LiveState } }
		| undefined;
	const message = view?.docs?.["pi.live"]?.generation?.message;
	if (
		me?.kind !== "person" ||
		message?.role !== "assistant" ||
		!Number.isFinite(message.timestamp) ||
		!Array.isArray(message.content)
	)
		return null;
	const markdown = message.content.flatMap((part) => (part?.type === "text" ? [part.text] : [])).join("\n\n");
	if (!eligible(markdown)) return null;
	const key = `a:${message.timestamp}`;
	return (
		<Fences
			key={JSON.stringify([session, conversation, key])}
			answer={{ key, markdown }}
			person={me.person}
			live={marker}
		/>
	);
}

function eligible(text: string) {
	return text.length <= 64000 && /^ {0,3}(`{3,}|~{3,})(?:gen)?ui\s*$/m.test(text);
}
function composer(article: Element) {
	const frame = article.closest("[data-coding-session]");
	const conversation = article.closest("[data-transcript]")?.getAttribute("data-transcript");
	if (!frame || !conversation) return;
	const targets = [...composers].filter(
		([marker, { where }]) =>
			marker.closest("[data-coding-session]") === frame &&
			where.session === frame.getAttribute("data-coding-session") &&
			where.conversation === conversation,
	);
	return targets.length === 1 ? targets[0]?.[1] : undefined;
}
type Placement = {
	compact: boolean; session: string; conversation: string;
	snippet: Element; pending: boolean; node: HTMLElement; source: string; scope: string; article: Element;
};

// Recheck identity on click, including when a transcript row has been recycled.
function targetOf(slot: Placement) {
	if (!slot.node.isConnected || slot.node.previousElementSibling !== slot.snippet) return;
	const target = composer(slot.article);
	if (target?.where.session === slot.session && target.where.conversation === slot.conversation) return target;
}

function MountedBlock({ placement, offer, multiple }: {
	placement: Placement; offer?: (text: string) => void; multiple: boolean;
}) {
	const { scope, source, session, conversation } = placement;
	const available = useSyncExternalStore(subscribe, () => !!targetOf(placement));
	if (placement.pending) return <section><LoadingPreview diagram={source === "diagram"} /></section>;
	const insert = available ? (text: string) => targetOf(placement)?.insert(text) : undefined;
	return (
		<Contribution.Provider value={multiple && available ? offer : undefined}>
			{placement.compact ? (
				<Boundary key={source} source={source}>
					<CompactCard {...{ scope, source, session, conversation, insert }} offer={available ? offer : undefined} />
				</Boundary>
			) : <GenUI scope={scope} source={source} insert={insert} />}
		</Contribution.Provider>
	);
}

function AnswerCards({ slots, live }: { slots: Placement[]; live: boolean }) {
	const [included, set] = useState(new Map<Placement, string>());
	const last = slots.at(-1);
	const available = useSyncExternalStore(subscribe, () => !!last && !!targetOf(last));
	const parts = slots.flatMap((slot, index) => {
		const text = included.get(slot);
		return text ? [{ index, text }] : [];
	});
	return <>{slots.map(slot => createPortal(<>
		<MountedBlock placement={slot} multiple={slots.length > 1}
			offer={live ? undefined : text => set(old => new Map(old).set(slot, text))} />
		{slot === last && !live && <ReplyPreview parts={parts}
			remove={i => set(old => { const next = new Map(old); next.delete(slots[i]); return next; })}
			insert={available ? text => {
				const target = targetOf(slot);
				if (!target || parts.some(p => targetOf(slots[p.index]) !== target)) return;
				target.insert(text);
				set(new Map());
			} : undefined} />}
	</>, slot.node, slot.scope))}</>;
}
// Pi Roam 1.10 uses the answer key as both row key and scroll anchor
// while writing. Committed notes instead have an entry anchor.
function streamingArticle(frame: Element, marker: Marker, key: string) {
	const rows = frame.querySelectorAll(`[data-row-key="${CSS.escape(key)}"][data-scroll-anchor="${CSS.escape(key)}"]`);
	if (rows.length !== 1) return;
	const article = rows[0]?.querySelector('article[data-transcript-answer="note"]');
	if (!article || !marker.current) return;
	const target = composer(article);
	if (target && target === composers.get(marker.current)) return article;
}

function Fences({ answer, person, live }: { answer: AnswerFootProps["answer"]; person: string; live?: Marker }) {
	const marker = useRef<HTMLSpanElement>(null);
	const { settled, open, growing } = useMarkdownBlocks(answer.markdown, { writing: !!live });
	const [slots, setSlots] = useState<Placement[]>([]);
	const current = useRef<Placement[]>([]);
	useLayoutEffect(
		() => () => {
			for (const slot of current.current) slot.node.remove();
			current.current = [];
		},
		[],
	);
	useLayoutEffect(() => {
		const frame = live?.current?.closest("[data-coding-session]");
		const found = [...settled, ...open].map((b) => {
			const node = fence(b, b === growing, true);
			return { start: b.start, compact: node?.language === "genui", source: node?.code, pending: !!node?.open };
		});
		function reconcile() {
			const article = live
				? frame && streamingArticle(frame, live, answer.key)
				: marker.current?.closest('article[data-transcript-answer="final"]');
			const md = article?.querySelector("[data-transcript-markdown]");
			const conversation = article?.closest("[data-transcript]")?.getAttribute("data-transcript");
			const next: Placement[] = [];
			if (article && md && conversation) {
				const session = article.closest("[data-coding-session]")?.getAttribute("data-coding-session");
				if (!session) return;
				const scope = JSON.stringify([person, session, conversation]);
				const snippets = [...md.querySelectorAll("[data-code-snippet]")];
				for (const { start, compact, source, pending } of found) {
					if (pending && !live) continue;
					if (!source || source.length > 20000 || next.length >= 12) continue;
					// Never guess when a quote or another language has identical content.
					const matches = snippets.filter((n) => n.querySelector(":scope > div > pre > code")?.textContent === source);
					const same = found.filter((b) => b.source === source);
					const id = JSON.stringify([scope, answer.key, start]);
					if (matches.length !== same.length) {
						// Live tokens and painted Markdown can lead one another. Keep only an
						// already matched loader, never mount or evaluate code on a mismatch.
						const loader = current.current.find(p => p.pending && p.scope === id);
						if (live && loader && loader.article === article && snippets.includes(loader.snippet)
							&& loader.node.previousElementSibling === loader.snippet) next.push(loader);
						continue;
					}
					const snippet = matches[same.findIndex((b) => b.start === start)];
					if (!snippet) continue;
					// Keep the progress indicator mounted as tokens arrive. Never evaluate partial code.
					const value = pending ? (/^\s*Diagram\s*\(/.test(source) ? "diagram" : "preview") : source;
					const prior = current.current.find(
						(p) => p.scope === id && p.compact === compact && p.pending === pending && p.source === value && p.node.previousElementSibling === snippet,
					);
					if (prior) next.push(prior);
					else {
						const node = snippet.ownerDocument.createElement("div");
						node.className = css.inlineSlot;
						snippet.after(node);
						next.push({ node, compact, session, conversation, snippet, pending, source: value, article, scope: id });
					}
				}
			}
			const old = current.current;
			if (old.length === next.length && old.every((slot, i) => slot === next[i])) return;
			for (const slot of old) if (!next.includes(slot)) slot.node.remove();
			current.current = next;
			setSlots(next);
		}
		if (!live || !found.some((b) => b.source)) return reconcile();
		// The host paints on its own frame clock, sometimes after our watch.
		if (!frame) return reconcile();
		// Parent layout effects register the draft target after this child.
		let active = true;
		const afterCommit = () =>
			queueMicrotask(() => {
				if (active) reconcile();
			});
		const unsubscribe = subscribe(afterCommit);
		afterCommit();
		const observer = new MutationObserver(reconcile);
		observer.observe(frame, {
			childList: true,
			characterData: true,
			subtree: true,
			attributeFilter: ["data-transcript-answer", "data-row-key", "data-scroll-anchor"],
		});
		return () => {
			active = false;
			unsubscribe();
			observer.disconnect();
		};
	}, [answer.key, person, settled, open, growing, live]);
	return (
		<>
			<span hidden ref={marker} />
			<AnswerCards slots={slots} live={!!live} />
		</>
	);
}
export function InlineFoot(props: AnswerFootProps) {
	const me = useMe();
	const text = props.answer.markdown;
	return (
		<>
			{me?.kind === "person" && eligible(text) && (
				<Fences key={props.answer.key} answer={props.answer} person={me.person} />
			)}
			<props.BuiltIn {...props} />
		</>
	);
}
