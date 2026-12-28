// SPDX-License-Identifier: MIT
// Only these local strings may cross the bridge. Never forward Git output, URLs or exception text.
const stages = {
  metadata: 'Could not load repository metadata before pushing. Check account access.',
  destination: 'Repository identity or push permission check failed.',
  checkout: 'Local checkout check failed. Check the folder, history and hooks.',
  approval: 'Push approval no longer matches the repository, checkout or change.',
  head: 'Local HEAD check failed. Check the requested commit.',
  guard: 'Access or checkout changed before dispatch.',
  read: 'Could not read the remote branch before pushing.',
  current: 'The remote branch already points to the requested commit.',
  ancestry: 'Fast-forward check failed. Check for missing or diverged history.',
  send: 'Git did not confirm the push. Verify the remote branch before retrying.',
  verify: 'Remote tip verification failed after push. Check the branch before retrying.',
  cleanup: 'Temporary checkout cleanup failed. Check the remote branch before retrying.',
};
const causes = [
  [/authentication failed|could not read username|invalid username or password|error: 401/i, 'Git authentication failed.'],
  [/GH006|GH013|protected branch|repository rule/i, 'Branch protection or repository rules rejected the update.'],
  [/permission denied|access denied|error: 403|write access .*not granted/i, 'Permission denied.'],
  [/repository .*not found|error: 404/i, 'Repository unavailable or hidden from this account.'],
  [/non-fast-forward|fetch first|stale info/i, 'The remote branch has changed.'],
  [/certificate|SSL connect error/i, 'TLS verification or connection failed.'],
  [/could not resolve host|failed to connect|connection reset/i, 'Could not reach the Git host.'],
  [/timed out|timeout/i, 'Git timed out.'],
] as const;

export type PushStage = keyof typeof stages;
export function pushError(stage: PushStage, error?: unknown) {
  const failure = error as { stderr?: unknown; stdout?: unknown; name?: string; killed?: boolean } | undefined;
  const output = [failure?.stderr, failure?.stdout].filter(value => typeof value === 'string').join('\n');
  const cause = failure?.name === 'AbortError' || failure?.killed ? 'Git stopped or timed out.'
    : causes.find(([pattern]) => pattern.test(output))?.[1];
  return Error(cause ? `${stages[stage]} ${cause}` : stages[stage]);
}

// RPC errors may have a wrapper. Rebuild the message from constants even for a partial match.
export function pushDiagnostic(text: string) {
  const stage = Object.values(stages).find(message => text.includes(message));
  if (!stage) return;
  const cause = ['Git stopped or timed out.', ...causes.map(([, message]) => message)]
    .find(message => text.includes(`${stage} ${message}`));
  return cause ? `${stage} ${cause}` : stage;
}
