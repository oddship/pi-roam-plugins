// SPDX-License-Identifier: MIT
import type { ServerCommand } from '@earendil-works/pi-roam/v1/server';
import type { Policy } from './policy.ts';
import type { Provider } from './types.ts';

// Advertise a versioned, read-only diagnostic on the always-present server
// registry. Only the protocol and service names cross the command socket.
// The additional in-process members are never returned by run().
export interface Contribution {
  plugin: string;
  value: Policy;
}
type Commands = ReadonlyMap<string, ServerCommand>;
const prefix = 'oddship-policy:';
const protocol = 1;
interface PolicyInfo extends ServerCommand {
  protocol: number;
  policies: Record<string, Policy>;
}
interface AdapterInfo extends ServerCommand {
  protocol: number;
  identity: Provider['identity'];
}

export function policyInfo(plugin: string, policies: Record<string, Policy>): PolicyInfo {
  return {
    name: prefix + plugin,
    protocol,
    policies,
    async run() {
      return { protocol, services: Object.keys(policies) };
    },
  };
}
export function contributions(commands: Commands, service: string): Contribution[] {
  const rows: Contribution[] = [];
  for (const [name, command] of commands) {
    if (!name.startsWith(prefix)) continue;
    const { protocol: version, policies } = command as Partial<PolicyInfo>;
    if (
      version !== protocol || name.length === prefix.length || !policies ||
      typeof policies !== 'object' || Array.isArray(policies) ||
      ![Object.prototype, null].includes(Object.getPrototypeOf(policies))
    ) throw Error('Incompatible connector policy');
    if (Object.hasOwn(policies, service)) rows.push({ plugin: name.slice(prefix.length), value: policies[service] });
  }
  return rows;
}
export function adapterInfo(source: Provider): AdapterInfo {
  return {
    name: `oddship-adapter:${source.name}`,
    protocol,
    identity: source.identity,
    async run() {
      return { protocol, service: source.name };
    },
  };
}
export function installedIdentity(commands: Commands, service: string) {
  const info = commands.get(`oddship-adapter:${service}`) as Partial<AdapterInfo> | undefined;
  return info?.protocol === protocol ? info.identity : undefined;
}
