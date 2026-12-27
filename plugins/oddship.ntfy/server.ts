import {
	arr,
	bool,
	type Ctx,
	defineFacet,
	invalid,
	obj,
	type PiRoamPrincipal,
	type Static,
	str,
	uuidv7,
} from "@earendil-works/pi-roam/v1";
import { PublicAddresses, thingServer } from "@earendil-works/pi-roam/v1/server";
import { Secrets, withSecret } from "@earendil-works/pi-roam/v1/server/secrets";
import { flags, Notifications, Rule } from "./contract.ts";
import { generateTopic } from "./generate.ts";
import { ntfyPlugin } from "./plugin.ts";
import { DEFAULT_COOLDOWN, Gate } from "./policy.ts";
import { publish, sessionLink, topic } from "./push.ts";

const Row = obj({ ...flags, url: str(), key: str(), pending: bool(), revision: str() });
type Destination = Static<typeof Row>;
const defaults = { alias: "default", automatic: true, manual: false, pending: false };
export function upgrade(old: unknown): Destination[] {
	const { url, key } = old as { url: string; key: string };
	return url ? [{ ...defaults, url, key, revision: "initial" }] : [];
}
const Config = ntfyPlugin.thingValue(Notifications, "config", {
	version: 2,
	schema: arr(Row),
	empty: [],
	migrate: upgrade,
});
function validate(raw: string) {
	try {
		return topic(raw);
	} catch {
		throw invalid("args", "Enter a valid HTTPS topic URL");
	}
}
function conflict(): never {
	throw invalid("args", "Topic already exists or has changed. Reopen it and try again.");
}
const Rules = ntfyPlugin.thingValue(Notifications, "preferences", { version: 1, schema: arr(Rule), empty: [] });
export default defineFacet((host) => {
	const gate = new Gate();
	thingServer(host, Notifications, {
		values: [Config, Rules],
		implement: ({ thing, self, caller }) => {
			const rules = Rules.at(self, thing);
			const allow = (line: string) => {
				if (caller.kind !== "agent") return false;
				const rule = rules.value.value.find((r) => r.session === caller.session);
				return gate.reserve(caller.session, line, rule?.muted ?? false, rule?.seconds ?? DEFAULT_COOLDOWN);
			};
			const addresses = self.registry(PublicAddresses);
			const linkFor = (addressesNow: typeof addresses.value) => {
				if (caller.kind !== "agent") return undefined;
				for (const a of addressesNow) {
					const link = sessionLink(a.kind === "relay" ? a.base : a.origin, caller.session);
					if (link) return link;
				}
				return undefined;
			};

			const config = Config.at(self, thing),
				secrets = self.get(Secrets, {});
			const deliver = async (
				row: Destination,
				name: string,
				line: string,
				ctx: Ctx<PiRoamPrincipal>,
				manual = false,
			) => {
				const options = { link: linkFor(addresses.value), manual };
				try {
					if (!row.key) await publish(row.url, "", name, line, fetch, options);
					else
						await withSecret(
							secrets,
							{ thing, token: row.key },
							(bytes) => publish(row.url, new TextDecoder().decode(bytes), name, line, fetch, options),
							ctx,
						);
					return true;
				} catch {
					return false;
				}
			};
			// A destination and its secret reference change together; never forward a saved token to a different URL.
			const save = async (
				input: { url: string; alias: string; automatic: boolean; manual: boolean; token: string; revision: string },
				ctx: Ctx<PiRoamPrincipal>,
				legacy = false,
			) => {
				const { alias, automatic, manual, token, revision } = input,
					url = validate(input.url);
				if (token && !/^[A-Za-z0-9._~-]+$/.test(token)) throw invalid("args", "Invalid access token");
				const bytes = new TextEncoder().encode(token);
				let key = "",
					old = "";
				try {
					if (token) key = await secrets.put({ thing, value: bytes }, ctx);
					const next = uuidv7();
					await config.update((rows) => {
						const prev = rows.find((r) => r.alias === alias);
						if ((prev?.revision ?? "") !== revision || (!prev && rows.length >= 32)) conflict();
						if (rows.some((r) => r.alias !== alias && !r.pending && r.url === url))
							throw invalid("args", "This URL is already configured");
						if (prev?.key && !token && (legacy || prev.url !== url))
							throw invalid(
								"args",
								"Enter a fresh token for a changed destination, or remove the old one first",
							);
						old = prev?.key ?? "";
						return [
							...rows.filter((r) => r.alias !== alias),
							{ alias, url, key: key || old, automatic, manual, pending: false, revision: next },
						];
					}, ctx);
				} catch (error) {
					if (key) await secrets.remove({ thing, token: key }, ctx);
					throw error;
				} finally {
					bytes.fill(0);
				}
				if (old && key) await secrets.remove({ thing, token: old }, ctx);
				return null;
			};
			const remove = async (alias: string, revision: string, ctx: Ctx<PiRoamPrincipal>) => {
				let old = "";
				await config.update((rows) => {
					const prev = rows.find((r) => r.alias === alias);
					if (!prev || prev.revision !== revision) conflict();
					old = prev.key;
					return rows.filter((r) => r.alias !== alias);
				}, ctx);
				if (old) await secrets.remove({ thing, token: old }, ctx);
				return null;
			};
			const original = (rows: readonly Destination[]) => rows.find((r) => r.alias === "default" && !r.pending);
			return {
				rules: () => rules.value,
				setRule: async (input, ctx) => {
					await rules.update((all) => {
						const others = all.filter((r) => r.session !== input.session);
						if (input.muted || input.seconds !== DEFAULT_COOLDOWN) others.push(input);
						return others;
					}, ctx);
					return null;
				},
				linked: () => self.derive([addresses], ([current]) => !!linkFor(current)),
				url: () => self.derive([config.value], ([rows]) => original(rows)?.url ?? ""),
				authenticated: () => self.derive([config.value], ([rows]) => Boolean(original(rows)?.key)),
				save: (input, ctx) =>
					save({ ...defaults, ...input, revision: original(config.value.value)?.revision ?? "" }, ctx, true),
				disable: async (ctx) => {
					const prev = original(config.value.value);
					return prev ? remove(prev.alias, prev.revision, ctx) : null;
				},
				destinations: () =>
					self.derive([config.value], ([rows]) =>
						rows.map(({ key, ...rest }) => ({ ...rest, authenticated: !!key })),
					),
				aliases: () =>
					self.derive([config.value], ([rows]) =>
						rows.filter((r) => !r.pending).map(({ alias, automatic, manual }) => ({ alias, automatic, manual })),
					),
				configure: (input, ctx) => save(input, ctx),
				removeTopic: ({ alias, revision }, ctx) => remove(alias, revision, ctx),
				propose: async ({ alias, url }, ctx) => {
					const destination = url ? validate(url) : generateTopic(""),
						revision = uuidv7();
					await config.update((rows) => {
						if (
							rows.length >= 32 ||
							rows.filter((r) => r.pending).length >= 5 ||
							rows.some((r) => r.alias === alias)
						)
							conflict();
						return [
							...rows,
							{ alias, url: destination, key: "", automatic: false, manual: false, pending: true, revision },
						];
					}, ctx);
					return null;
				},
				send: async ({ alias, message, name }, ctx) => {
					const row = config.value.value.find((r) => !r.pending && r.manual && r.alias === alias);
					if (!row || !message.trim() || /[\r\n\u2028\u2029]/.test(message)) return false;
					if (!allow(message)) return false;
					return deliver(row, name, message, ctx, true);
				},
				notify: async ({ name, line }, ctx) => {
					if (!line.trim() || !config.value.value.some((r) => !r.pending && r.automatic) || !allow(line))
						return null;
					const results = await Promise.all(
						config.value.value
							.filter((r) => !r.pending && r.automatic)
							.map((row) => deliver(row, name, line, ctx)),
					);
					if (results.includes(false)) console.warn("ntfy: automatic delivery failed");
					return null;
				},
			};
		},
	});
});
