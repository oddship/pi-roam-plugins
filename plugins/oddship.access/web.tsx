// SPDX-License-Identifier: MIT
import { agentTool, defineFacet, type WorkspaceId } from '@earendil-works/pi-roam/v1';
import { PickRow, RowList, RowNote, useAction, useHeld, useMe, type Held } from '@earendil-works/pi-roam/v1/web';
import { toolCard, type ItemCall } from '@earendil-works/pi-roam/v1/web/transcript';
import { useEffect, useState } from 'react';
import { canTrust, name, Owner, type Mode, type Ticket } from './plugin.ts';
import { Button } from './ui.tsx';
import css from './ui.module.css';

const labels = { read: 'Read only', ask: 'Review each write', write: 'Direct writes' };
const fields = ['tickets', 'history', 'projectTickets'] as const;
function Review({ ticket, held }: { ticket: Ticket; held: Held<typeof Owner, typeof fields> }) {
  const { offer, active } = ticket;
  const [mode, select] = useState(ticket.mode);
  const [duration, durationChange] = useState('15');
  const trust = mode === 'write' && canTrust(ticket);
  const [scope, setScope] = useState('session');
  const chooseScope = !active && trust && duration === '0' && !!offer.project;
  const project = active ? held.data.projectTickets.some(t => t.id === ticket.id) : chooseScope && scope === 'project';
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
          { id: ticket.id, action, ...(project && action !== 'deny' && { project: offer.project }), ...(action === 'allow' && { mode, minutes: Number(duration) }) },
          ctx,
        ),
      );
  };
  if (ticket.expires && now >= ticket.expires) return <RowNote>Expired</RowNote>;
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
        {project ? 'All current and future sessions in this project' : 'This session'}, including subagents and automation. Results may appear in shared transcripts.
      </RowNote>
      {!active && (
        <>
          <RowList>
            <PickRow
              label="Agent access"
              value={mode}
              options={options.map((value) => ({ value, label: labels[value] }))}
              onPick={(value) => {
                if (!pending) { select(value as Mode); durationChange('15'); setScope('session'); }
              }}
            />
            <PickRow
              label="Duration"
              value={duration}
              options={[
                ...['5', '15', '60'].map((value) => ({ value, label: `${value} minutes` })),
                ...(trust ? [{ value: '0', label: 'Trust indefinitely' }] : []),
              ]}
              onPick={(value) => {
                if (!pending) { durationChange(value); setScope('session'); }
              }}
            />
            {chooseScope && <PickRow
              label="Scope"
              value={scope}
              options={[{ value: 'session', label: 'This session' }, { value: 'project', label: 'This project' }]}
              onPick={value => { if (!pending) setScope(value); }}
            />}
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
      {trust && (active ? ticket.expires === 0 : duration === '0') &&
        <RowNote>Trust survives restarts until revoked or the connection changes. GitHub credentials can still expire.</RowNote>}
      {ticket.expires !== 0 && <span>
        {active ? 'Access' : 'Request'} expires {new Date(ticket.expires).toLocaleTimeString()}.
      </span>}
      {error && <span role="alert">Could not confirm. Check current access before retrying.</span>}
      <div className={css.actions}>
        {active ? (
          <Button disabled={pending} onClick={() => decide('revoke')}>
            {project ? 'Revoke project access' : 'Revoke session access'}
          </Button>
        ) : (
          <>
            <Button disabled={pending} onClick={() => decide('deny')}>
              Deny
            </Button>
            <Button disabled={pending} hierarchy="primary" onClick={() => decide('allow')}>
              {project ? 'Trust project and allow pushes' : trust && duration === '0' ? 'Trust indefinitely and allow pushes' : mode === 'write' ? (ticket.operations.includes('push') ? 'Allow direct pushes' : 'Allow direct writes') : mode === 'ask' ? 'Allow with review' : 'Allow read only'}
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
  const t = [...remote.held.data.tickets, ...remote.held.data.projectTickets].find(t => t.id === id);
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
function ProjectTrust({ workspace }: { workspace: WorkspaceId }) {
  const remote = useHeld(Owner, { workspace }, fields);
  if (remote.kind !== 'ready') return null;
  const { held } = remote;
  return <>{held.data.projectTickets.map(ticket => (
    <details key={ticket.id}>
      <summary>Manage project push access · <bdi>{ticket.offer.scope}</bdi></summary>
      <Review ticket={ticket} held={held} />
    </details>
  ))}</>;
}
function StatusCard({ call }: { call: ItemCall }) {
  const me = useMe();
  return me?.kind === 'person' && me.owner ? <ProjectTrust workspace={call.session} /> : null;
}
export default defineFacet((_host, self) => {
  toolCard(self, agentTool(name, 'request-access'), { standalone: true, item: Card });
  toolCard(self, agentTool(name, 'access-status'), { item: StatusCard });
});
