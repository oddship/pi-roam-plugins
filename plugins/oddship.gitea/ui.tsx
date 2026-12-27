import styles from './ui.module.css';
import { Button as Action, type ButtonProps } from '@earendil-works/elanor-react';
import type { ComponentProps, ReactNode } from 'react';

export { Input, TextArea } from '@earendil-works/elanor-react';

export function Button(props: ButtonProps) {
  return <Action hierarchy="secondary" {...props} type="button" density="compact" />;
}

export function NumberInput(props: Omit<ComponentProps<'input'>, 'type'>) {
  // ui-audit: control — Elanor Input lacks numeric range validation.
  return <input type="number" className={styles.number} {...props} />;
}

export function Pane({ children }: { children: ReactNode }) {
  return <section className={styles.pane}>
    <div className={styles.body}>{children}</div>
  </section>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className={styles.field}>{label}{children}</label>;
}

export function Actions({ children }: { children: ReactNode }) {
  return <div className={styles.actions}>{children}</div>;
}

export function Output({ children }: { children: string }) {
  return <pre className={styles.output}>{children}</pre>;
}

// Keep the full proposal visible even when technical details are closed. Escape
// directional controls so that remote text cannot reorder the review labels.
function visible(value: string) {
  return value.replace(/[\u061c\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/g,
    ch => `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`);
}

interface Proposal {
  id: string;
  requester: string;
  expires: number;
  input: { operation: string; item?: string; text?: string; branch?: string; commit?: string };
  preview?: string;
}

function pushDetails(ticket: Proposal) {
  if (ticket.input.operation !== 'push' || !ticket.preview) return;
  try {
    const data = JSON.parse(ticket.preview);
    if (data.branch === ticket.input.branch && data.commit === ticket.input.commit &&
        ['folder', 'repository', 'repositoryId', 'before', 'branch', 'commit', 'commits'].every(k => typeof data[k] === 'string' && data[k]))
      return data as Record<string, string>;
  } catch { /* A damaged proposal can be dismissed but not approved. */ }
}

export function ApprovalCard({ ticket, account, origin, resource, expired, busy, decide }: {
  ticket: Proposal; account: string; origin: string; resource: string; expired: boolean; busy: boolean;
  decide(id: string, approve: boolean): void;
}) {
  const { input, requester } = ticket;
  const push = pushDetails(ticket);
  const target = input.operation === 'merge-comment' ? 'merge request !' : input.operation === 'issue-comment' ? 'issue #' : '#';
  const comment = ['comment', 'issue-comment', 'merge-comment'].includes(input.operation) && !!input.item && !!input.text && !ticket.preview;
  return <section className={styles.review} aria-label="Review proposed write">
    <strong>{push ? `Push to ${visible(push.branch)}` : comment ? `Post a comment on ${target}${visible(input.item!)}` : 'Incomplete proposal'}</strong>
    <div><bdi>{visible(account)}</bdi> · <bdi>{visible(resource)}</bdi> · <bdi>{visible(origin)}</bdi></div>
    <div>Requested by <bdi>{visible(requester)}</bdi> · {expired ? 'Expired. Request a new review.' : `Expires ${new Date(ticket.expires).toLocaleTimeString()}`}</div>
    {comment && <Output>{visible(input.text!)}</Output>}
    {push && <>
      <div>From <bdi>{visible(push.folder)}</bdi> to <bdi>{visible(push.repository)}</bdi> (ID {visible(push.repositoryId)})</div>
      <Output>{visible(`Previous: ${push.before}\nNew: ${push.commit}\nCommits: ${push.commits}`)}</Output>
      <strong>Check the entire outgoing history for secrets and author details. Publishing may trigger CI or deployment.</strong>
    </>}
    {!push && !comment && <div>Dismiss this proposal and request a new review.</div>}
    <details><summary>Exact request</summary>
      <Output>{visible(JSON.stringify({ id: ticket.id, input, preview: push ?? ticket.preview }, null, 2))}</Output>
    </details>
    {!expired && <Actions>
      <Button disabled={busy} onClick={() => decide(ticket.id, false)}>Deny</Button>
      <Button disabled={busy || (!push && !comment)} hierarchy="primary" onClick={() => decide(ticket.id, true)}>{push ? 'Approve and push' : 'Approve and post'}</Button>
    </Actions>}
  </section>;
}
