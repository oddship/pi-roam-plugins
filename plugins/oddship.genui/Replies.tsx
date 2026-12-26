// SPDX-License-Identifier: MIT
import { createContext, useContext } from "react";
import { Button, Stack } from "./ui.tsx";
import css from "./gallery.module.css";

// Context travels with React portals, never through a global active answer.
export const Contribution = createContext<((text: string) => void) | undefined>(undefined);
export function Include({ text }: { text: string }) {
	const offer = useContext(Contribution);
	if (!offer || !text.trim() || text.length > 8192) return null;
	return <Button onClick={() => offer(text)}>Include in combined reply</Button>;
}

type Part = { index: number; text: string };
export function ReplyPreview({ parts, remove, insert }: {
	parts: Part[];
	remove: (index: number) => void;
	insert?: (text: string) => void;
}) {
	if (!parts.length) return null;
	const reply = parts.map(part => part.text).join("\n\n");
	return (
		<section className={css.block} aria-label="Reply preview">
			<strong>Reply preview</strong>
			<small>These are snapshots. Include a card again to replace its text. Nothing has been sent.</small>
			{parts.map(({ index, text }) => (
				<Stack key={index}>
					<pre>{text}</pre>
					<div><Button hierarchy="tertiary" onClick={() => remove(index)}>Remove card {index + 1}</Button></div>
				</Stack>
			))}
			{reply.length > 8192 && <div role="alert">Reduce the reply to 8,192 characters.</div>}
			<div><Button disabled={!insert || reply.length > 8192} onClick={() => insert?.(reply)}>
				Add preview to draft
			</Button></div>
		</section>
	);
}
