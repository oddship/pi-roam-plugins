// SPDX-License-Identifier: MIT
import { Picker } from "./ui.tsx";
import { useEffect, useEffectEvent, useState } from "react";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { type MentionWhere } from "@earendil-works/pi-roam/v1/mentions";
import { type Access, type EntryRecord, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { InlineAnswer } from "./Inline.tsx";

export type GalleryProps = { scope: string; where: MentionWhere; insert: (text: string) => void };
type Reader = Access<typeof AgentConversation, "read">;
type Answer = { id: string; message: string; text: string };

// Only committed assistant output from this conversation. Never read thinking,
// user messages or tool content as DSL, even if the text contains a fence.
export function answers(entries: readonly EntryRecord[], where: MentionWhere) {
	const result: Answer[] = [];
	for (const entry of entries) {
		const msg = entry.model?.[0];
		if (
			entry.kind !== "pi.assistant" ||
			msg?.role !== "assistant" ||
			conversationKey(entry.conversationId) !== where.conversation
		)
			continue;
		const text = msg.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n\n");
		if (text.length <= 64000 && /^ {0,3}(`{3,}|~{3,})ui\s*$/m.test(text))
			// Match Pi Roam 1.10's AnswerFoot key; unknown timestamps stay isolated.
			result.push({
				id: String(entry.id),
				text,
				message: Number.isFinite(msg.timestamp) ? `a:${msg.timestamp}` : `entry:${entry.id}`,
			});
	}
	return result;
}

function Read({ reader, scope, where, insert }: GalleryProps & { reader: Reader }) {
	const { overlap } = useAction(reader);
	const load = useEffectEvent(overlap);
	const [loaded, set] = useState<{ reader: Reader; items?: Answer[] }>();
	const [index, select] = useState(0);
	useEffect(() => {
		let active = true;
		void load(async (ctx) => {
			const page = await reader.entries({ limit: 60, order: "descending" }, ctx);
			return answers(page.items as EntryRecord[], where);
		}).then((result) => {
			if (active) set({ reader, items: result.kind === "failed" ? undefined : result.value });
		});
		return () => {
			active = false;
		};
	}, [reader, scope]);
	if (loaded?.reader !== reader) return <p role="status">Looking for UI blocks…</p>;
	if (!loaded.items) return <p role="alert">Could not read recent answers.</p>;
	const item = loaded.items[index] ?? loaded.items[0];
	if (!item)
		return (
			<p>No UI blocks in the last 60 entries. Use Insert prompt to ask for one, then reopen GenUI after Pi replies.</p>
		);
	return (
		<>
			{loaded.items.length > 1 && (
				<Picker
					label="Assistant answer"
					index={index}
					choose={select}
					labels={loaded.items.map(({ id, text }) => `#${id} · ${text.slice(0, 60)}`)}
				/>
			)}
			<InlineAnswer key={item.message} {...item} role="assistant" scope={scope} insert={insert} />
		</>
	);
}

export function Recent(props: GalleryProps) {
	const { session, conversation } = props.where;
	const hold = useHeld(
		AgentConversation,
		session !== undefined && conversation !== undefined ? { session, conversation } : undefined,
		[],
	);
	if (hold.kind === "loading") return <p role="status">Loading conversation…</p>;
	const reader = hold.kind === "ready" && hold.held.can.read;
	return reader ? <Read {...props} reader={reader} /> : <p>Conversation unavailable.</p>;
}
