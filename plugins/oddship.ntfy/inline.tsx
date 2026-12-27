import {
	agentTool,
	type FacetSelf,
	idOf,
	PI_WORKSPACE,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ErrorLine, useThing, useThings, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { type ItemCall, toolCard } from "@earendil-works/pi-roam/v1/web/transcript";
import { Notifications } from "./contract.ts";
import { Editor } from "./editor.tsx";
import { messages } from "./messages.ts";
import { Quiet } from "./quiet.tsx";

export function reviewCards(self: FacetSelf) {
	for (const tool of ["review", "propose", "preferences"] as const)
		toolCard(self, agentTool(Notifications.name, tool), {
			standalone: true,
			describe: () => ({ kind: "tool", verb: messages.message("title") }),
			item: ReviewCard,
		});
}
function ReviewCard({ call }: { call: ItemCall }) {
	if (call.status === "done" && call.name === agentTool(Notifications.name, "preferences"))
		return <InlineTopic alias="" session={call.session} />;
	const alias = call.subject?.alias ?? (call.args.kind === "object" ? call.args.value.alias : undefined);
	if (call.status !== "done" || typeof alias !== "string") return null;
	return <InlineTopic alias={alias} />;
}
const INFO = ["info"] as const,
	EMPTY = [] as const;
export function InlineTopic({ alias, session }: { alias: string; session?: SessionId }) {
	const root = useWorkspace(PI_WORKSPACE, INFO);
	if (root.kind === "failed") return <ErrorLine text={root.error} />;
	if (root.kind !== "ready" || !root.held.data.info.present) return null;
	return <ReviewAt pi={root.held.data.info.workspace} alias={alias} session={session} />;
}
function ReviewAt({ pi, alias, session }: { pi: WorkspaceId; alias: string; session?: SessionId }) {
	const list = useThings(pi, { kind: Notifications });
	const first = list.kind === "ready" ? list.rows[0] : undefined;
	const hold = useThing(Notifications, pi, first ? idOf(Notifications, first) : undefined, EMPTY);
	const held = hold.kind === "ready" ? hold.held : undefined;
	const rows = useWatch(held?.can.manage?.destinations);
	if (list.kind === "failed") return <ErrorLine text={list.error} />;
	if (hold.kind === "failed") return <ErrorLine text={hold.error} />;
	if (list.kind === "loading" || (first && hold.kind === "loading")) return null;
	if (!held?.can.manage) return <small>Only Global administrators can review notification settings.</small>;
	if (session) return <Quiet held={held} session={session} />;
	const row = rows?.find((r) => r.alias === alias);
	if (!row) return <small>Topic “{alias}” is no longer available.</small>;
	return <Editor key={row.revision} held={held} row={row} readOnly={false} inline />;
}
