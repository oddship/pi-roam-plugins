// SPDX-License-Identifier: MIT
import { useMemo } from "react";
import { readCard } from "./compact.ts";
import { GenUI } from "./Inline.tsx";
import { Analysis } from "./Analysis.tsx";
import { InlineMedia } from "./InlineMedia.tsx";
import css from "./gallery.module.css";

export function CompactCard({ source, scope, session, conversation, insert, offer }: {
	source: string;
	scope: string;
	session: string;
	conversation: string;
	insert?: (text: string) => void;
	offer?: (text: string) => void;
}) {
	const card = useMemo(() => readCard(source), [source]);
	if (card.kind === "review") return <GenUI source={card.source} scope={scope} insert={insert} />;
	return (
		<section className={css.block} aria-label="Interactive UI">
			{card.kind === "analysis" ? <Analysis data={card.data} offer={offer} /> :
				<InlineMedia data={card.data} session={session} conversation={conversation} />}
			<details className={css.options}><summary>Source</summary><pre>{source}</pre></details>
		</section>
	);
}
