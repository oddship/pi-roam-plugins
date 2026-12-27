// SPDX-License-Identifier: MIT
import { agentTool, defineFacet, type WorkspaceId } from '@earendil-works/pi-roam/v1';
import { PickRow, RowList, RowNote, useAction, useHeld, useMe, type Held } from '@earendil-works/pi-roam/v1/web';
import { toolCard, type ItemCall } from '@earendil-works/pi-roam/v1/web/transcript';
import { useEffect, useState } from 'react';
import { name, Owner, type Mode, type Ticket } from './plugin.ts';
import { Button } from './ui.tsx';
import css from './ui.module.css';

const labels = { read: 'Read only', ask: 'Review each write', write: 'Direct writes' };
const fields = ['tickets', 'history'] as const;
function Review({ ticket, held }: { ticket: Ticket; held: Held<typeof Owner, typeof fields> }) {
  const { offer, active } = ticket;
  const [mode, select] = useState(ticket.mode);
  const [duration, durationChange] = useState('15');
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const { pending, run, error } = useAction(held);
  const decide = (action: 'allow' | 'deny' | 'revoke') => {
    if (!pending)
      void run((ctx) =>
        held.plain.decide(
          { id: ticket.id, action, ...(action === 'allow' && { mode, minutes: Number(duration) }) },
          ctx,
        ),
      );
  };
  if (now >= ticket.expires) return <RowNote>Expired</RowNote>;
  const reads = ticket.operations.filter((k) => offer.reads.includes(k));
  const options = (Object.keys(labels) as Mode[]).filter((k) =>
    k === 'read' ? reads.length : k === 'ask' ? ticket.mode !== 'read' : ticket.mode === 'write',
  );
  return (
    <section data-access-review="" className={css.card}>
      <strong>
        {offer.service} · <bdi>{offer.scope}</bdi>
      </strong>
      <span>
        <bdi>{offer.identity}</bdi> · <bdi>{offer.origin}</bdi>
      </span>
      <span>
        Agent reason: <bdi>{ticket.reason}</bdi>
      </span>
      <span>
        {active ? 'Approved' : 'Requested'}: {labels[ticket.mode]} · {ticket.operations.join(', ')}
      </span>
      <RowNote>
        This session, including subagents and automation. Results may appear in shared transcripts.
      </RowNote>
      {!active && (
        <>
          <RowList>
            <PickRow
              label="Agent access"
              value={mode}
              options={options.map((value) => ({ value, label: labels[value] }))}
              onPick={(value) => {
                if (!pending) select(value as Mode);
              }}
            />
            <PickRow
              label="Duration"
              value={duration}
              options={['5', '15', '60'].map((value) => ({ value, label: `${value} minutes` }))}
              onPick={(value) => {
                if (!pending) durationChange(value);
              }}
            />
          </RowList>
          <span>Allow: {(mode === 'read' ? reads : ticket.operations).join(', ')}</span>
          {!!offer.expires && <span>Connector expires {new Date(offer.expires).toLocaleString()}.</span>}
        </>
      )}
      {ticket.operations.includes('push') && mode === 'ask' && <RowNote>Each push needs separate review in the session connector. It can publish history and trigger CI.</RowNote>}
      {mode === 'write' && ticket.operations.includes('push') ? <>
        <strong>Allow repeated pushes to <bdi>{offer.pushBranch}</bdi> without further approval. This can publish history and trigger CI.</strong>
        {ticket.operations.some(k => k !== 'push' && offer.writes.includes(k)) && <strong>Selected comments can also be posted repeatedly without review.</strong>}
        <span>From <bdi>{offer.pushFolder}</bdi> to <bdi>{offer.pushRepository}</bdi></span>
      </> : mode === 'write' && <strong>Agents can write repeatedly without further approval.</strong>}
      {mode === 'ask' && !ticket.operations.includes('push') && <RowNote>Approve each change separately in this connector.</RowNote>}
      <span>
        {active ? 'Access' : 'Request'} expires {new Date(ticket.expires).toLocaleTimeString()}.
      </span>
      {error && <span role="alert">Could not confirm. Check current access before retrying.</span>}
      <div className={css.actions}>
        {active ? (
          <Button disabled={pending} onClick={() => decide('revoke')}>
            Revoke session access
          </Button>
        ) : (
          <>
            <Button disabled={pending} onClick={() => decide('deny')}>
              Deny
            </Button>
            <Button disabled={pending} hierarchy="primary" onClick={() => decide('allow')}>
              {mode === 'write' ? (ticket.operations.includes('push') ? 'Allow direct pushes' : 'Allow direct writes') : mode === 'ask' ? 'Allow with review' : 'Allow read only'}
            </Button>
          </>
        )}
      </div>
    </section>
  );
}
function Live({ workspace, id }: { workspace: WorkspaceId; id: string }) {
  const remote = useHeld(Owner, { workspace }, fields);
  if (remote.kind !== 'ready')
    return <RowNote>{remote.kind === 'loading' ? 'Checking request…' : 'Access review unavailable.'}</RowNote>;
  const t = remote.held.data.tickets.find((t) => t.id === id);
  return (
    <>
      {t ? (
        <Review key={`${id}:${t.active}`} ticket={t} held={remote.held} />
      ) : (
        <RowNote>Request closed or expired.</RowNote>
      )}
      <details>
        <summary>Session access history</summary>
        {remote.held.data.history.map((event, i) => (
          <RowNote key={i}>{event}</RowNote>
        ))}
      </details>
    </>
  );
}
function Card({ call }: { call: ItemCall }) {
  const me = useMe();
  const id = call.subject?.id;
  if (me?.kind !== 'person' || !me.owner) return <RowNote>Connector access request</RowNote>;
  if (call.status !== 'done' || typeof id !== 'string' || !id)
    return <RowNote>Connector access · {call.status}</RowNote>;
  return <Live workspace={call.session} id={id} />;
}
export default defineFacet((_host, self) =>
  toolCard(self, agentTool(name, 'request-access'), { standalone: true, item: Card }),
);
