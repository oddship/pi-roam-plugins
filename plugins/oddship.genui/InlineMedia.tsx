// SPDX-License-Identifier: MIT
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { Files } from "@earendil-works/pi-roam/v1/files";
import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import { type PlainAccess, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { useConversationLocation } from "@earendil-works/pi-roam/v1/web/sessions";
import { useEffect, useEffectEvent, useState } from "react";
import { type Media, video } from "./media.ts";
import { Button } from "./ui.tsx";
import css from "./InlineMedia.module.css";

type Props = { data: Media; session: string; conversation: string };
type Target = { data: Media; workspace: SessionId; chosen: Location };

export function InlineMedia({ data, session, conversation }: Props) {
	const workspace = session as SessionId;
	const where = useConversationLocation(workspace, conversation as ConversationKey);
	const chosen = where.kind === "ready" ? where.chosen : null;
	return (
		<div className={css.preview}>
			<div>{data.source === "working" ? "Working folder" : "Session uploads"} · <bdi>{data.path}</bdi></div>
			{chosen ? <Disclosure key={JSON.stringify([session, conversation, chosen.machine, chosen.folder, data.source, data.path])}
				data={data} workspace={workspace} chosen={chosen} /> : where.kind === "loading" ? <Loading /> : <Unavailable />}
		</div>
	);
}

function Disclosure(props: Target) {
	const [open, setOpen] = useState(false);
	return <>
		<Button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? "Hide preview" : "Load preview"}</Button>
		{open && (props.data.source === "working" ? <Working {...props} /> : <Upload {...props} />)}
	</>;
}

function Loading() {
	return <span role="status">Loading preview…</span>;
}

function Unavailable() {
	return <span role="status">Preview unavailable. Check the file and your Files access.</span>;
}

function Working({ data, workspace, chosen }: Target) {
	const hold = useHeld(Files, { workspace, machine: chosen.machine }, []);
	if (hold.kind !== "ready") return hold.kind === "loading" ? <Loading /> : <Unavailable />;
	return <Preview data={data} files={hold.held.plain} folder={chosen.folder} />;
}

function Upload({ data, workspace, chosen }: Target) {
	const hold = useHeld(Files, { workspace, machine: chosen.machine }, ["home"]);
	if (hold.kind !== "ready") return hold.kind === "loading" ? <Loading /> : <Unavailable />;
	// Standard Pi machine layout: uploads and scratch are siblings. Never take a root from a fence.
	const home = hold.held.data.home;
	if (home.kind !== "found" || !/[\\/]scratch$/.test(home.scratch) || !/^[a-zA-Z0-9_-]+$/.test(workspace))
		return <Unavailable />;
	const folder = home.scratch.slice(0, -"scratch".length) + "uploads/" + workspace;
	return <Preview key={folder} data={data} files={hold.held.plain} folder={folder} />;
}

function Preview({ data, files, folder }: { data: Media; files: PlainAccess<typeof Files>; folder: string }) {
	const [src, setSrc] = useState<string | null>();
	const action = useAction();
	const isVideo = video.test(data.path);
	const load = useEffectEvent(async (active: () => boolean) => {
		const result = await action.overlap(async ctx => {
			const relative = folder.replace(/[\\/]$/, "") + "/" + data.path;
			const path = folder.startsWith("/") ? relative : relative.replaceAll("/", "\\");
			const entry = await files.info({ path }, ctx);
			// Reject links resolving elsewhere even when the viewer has machine-wide access.
			if (!active() || entry.kind !== "file" || entry.path !== path) return null;
			const { url } = await files.download({ path, lasts: isVideo ? "hour" : "once" }, ctx);
			const address = new URL(url, window.location.href);
			return address.origin === window.location.origin && /^https?:$/.test(address.protocol) ? address.href : null;
		});
		if (active()) setSrc(result.kind === "done" ? result.value : null);
	});
	useEffect(() => {
		let active = true;
		void load(() => active);
		return () => { active = false; };
	}, []);
	if (src === undefined) return <Loading />;
	if (!src) return <Unavailable />;
	const label = data.alt ?? data.path;
	return isVideo ? (
		<video controls playsInline preload="metadata" aria-label={label} src={src} onError={() => setSrc(null)} />
	) : (
		<img alt={label} src={src} onError={() => setSrc(null)} />
	);
}
