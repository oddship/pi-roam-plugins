// SPDX-License-Identifier: MIT
import { defineFacet, Translations } from "@earendil-works/pi-roam/v1";
import { AppsIcon, plugin, Components, componentOf, useMe } from "@earendil-works/pi-roam/v1/web";
import {
	SessionParts,
	sidePart,
	AnswerFoot,
	type ComposerButtonProps,
	composerPart,
} from "@earendil-works/pi-roam/v1/web/transcript";
import { DraftTarget, InlineFoot } from "./Transcript.tsx";
import { genuiPlugin } from "./plugin.ts";
import { AuditPane } from "./AuditPane.tsx";

const token = plugin("oddship.genui").sidePart<undefined>("gallery");
const messages = genuiPlugin.messages({ en: { title: "GenUI gallery" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	self.contribute(SessionParts, [
		sidePart({ token, title: messages.message("title"), icon: AppsIcon, component: AuditPane }),
	]);
	self.contribute(Components, [componentOf(AnswerFoot, InlineFoot, { replaces: true })]);
	// Keep inline replies bound to this draft without taking a toolbar or mobile overflow slot.
	composerPart(self, { slot: "below", part: genuiPlugin.id("draft-target"), component: ReplyTarget });
});

function ReplyTarget({ where, insert }: ComposerButtonProps) {
	const me = useMe();
	if (me?.kind !== "person" || where.session === undefined || where.conversation === undefined) return null;
	return <DraftTarget where={where} insert={insert} />;
}
