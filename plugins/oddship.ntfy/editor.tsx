import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { ErrorLine, type Held, useAction, useMessages } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Notifications } from "./contract.ts";
import { generateTopic } from "./generate.ts";
import { messages } from "./messages.ts";
export const blank = {
	alias: "",
	url: "",
	revision: "",
	authenticated: false,
	pending: false,
	automatic: false,
	manual: false,
};

type Topic = typeof blank;
export function Subscription({ url }: { url: string }) {
	const [status, setStatus] = useState("");
	const name = url.split("/").at(-1) ?? "";
	async function copy(value: string, label: string) {
		try {
			await navigator.clipboard.writeText(value);
			setStatus(`${label} copied`);
		} catch {
			setStatus("Select and copy the text above.");
		}
	}
	return (
		<Stack gap="small">
			<strong>Subscribe in ntfy</strong>
			<span>Topic name</span>
			<code style={{ whiteSpace: "normal", overflowWrap: "anywhere", userSelect: "all" }}>{name}</code>
			<div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
				<Button onClick={() => copy(name, "Name")}>Copy name</Button>
				<Button onClick={() => copy(url, "URL")}>Copy URL</Button>
			</div>
			<output>{status}</output>
		</Stack>
	);
}
export function Editor({
	held,
	row,
	readOnly,
	inline = false,
	close,
}: {
	held: Held<typeof Notifications.contract, readonly []>;
	row: Topic;
	readOnly: boolean;
	inline?: boolean;
	close?: () => void;
}) {
	const edit = held.can.manage,
		action = useAction(held),
		{ t } = useMessages(messages);
	const [draft, setDraft] = useState(row),
		[token, setToken] = useState(""),
		[invalid, setInvalid] = useState(false),
		[editing, setEditing] = useState(!inline || row.pending);
	if (!edit) return null;
	const busy = readOnly || action.pending;
	const { alias, automatic, manual, revision } = draft,
		url = draft.url.trim();

	const valid =
		/^[a-z][a-z0-9_-]{0,39}$/.test(alias) &&
		url.startsWith("https://") &&
		(!draft.authenticated || row.url === url || !!token.trim());

	return (
		<section
			aria-label="ntfy topic"
			style={{
				border: "1px solid #8886",
				borderRadius: 14,
				padding: 16,
				overflowWrap: "anywhere",
				minWidth: 0,
				maxWidth: 560,
			}}
		>
			<Stack gap="small">
				{inline && (
					<>
						<strong>Global notifications · {row.alias}</strong>
						<Text>
							{row.pending ? "Awaiting your approval" : row.manual || row.automatic ? "Active" : "Paused"}
						</Text>
						<Text>
							Applies to all sessions using these settings. Anyone who knows a public topic can read or publish
							to it.
						</Text>
					</>
				)}
				{!editing ? (
					<>
						<code style={{ whiteSpace: "normal", userSelect: "all" }}>{row.url}</code>
						<Subscription url={row.url} />
						<Text>
							Automatic replies: {row.automatic ? "On" : "Off"} · Agent alerts: {row.manual ? "On" : "Off"}
						</Text>
						<Button onClick={() => setEditing(true)}>Edit topic</Button>
					</>
				) : (
					<>
						{!inline && (
							<strong>{revision ? `${row.pending ? "Review" : "Edit"} · ${alias}` : "Add topic"}</strong>
						)}
						{!revision && (
							<label>
								Alias (lowercase, e.g. deployments)
								<input
									style={{
										width: "100%",
										boxSizing: "border-box",
										padding: 8,
										borderRadius: 6,
										border: "1px solid #8888",
										background: "transparent",
										color: "inherit",
										fontSize: 16,
									}}
									disabled={busy || !!revision}
									value={alias}
									maxLength={40}
									onChange={(e) => setDraft({ ...draft, alias: e.target.value })}
								/>
							</label>
						)}

						<label>
							{t("url")}
							<input
								style={{
									width: "100%",
									boxSizing: "border-box",
									padding: 8,
									borderRadius: 6,
									border: "1px solid #8888",
									background: "transparent",
									color: "inherit",
									fontSize: 16,
								}}
								disabled={busy}
								type="url"
								placeholder="https://ntfy.sh/my-topic"
								value={draft.url}
								onChange={(e) => {
									setDraft({ ...draft, url: e.target.value });
									setToken("");
									setInvalid(false);
								}}
							/>
						</label>
						{valid && <Subscription key={url} url={url} />}
						<Button
							disabled={busy}
							onClick={() => {
								try {
									setDraft({ ...draft, url: generateTopic(url) });
									setToken("");
									setInvalid(false);
								} catch {
									setInvalid(true);
								}
							}}
						>
							{t("generate")}
						</Button>
						{invalid && <ErrorLine text={t("invalid")} />}
						<label>
							{t("token")}
							<input
								style={{
									width: "100%",
									boxSizing: "border-box",
									padding: 8,
									borderRadius: 6,
									border: "1px solid #8888",
									background: "transparent",
									color: "inherit",
									fontSize: 16,
								}}
								disabled={busy}
								type="password"
								autoComplete="new-password"
								value={token}
								onChange={(e) => setToken(e.target.value)}
							/>
						</label>
						{draft.authenticated && (
							<Text>
								Blank keeps the saved token for this exact URL. Enter a new token to change the URL. Remove and
								recreate to switch to anonymous.
							</Text>
						)}
						<label>
							<input
								type="checkbox"
								disabled={busy}
								checked={automatic}
								onChange={(e) => setDraft({ ...draft, automatic: e.target.checked })}
							/>{" "}
							Automatic replies — task completed or your input is required
						</label>
						<label>
							<input
								type="checkbox"
								disabled={busy}
								checked={manual}
								onChange={(e) => setDraft({ ...draft, manual: e.target.checked })}
							/>{" "}
							Agent alerts — allow agents to send one-line messages
						</label>
						{!automatic && !manual && <Text>Both options are off. This topic will be paused.</Text>}
						<Button
							disabled={busy || !valid}
							onClick={() =>
								action.run(async (ctx) => {
									await edit.configure({ alias, url, token: token.trim(), revision, manual, automatic }, ctx);
									setToken("");
									close?.();
								})
							}
						>
							{!manual && !automatic ? "Save paused" : draft.pending ? "Approve topic" : "Save topic"}
						</Button>

						{inline && row.pending ? (
							<Button
								disabled={busy}
								onClick={() => action.run((ctx) => edit.removeTopic({ alias: row.alias, revision }, ctx))}
							>
								Dismiss proposal
							</Button>
						) : (
							<Button
								disabled={busy}
								onClick={() => {
									setToken("");
									setDraft(row);
									setInvalid(false);
									if (inline) setEditing(false);
									else close?.();
								}}
							>
								Cancel
							</Button>
						)}
					</>
				)}
				<ErrorLine text={action.error} />
			</Stack>
		</section>
	);
}
