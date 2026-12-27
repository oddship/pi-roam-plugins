// SPDX-License-Identifier: MIT
// Messages cross the RPC boundary. Never include request values, identities,
// provider errors or credentials. Check visibility before explaining a grant.
export const reasons = {
  hidden: 'Access unavailable. Check workspace access and any required session approval.',
  changed: 'Operations changed. Ask the owner to review and save the connector again.',
  policy: 'Connector policy or scope changed. Ask the owner to check the binding.',
  expired: 'Connector access expired. Ask the owner to renew the grant.',
  operation: 'Operation not granted. Ask the owner to review the selected operations.',
  session: 'Session access is missing or insufficient. Check access status and request the required operations.',
  personal: 'Saved accounts allow owner reads only. Check the account link.',
  stale: 'Access changed. Refresh the connector and check the current grant.',
  workspace: 'Check Use permission and the original connector placement.',
  review: 'Review unavailable or expired. Request a new proposal.',
  queue: 'Review queue full. Ask the owner to resolve pending requests before proposing another write.',
  provider: 'Service did not confirm the operation. Check the resource and account permissions.',
  push: 'Push not confirmed. Verify the remote branch tip, checkout and branch permissions before retrying.',
  account: 'Account verification failed. Check the service address, token and account permissions.',
  input: 'Invalid operation parameters. Check the required fields.',
} as const;
export type Reason = keyof typeof reasons;

// Error strings may include text from outside this connector. Only display
// known local recovery instructions; never echo a service's response.
export function recovery(result: { kind: 'busy' } | { kind: 'failed'; error: string }, fallback: string) {
  if (result.kind === 'busy') return 'A request is already in progress. Wait for its result.';
  return Object.values(reasons).find(message => result.error.includes(message)) ?? fallback;
}
