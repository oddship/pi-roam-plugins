import { checkValue, defineFacet, type SessionId, Translations, uuidv7 } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import {
	CheckRow,
	ErrorLine,
	PublicIcon,
	plugin,
	useAction,
	useHeld,
	useMe,
	useRegistry,
} from "@earendil-works/pi-roam/v1/web";
import { type SwitchLabel, switchesPage } from "@earendil-works/pi-roam/v1/web/harness";
import { ConversationPicker } from "@earendil-works/pi-roam/v1/web/sessions";
import {
	type AttachReport,
	ComposerParts,
	SessionParts,
	type SidePartProps,
	sidePart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { useMemo, useState } from "react";
import { BROWSER_SWITCHES, Browser, BrowserToolsKind, Display } from "./contract.ts";
import { feedback } from "./feedback.ts";
import { messages } from "./messages.ts";
import { BrowserPane } from "./pane.tsx";
import { browserPlugin } from "./plugin.ts";
import { privateOrigin } from "./private-policy.ts";
import type { Annotation, Command, Reply } from "./protocol.ts";
import { Rehearsal } from "./rehearsal.tsx";
import { displayAdapter, X11View } from "./x11-view.tsx";

const token = plugin(browserPlugin.name).sidePart<ConversationKey | undefined>("pane");
const labels = Object.fromEntries(
	BROWSER_SWITCHES.map((name) => [name, { label: messages.message("tool", name[0].toUpperCase() + name.slice(1)) }]),
) as Record<(typeof BROWSER_SWITCHES)[number], SwitchLabel>;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		sidePart({
			token,
			title: messages.message("title"),
			icon: PublicIcon,
			component: BrowserView,
			keepMounted: true,
			route: {
				parse: (segments) => {
					const [value] = segments;
					if (segments.length > 1 || (value !== undefined && checkValue(ConversationKey, value) !== undefined))
						return undefined;
					return { value: value as ConversationKey | undefined, inner: [] };
				},
				format: (value) => (value === undefined ? [] : [value]),
			},
		}),
	]);
	switchesPage(self, BrowserToolsKind, {
		makeRow: CheckRow,
		icon: PublicIcon,
		switches: BROWSER_SWITCHES,
		labels,
		title: messages.message("tools"),
		note: messages.message("note"),
		hiddenLine: messages.message("hidden"),
	});
});

function BrowserView({ session, conversation, route }: SidePartProps<ConversationKey | undefined>) {
	const active = route.value ?? conversation;
	return (
		<div style={{ display: "flex", flexDirection: "column", height: "100%", minHeight: 0, flex: 1, minWidth: 0 }}>
			<ConversationPicker session={session} value={active} onPick={route.go} />
			<Connected key={`${session}:${active}`} session={session} conversation={active} />
		</div>
	);
}

