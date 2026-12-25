// SPDX-License-Identifier: MIT
import { int, method, obj, opt, plugin, str } from '@earendil-works/pi-roam/v1';

// A host-owned, server-local account reference. Never transports a credential.
export const SavedAccount = obj({ identity: str(), origin: str(), generation: str() });
export function savedAccounts(host: string) {
  return plugin(host).local('connector-accounts', {
    version: 1,
    params: {},
    members: {
      lookup: method(obj({ service: str(), owner: str() }), SavedAccount),
      read: method(
        obj({
          service: str(),
          owner: str(),
          generation: str(),
          origin: str(),
          identity: str(),
          scope: str(),
          operation: str(),
          item: opt(str()),
          page: opt(int()),
          text: opt(str()),
        }),
        str(),
      ),
    },
  });
}
