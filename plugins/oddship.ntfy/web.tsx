import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import {
	ErrorLine,
	KeyIcon,
	type ThingSettingsProps,
	thingPage,
	useAction,
	useMessages,
	useWatch,
} from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import { Notifications } from "./contract.ts";
import { blank, Editor } from "./editor.tsx";
import { reviewCards } from "./inline.tsx";
import { messages } from "./messages.ts";
import { Quiet } from "./quiet.tsx";
export default defineFacet((_host, self) => {
	reviewCards(self);
	self.contribute(Translations, messages.translations);
	thingPage(self, Notifications, {
		title: messages.message("title"),
		icon: KeyIcon,
		views: [],
		configuration: true,
		settings: { component: Settings },
	});
});
function Settings({ held, readOnly }: ThingSettingsProps<typeof Notifications>) {
	const edit = held.can.manage,
		rows = useWatch(edit?.destinations),
		rules = useWatch(held.can.control?.rules),
		action = useAction(held),
		{ t } = useMessages(messages);
	const [selected, select] = useState<string>();
	if (!edit || !rows) return null;
	const busy = readOnly || action.pending;
	const row = rows.find((r) => r.revision === selected);
	return (
		<Stack gap="small">
			<Text>{t("note")}</Text>
			<Text>
				Only task outcomes and required input trigger automatic alerts. Ask Pi in any session to show notification
				preferences to mute it or change the cooldown.
			</Text>
			{rules?.map((r) => (
				<Quiet key={r.session} session={r.session} held={held} readOnly={readOnly} />
			))}
			{rows.map((item) =>
				item === row ? (
					<Editor key={item.revision} held={held} readOnly={readOnly} row={item} close={() => select(undefined)} />
				) : (
					<div
						key={item.revision}
						style={{ border: "1px solid #8886", borderRadius: 12, padding: 12, overflowWrap: "anywhere" }}
					>
						<Stack gap="small">
							<strong>
								{item.alias} ·{" "}
								{item.pending ? "Awaiting approval" : item.manual || item.automatic ? "Active" : "Paused"}
							</strong>
							<code style={{ whiteSpace: "normal", userSelect: "all" }}>{item.url}</code>
							<Text>
								Automatic: {item.automatic ? "On" : "Off"} · Agent alerts: {item.manual ? "On" : "Off"} ·{" "}
								{item.authenticated ? "Token saved" : "No token"}
							</Text>
							<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
								<Button disabled={busy} onClick={() => select(item.revision)}>
									{item.pending ? "Review" : "Edit"}
								</Button>
								<Button
									disabled={busy}
									onClick={() => {
										if (!item.pending && !window.confirm(`Remove ${item.alias} and any saved token?`)) return;
										action.run((ctx) =>
											edit.removeTopic({ alias: item.alias, revision: item.revision }, ctx),
										);
									}}
								>
									{item.pending ? "Dismiss" : "Remove"}
								</Button>
							</div>
						</Stack>
					</div>
				),
			)}
			{selected === "" ? (
				<Editor held={held} row={blank} readOnly={readOnly} close={() => select(undefined)} />
			) : (
				<Button disabled={busy} onClick={() => select("")}>
					Add topic
				</Button>
			)}
			<ErrorLine text={action.error} />
		</Stack>
	);
}