const none = [] as const;
function Connected({ session, conversation }: { session: SessionId; conversation: ConversationKey }) {
	const me = useMe();

	const [review, setReview] = useState(false);
	const hold = useHeld(Browser, { session }, none);
	const browser = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(browser);
	const feed = useHeld(AgentConversation, { session, conversation }, none);
	const sender = feed.kind === "ready" ? feed.held : undefined;
	const submit = useAction(sender);
	const parts = useRegistry(ComposerParts);
	const files = parts?.get("pi.files.attach")?.value;
	const Attacher = files?.slot === "attach" ? files.component : undefined;
	const [upload, setUpload] = useState<AttachReport>({ kind: "loading" });
	const where = useMemo(() => ({ workspace: session, session, conversation }), [session, conversation]);
	if (!browser) {
		if (hold.kind === "loading") return null;
		return (
			<ErrorLine
				text={
					hold.kind === "failed"
						? hold.error
						: hold.kind === "unavailable"
							? (hold.why ?? "Browser unavailable")
							: undefined
				}
			/>
		);
	}
	const remote = browser.plain;
	async function run(command: Command): Promise<Reply> {
		const result = await overlap((ctx) => remote.run({ conversation, command }, ctx));
		if (result.kind === "failed") throw new Error(result.error);
		const reply: Reply = JSON.parse(result.value.reply);
		if (reply.state) reply.state.frame = result.value.frame as Uint8Array<ArrayBuffer> | undefined;
		return reply;
	}
	const owner = me?.kind === "person" && me.owner;
	if (review) {
		if (!owner) return <ErrorLine text="Owner access required" />;
		return (
			<WithDisplay person={me.person} session={session} conversation={conversation}>
				{(display) => (
					<Rehearsal
						display={display}
						back={() => setReview(false)}
						browse={{
							begin: async () => {
								const result = await overlap((ctx) => remote.beginBrowse({ conversation }, ctx));
								if (result.kind !== "done") throw new Error();
								return result.value.id;
							},
							request: async (id, command) => {
								const result = await overlap((ctx) => remote.browse({ conversation, id, command }, ctx));
								if (result.kind !== "done") throw new Error();
								const reply: Reply = JSON.parse(result.value.reply);
								if (reply.state) reply.state.frame = result.value.frame as Uint8Array<ArrayBuffer> | undefined;
								return reply;
							},
						}}
						https={{
							site: async () => {
								const result = await overlap((ctx) =>
									remote.beginSite({ conversation, origin: privateOrigin }, ctx),
								);
								if (result.kind !== "done") throw new Error();
								return result.value.id;
							},
							begin: async () => {
								const result = await overlap((ctx) => remote.beginExample({ conversation }, ctx));
								if (result.kind !== "done") throw new Error();
								return result.value.id;
							},
							request: async (id, command, site) => {
								const result = await overlap((ctx) =>
									remote.privateInput({ site, conversation, id, command }, ctx),
								);
								if (result.kind !== "done") throw new Error();
								const reply: Reply = JSON.parse(result.value.reply);
								if (reply.state) reply.state.frame = result.value.frame as Uint8Array<ArrayBuffer> | undefined;
								return reply;
							},
						}}
						begin={async () => {
							const result = await overlap((ctx) => remote.beginHandoff({ conversation }, ctx));
							if (result.kind !== "done") throw new Error();
							return result.value.id;
						}}
						request={async (id, command) => {
							const result = await overlap((ctx) => remote.handoff({ conversation, id, command }, ctx));
							if (result.kind !== "done") throw new Error();
							const reply: Reply = JSON.parse(result.value.reply);
							if (reply.state) reply.state.frame = result.value.frame as Uint8Array<ArrayBuffer> | undefined;
							return reply;
						}}
					/>
				)}
			</WithDisplay>
		);
	}
	async function send(annotations: Annotation[], message: string) {
		const channel = sender?.can.send;
		if (!channel) throw new Error("You cannot send to this conversation.");
		if (!Attacher || upload.kind !== "attach")
			throw new Error(upload.kind === "none" ? upload.why : "File attachments are not available.");
		// Recheck the session before sharing captured content. A share may have changed since capture.
		await run({ action: "state" });
		const parts = await feedback(annotations, message, upload.attach);
		const result = await submit.run((ctx) => channel.submit({ parts, whenBusy: "steer", requestId: uuidv7() }, ctx));
		if (result.kind !== "done")
			throw new Error(result.kind === "failed" ? result.error : "Sending feedback is already in progress.");
	}
	return (
		<>
			{Attacher && <Attacher where={where} report={setUpload} />}
			<BrowserPane run={run} send={send} review={owner ? () => setReview(true) : undefined} />
		</>
	);
}

export function WithDisplay({
	person,
	session,
	conversation,
	children,
}: {
	session: SessionId;
	conversation: ConversationKey;
	person?: string;
	children: (display?: () => void) => React.ReactNode;
}) {
	const [active, choose] = useState(false);
	const hold = useHeld(Display, { session, conversation }, none);
	const ref = hold.kind === "ready" ? hold.held : undefined;
	const { overlap } = useAction(ref);
	if (!active) return children(ref ? () => choose(true) : undefined);
	const remote = ref?.plain;
	return (
		<>
			<button type="button" onClick={() => choose(false)}>
				Back to owner tests
			</button>
			{person && (
				<details>
					<summary>Private terminal scope</summary>
					<code style={{ overflowWrap: "anywhere" }}>{JSON.stringify([person, session, conversation])}</code>
				</details>
			)}
			{remote ? (
				<X11View
					key={JSON.stringify([person, session, conversation])}
					mobile={{
						start: async () => {
							const result = await overlap((ctx) => remote.startMobile({}, ctx));
							if (result.kind !== "done") throw new Error();
							return result.value.id;
						},
						poll: async (id) => {
							const result = await overlap((ctx) => remote.pollMobile({ id }, ctx));
							if (result.kind !== "done") throw new Error();
							return result.value;
						},
						cancel: async (id) => {
							await overlap((ctx) => remote.cancelMobile({ id }, ctx));
						},
					}}
					{...displayAdapter(
						async () => {
							const result = await overlap((ctx) => remote.begin({}, ctx));
							if (result.kind !== "done") throw new Error();
							return result.value.id;
						},
						async (id, command) => {
							const result = await overlap((ctx) => remote.request({ id, command }, ctx));
							if (result.kind !== "done") throw new Error();
							return result.value;
						},
					)}
				/>
			) : (
				<output>Display unavailable.</output>
			)}
		</>
	);
}
