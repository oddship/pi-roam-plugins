import { Button, Stack, Text } from "@earendil-works/elanor-react";
import type { SessionId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, type Held, useAction, useWatch, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import { useState } from "react";
import type { Notifications } from "./contract.ts";

const info = ["info"] as const;
export function Quiet({
	held,
	session,
	readOnly = false,
}: {
	held: Held<typeof Notifications.contract, readonly []>;
	session: SessionId;
	readOnly?: boolean;
}) {
	const control = held.can.control,
		rules = useWatch(control?.rules),
		where = useWorkspace(session, info),
		action = useAction(held);
	const rule = rules?.find((r) => r.session === session);
	const [seconds, setSeconds] = useState<number>(),
		[muted, setMuted] = useState<boolean>();
	if (!control || !rules) return null;
	const name = where.kind === "ready" ? where.held.data.info.name : "This session";
	const value = seconds ?? rule?.seconds ?? 0,
		off = muted ?? rule?.muted ?? false;
	const busy = readOnly || action.pending;
	return (
		<section style={{ border: "1px solid #8886", borderRadius: 12, padding: 14, overflowWrap: "anywhere" }}>
			<Stack gap="small">
				<strong>Notifications · {name}</strong>
				<Text>{rule?.muted ? "Muted" : `Cooldown: ${rule?.seconds ?? 0} seconds`}</Text>
				<label>
					<input type="checkbox" checked={off} disabled={busy} onChange={(e) => setMuted(e.target.checked)} /> Mute
					all notifications for this session
				</label>
				<label>
					Minimum time between alerts{" "}
					<select disabled={busy || off} value={value} onChange={(e) => setSeconds(Number(e.target.value))}>
						{[0, 30, 60, 120, 300, 600, 900, 1800, 3600, 86400].map((n) => (
							<option key={n} value={n}>
								{n === 0 ? "None" : n < 60 ? `${n} seconds` : n < 3600 ? `${n / 60} min` : `${n / 3600} h`}
							</option>
						))}
					</select>
				</label>
				<Text>
					Applies to automatic replies and direct alerts. Repeated messages are filtered for 10 minutes. Across
					sessions, at most three notification events per minute. Suppressed alerts are not queued.
				</Text>
				<Button
					disabled={busy || (muted === undefined && seconds === undefined)}
					onClick={() =>
						action.run(async (ctx) => {
							await control.setRule({ session, muted: off, seconds: value }, ctx);
							setMuted(undefined);
							setSeconds(undefined);
						})
					}
				>
					Save preferences
				</Button>
				<ErrorLine text={action.error} />
			</Stack>
		</section>
	);
}
