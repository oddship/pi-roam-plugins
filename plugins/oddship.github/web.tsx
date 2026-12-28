// GitHub only
import { agentTool, idOf, type WorkspaceId } from '@earendil-works/pi-roam/v1';
import { useThings } from '@earendil-works/pi-roam/v1/web';
import { livePush } from './push-review.ts';
import { toolCard, type ItemCall } from '@earendil-works/pi-roam/v1/web/transcript';
import { SetupCard, TokenLink } from './setup-card.tsx';
import { setupTool } from './setup.ts';
// End GitHub only
import { defineFacet, Translations } from '@earendil-works/pi-roam/v1';
import {
  CheckRow, PickRow, PlugConnectIcon, RowHeading, RowList, RowNote, thingPage,
  useAction, useHeld, useMakeState, useMe, useThing,
  type Held, type MakeProps, type ThingSettingsProps, type ThingViewProps,
} from '@earendil-works/pi-roam/v1/web';
import { Link } from '@earendil-works/elanor-react';
import { recovery } from './kit/problems.ts';
import { pushDiagnostic } from './kit/push-errors.ts';
import { present, type Result } from './kit/result.ts';
import { useEffect, useRef, useState } from 'react';
import { app, provider } from './plugin.ts';
import { Kind, labels, Manage, type Grant } from './kit/contract.ts';
import { Actions, ApprovalCard, Button, Field, Input, NumberInput, Output, Pane, TextArea } from './ui.tsx';

const read = ['grant'] as const;
const review = ['grant', 'pending', 'audit', 'activity'] as const;
type SettingsProps = ThingSettingsProps<typeof Kind, typeof read>;
type ViewProps = ThingViewProps<typeof Kind, typeof read>;
const approval = 'The Pi owner must approve each write in this workspace within five minutes.';
const pendingStorage = 'Pi stores pending inputs locally in this connector, outside the secrets vault. Do not include secrets.';
const verifyWrite = `The write may already have succeeded. Check ${provider.name} directly before trying again. An attempt alone does not confirm delivery.`;
const allowsDirect = (operations: readonly string[]) => operations.some(id => provider.operations[id]?.write && !provider.operations[id]?.sensitive);
const allowsWrites = (operations: readonly string[]) => operations.some(id => provider.operations[id]?.write);

function Make({ onState }: MakeProps<{}>) {
  const me = useMe();
  const owner = me?.kind === 'person' && me.owner;
  useMakeState(onState, () => owner ? { kind: 'ready', input: {}, name: provider.name } :
    { kind: 'missing', line: 'Only the Pi owner can create access.' }, [owner]);
  return <RowNote>{owner ? 'Starts disconnected. Open Settings to choose an account and permissions.' : 'Pi owner only.'}</RowNote>;
}

function audience(shared: boolean, agents: boolean) {
  if (!shared) return 'Personal · Only the Pi owner can run operations. No agent access.';
  const people = 'Viewers can see account details and scope. Participants can run selected operations. Check inherited access, including groups.';
  return agents
    ? `${people} Session agents and automation can use this account. Anyone who can prompt an agent can influence it. Transcript readers can see its results.`
    : `${people} No agent access.`;
}

function accountLabel(grant: Grant) {
  // Older shared grants may contain the full email in the identity field.
  return grant.shared && provider.name === 'LogChef' ? 'LogChef account' : grant.identity;
}

function Summary({ grant }: { grant: Grant }) {
  if (!grant.identity) return <RowNote>Disconnected. The Pi owner can enable access in Settings.</RowNote>;
  return <div>
    <strong>{accountLabel(grant)} · {grant.scope}</strong>
    <div>{grant.origin}</div>
    <div>{grant.requests ? 'Shared · Agents need session approval.' : audience(grant.shared, grant.agents)}</div>
    {!grant.operations.length && <RowNote>Access suspended. Operations, policy or placement changed. Review the current permissions in Settings and save a new grant or revoke access.</RowNote>}
    <div>{grant.operations.join(', ')} · {grant.expires ? `Expires ${new Date(grant.expires).toLocaleString()}` : 'Until revoked'}</div>
    {grant.pushBranch && <div>Direct push requests allowed for {grant.pushBranch} only.</div>}
    {allowsWrites(grant.operations) && <div>{grant.direct || grant.pushBranch ? 'Direct access needs explicit session approval. Other writes require individual review.' : approval}</div>}
  </div>;
}

function Settings(props: SettingsProps) {
  const me = useMe();
  const { grant } = props.held.data;
  return <Pane>
    <Summary grant={grant} />
    {me?.kind === 'person' && me.owner && !props.readOnly ?
      <Remote {...props} key={JSON.stringify([me.person, props.workspace, props.thing, grant.revision])} /> :
      <RowNote>Only the Pi owner with edit access can manage permissions.</RowNote>}
  </Pane>;
}

function Remote(props: SettingsProps) {
  const remote = useHeld(Manage, {}, ['limits'] as const);
  if (remote.kind !== 'ready') return <RowNote>{remote.kind === 'loading' ? 'Loading…' : 'Management unavailable.'}</RowNote>;
  return <Editor key={JSON.stringify(remote.held.data.limits)} {...props} remote={remote.held} />;
}

function Outcome({ output }: { output: string | Result }) {
  if (typeof output === 'string') return <Output>{output}</Output>;
  return <>
    {output.summary && <strong>{output.summary}</strong>}
    {output.links?.length && <Actions>{output.links.map(({ href, label }) =>
      <Link key={label} href={href} target="_blank" rel="noopener noreferrer">{label}</Link>)}</Actions>}
    <Output>{formatResult(output.result)}</Output>
  </>;
}

function Feedback({ message }: { message: string | Result }) {
  const line = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (message) line.current?.scrollIntoView({ block: 'nearest' });
  }, [message]);
  return <div ref={line} role="status">{message && <Outcome output={message} />}</div>;
}

function Editor({ workspace, thing, held, remote }: SettingsProps & { remote: Held<typeof Manage, readonly ['limits']> }) {
  const current = held.data.grant;
  const limits = remote.data.limits;
  const action = useAction(remote);
  const password = useRef<HTMLInputElement>(null);
  const [message, report] = useState('');
  const [confirm, ask] = useState(false);
  const [origin, setOrigin] = useState(limits.origin || current.origin);
  const [saved, link] = useState<{ generation: string; identity: string; origin: string }>();
  async function useSaved() {
    const result = await action.run(ctx => remote.plain.saved({},ctx));
    if (result.kind !== 'done') return report('No matching saved account available on this personal Pi.');
    report('');
    share(false);
    allow(false);
    request(false);
    direct(false);
    choose(operations.filter(id => !provider.operations[id]?.write));
    setOrigin(result.value.origin);
    link(result.value);
  }
  const [scope, setScope] = useState(current.scope);
  const [shared, share] = useState(current.shared);
  const [requests, request] = useState(!!current.requests);
  const [immediate, direct] = useState(!!current.direct && !limits.managed);
  const [branch, setBranch] = useState('');
  const [agents, allow] = useState(current.agents);
  const [operations, choose] = useState(current.operations);
  const [duration, select] = useState(current.identity ? 'keep' : '60');
  const busy = action.pending;
  async function save(revoke: boolean) {
    if (busy) return;
    report('');
    const revision = current.revision;
    if (revoke) {
      const result = await action.run(ctx => remote.plain.revoke({ workspace, thing, revision }, ctx));
      ask(false);
      report(result.kind === 'done' ? 'Access revoked.' : 'Could not confirm revocation. Check current access.');
      return;
    }
    const token = password.current?.value.trim();
    const expires = duration === 'keep' ? current.expires : duration === '0' ? 0 : Date.now() + Number(duration) * 60000;
    if (!provider.valid(scope.trim())) return report(`Check ${provider.resource}.`);
    if (!origin.trim()) return report('Enter an HTTPS origin.');
    if (!saved && !token) return report('Enter a token.');
    if (operations.includes('push') && (!shared || !requests || !operations.includes('summary'))) return report('Push needs session requests and summary.');
    if (!operations.length) return report('Select at least one operation.');
    if (expires && expires <= Date.now()) return report('Access expired. Choose a new duration before saving.');
    if (password.current) password.current.value = '';
    const grant = { revision, identity: '', origin: origin.trim(), scope: scope.trim(), operations, shared, agents: shared && agents, expires,
      ...(shared && requests && !limits.managed && operations.includes('push') && branch.trim() && { pushBranch: branch.trim() }),
      requests: shared && requests, direct: shared && requests && immediate && !limits.managed && allowsDirect(operations) };
    const result = await action.run(ctx => saved ? remote.plain.link({ workspace, thing, grant, generation: saved.generation },ctx) : remote.plain.configure({ workspace, thing, grant, token: token! }, ctx));
    report(result.kind === 'done' ? 'Access saved.' : recovery(result, 'Access not saved. Check the service address, token permissions and selected resource.'));
  }
  const feedback = <Feedback message={message} />;
  if (confirm) return <>
    <strong>Revoke access for {accountLabel(current)} to {current.scope}? This does not invalidate the token at {provider.name} or erase earlier results.</strong>
    <Actions>
      <Button disabled={busy} semantic="negative" onClick={() => save(true)}>Confirm revoke</Button>
      <Button disabled={busy} onClick={() => ask(false)}>Cancel</Button>
    </Actions>
  </>;
  const revoke = current.identity && <Actions><Button disabled={busy} semantic="negative" onClick={() => { report(''); ask(true); }}>Revoke access</Button></Actions>;
  if (!limits.operations.length || (!limits.managed && current.revision.includes(':'))) {
    return <>{revoke}{feedback}<RowNote>Restore the server policy before configuring access.</RowNote></>;
  }
  return <>
    {revoke}
    {feedback}
    <RowHeading>{current.identity ? 'Replace access' : 'Connect account'}</RowHeading>
    {limits.managed && <RowNote>Managed by server policy. Only permitted operations are shown.</RowNote>}
    {limits.managed && <Actions>{saved ? <Button disabled={busy} onClick={() => { link(undefined); setOrigin(limits.origin || current.origin); }}>Use a separate token</Button> :
      <Button disabled={busy} onClick={useSaved}>Use saved account</Button>}</Actions>}
    {saved ? <RowNote>{saved.identity} at {saved.origin} · Owner-only reads. No token is copied.</RowNote> : limits.origin ? <RowNote>Token destination: {limits.origin}</RowNote> :
      <Field label="HTTPS origin"><Input disabled={busy} value={origin} maxLength={300} onChange={e => setOrigin(e.target.value)} /></Field>}
    <Field label={provider.resource}><Input aria-label={provider.resource} disabled={busy} value={scope} maxLength={200} onChange={e => setScope(e.target.value)} /></Field>
    <RowList>
      {!saved && <CheckRow label="Share a service account" description="Use a dedicated service token. Shared account details may include an email address." disabled={busy} checked={shared}
        onChange={next => { share(next); allow(false); request(false); direct(false); if (password.current) password.current.value = ''; }} />}
      {shared && <CheckRow label="Allow session agents" description="Includes automation. Results can appear in shared transcripts." checked={agents} disabled={busy} onChange={next => {allow(next); request(false); direct(false);}} />}
      {shared && !agents && <CheckRow label="Let agents request session access" description="Requires Connector access. Agents can see scope and operations. The Pi owner must approve each session." checked={requests} disabled={busy} onChange={next => {request(next); direct(false);}} />}
      {shared && requests && !limits.managed && allowsDirect(operations) && <CheckRow label="Allow requests for direct writes" description="If separately approved, agents can post comments without individual review. Push permission is separate." checked={immediate} disabled={busy} onChange={direct} />}
      <PickRow label="Duration" value={duration} onPick={value => { if (!busy) select(value); }} options={[
        ...(current.identity ? [{ value: 'keep', label: 'Keep current expiry' }] : []),
        { value: '60', label: '1 hour' }, { value: '480', label: '8 hours' }, { value: '0', label: 'Until revoked' },
      ]} />
    </RowList>
    <RowNote>{requests ? 'Shared · Approval includes automation and subagents. Results can appear in shared transcripts.' : audience(shared, agents)}</RowNote>
    <RowHeading>Allowed operations</RowHeading>
    {limits.operations.includes('push') && <RowNote>Push needs a shared account, session requests and summary. Blank branch means review every push.</RowNote>}
    <RowList>{Object.entries(provider.operations).filter(([id,op]) => limits.operations.includes(id) && !(saved && op.write)).map(([id, op]) =>
      <CheckRow key={id} label={id} description={`${op.write ? 'Write · ' : ''}${op.sensitive ? 'Sensitive · ' : ''}${op.description}`}
        disabled={busy} checked={operations.includes(id)} onChange={on => choose(on ? [...operations, id] : operations.filter(x => x !== id))} />
    )}</RowList>
    {shared && requests && !limits.managed && operations.includes('push') && <>
      <Field label="Direct push branch (optional)"><Input value={branch} disabled={busy} maxLength={200} onChange={e => setBranch(e.target.value)} /></Field>
      <RowNote>Set one branch to allow requests for repeated pushes without further prompts. Saving checks the repository. Leave blank to require review, including when replacing access.</RowNote>
    </>}
    {allowsWrites(operations) && <RowNote>{branch.trim() && requests && operations.includes('push') ? 'Direct pushes need a separate session approval.' : requests && immediate ? 'Direct session approval permits repeated comments only.' : approval} {pendingStorage}</RowNote>}
    {/* GitHub only */}
    {!saved && <TokenLink scope={scope.trim()} operations={operations} />}
    {/* End GitHub only */}
    {!saved && <Field label="Token"><Input key={origin} type="password" ref={password} autoComplete="off" disabled={busy} maxLength={4096} /></Field>}
    <Actions><Button hierarchy="primary" disabled={busy} onClick={() => save(false)}>Save access</Button></Actions>
  </>;
}

function View(props: ViewProps) {
  const me = useMe();
  const { grant } = props.held.data;
  const owner = me?.kind === 'person' && me.owner;
  const [now, tick] = useState(Date.now);
  useEffect(() => {
    const timer = setInterval(() => tick(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  const expired = grant.expires > 0 && grant.expires <= now;
  const key = JSON.stringify([props.workspace, props.thing, grant.revision, me?.kind === 'person' && me.person]);
  return <Pane>
    <Summary grant={grant} />
    {owner && props.held.can.manage && <Review {...props} key={`review:${key}`} now={now} />}
    {grant.identity && (expired ? <RowNote>Access expired. Ask the owner to renew access in Settings with a new duration.</RowNote> :
      me?.kind === 'person' && (grant.shared || owner) && props.held.can.use && grant.operations.some(k => k !== 'push') ?
        <Runner key={key} held={props.held} /> : <RowNote>View only.</RowNote>)}
  </Pane>;
}

function formatResult(value: string) {
  try { return JSON.stringify(JSON.parse(value), null, 2); }
  catch { return value; }
}

function Runner({ held }: Pick<ViewProps, 'held'>) {
  const { grant } = held.data;
  const runnable = grant.operations.filter(k => k !== 'push');
  const [operation, pick] = useState(runnable[0]!);
  const [item, setItem] = useState('');
  const [text, setText] = useState('');
  const [page, setPage] = useState('');
  const [output, show] = useState<string | Result>('');
  const action = useAction(held);
  const op = provider.operations[operation];
  const busy = action.pending;
  async function run() {
    const use = held.can.use;
    if (!use || !op || busy) return;
    const input = { operation, ...(item.trim() && { item: item.trim() }), ...(page && { page: Number(page) }), ...(text && { text }) };
    if (page && (!Number.isInteger(Number(page)) || Number(page) < 1 || Number(page) > 1000)) return show('Enter a page from 1 to 1000.');
    try { op.request(grant.scope, input); }
    catch (error) { return show(error instanceof Error ? error.message : 'Check the operation inputs.'); }
    show('');
    const result = await action.run(ctx => use.run({ revision: grant.revision, input }, ctx));
    if (result.kind === 'done') show(present(grant, input, result.value));
    else show(recovery(result, op.write
      ? 'Request not confirmed. Ask the owner to check pending requests.'
      : 'Operation not confirmed. Check the selected resource and inputs, then verify access in Settings.'));
  }
  return <>
    <RowList><PickRow label="Operation" value={operation} options={runnable.map(value => ({ value, label: value }))}
      onPick={next => {
        if (busy || next === operation) return;
        pick(next); setItem(''); setPage(''); setText(''); show('');
      }} /></RowList>
    <RowNote>{op?.description}{operation !== 'summary' && ' · Leave unused fields blank.'}</RowNote>
    {operation !== 'summary' && <>
      <Field label="Item"><Input aria-label="Item" disabled={busy} maxLength={200} value={item} onChange={e => setItem(e.target.value)} /></Field>
      {!op?.write && <Field label="Page"><NumberInput disabled={busy} min={1} max={1000} value={page} onChange={e => setPage(e.target.value)} /></Field>}
      <Field label="Text"><TextArea aria-label="Text" rows={3} disabled={busy} maxLength={8000} value={text} onChange={e => setText(e.target.value)} /></Field>
    </>}
    {op?.write && <RowNote>{pendingStorage}</RowNote>}
    <Actions><Button disabled={busy || !op} hierarchy="primary" onClick={run}>{op?.write ? 'Request approval' : 'Run'}</Button></Actions>
    <div role="status">{busy ? 'Running…' : <Outcome output={output} />}</div>
  </>;
}

function Review({ workspace, thing, held, now }: ViewProps & { now: number }) {
  const queue = useThing(Kind, workspace, thing, review);
  const action = useAction(held);
  const [message, report] = useState<string | Result>('');
  const grant = held.data.grant;
  const writes = allowsWrites(grant.operations);
  if (queue.kind !== 'ready') return <RowNote>{queue.kind === 'loading' ? 'Loading activity…' : 'Activity unavailable.'}</RowNote>;
  if (queue.held.data.grant.revision !== grant.revision) return <RowNote>Refreshing activity…</RowNote>;
  const { audit, activity } = queue.held.data;
  const pending = writes ? queue.held.data.pending.filter(ticket =>
    grant.operations.includes(ticket.input.operation) && provider.operations[ticket.input.operation]?.write) : [];
  async function decide(id: string, approve: boolean) {
    const manage = held.can.manage;
    if (!manage || action.pending) return;
    report('');
    const result = await action.run(ctx => manage.decide({ id, approve }, ctx));
    if (result.kind === 'done') {
      const ticket = pending.find(entry => entry.id === id);
      report(approve && ticket ? present(grant, ticket.input, result.value) : result.value);
    }
    else if (approve && result.kind === 'failed' && pending.some(t => t.id === id && t.input.operation === 'push'))
      report(pushDiagnostic(result.error) ?? recovery(result, verifyWrite));
    else report(approve ? `${recovery(result, 'Approval outcome unknown.')} ${verifyWrite}` : recovery(result, 'Denial not confirmed. Check pending requests.'));
  }
  return <>
    <Feedback message={message} />
    {pending.length > 0 && <RowHeading>Pending approval</RowHeading>}
    {pending.map(ticket => <ApprovalCard key={ticket.id} ticket={ticket} account={accountLabel(grant)}
      origin={grant.origin} resource={grant.scope} decide={decide} busy={action.pending}
      expired={ticket.expires <= now || (grant.expires > 0 && grant.expires <= now)} />)}
    <details>
      <summary>Activity ({activity.length + audit.length})</summary>
      {!activity.length && !audit.length && <RowNote>No activity yet.</RowNote>}
      {activity.length > 0 && <RowNote>Latest 200 events. For an uncertain write or an attempt without a result, check {provider.name} before retrying.</RowNote>}
      {activity.map(entry => <details key={`${entry.id}:${entry.event}`}>
        <summary>{new Date(entry.time).toLocaleString()} · {entry.operation} · <strong>{entry.event}</strong></summary>
        <Output>{`Resource: ${entry.scope}\nActor: ${entry.actor}\nWorkspace: ${entry.workspace}\nReference: ${entry.id}`}</Output>
      </details>)}
      {audit.length > 0 && <details><summary>Earlier audit ({audit.length})</summary><Output>{audit.join('\n')}</Output></details>}
    </details>
  </>;
}

export default defineFacet((_host, self) => {
// GitHub only
  toolCard(self, agentTool(Kind.name, 'push'), { standalone: true, item: PushCard });
  toolCard(self, setupTool, { standalone: true, item: SetupCard });
// End GitHub only
  self.contribute(Translations, labels.translations);
  const title = labels.message('title');
  thingPage(self, Kind, {
    title, icon: PlugConnectIcon, configuration: true, hiddenLine: labels.message('hidden'),
    make: { component: Make }, settings: { read, component: Settings },
    views: [{ id: app.view('operations'), title, area: 'main', read, component: View }],
  });
});
// GitHub only
function PushCard({ call }: { call: ItemCall }) {
  const me = useMe();
  const id = call.subject?.id;
  if (call.status !== 'done' || typeof id !== 'string' || !id)
    return <RowNote>GitHub push · {call.status === 'done' ? 'See tool result' : call.status}</RowNote>;
  if (me?.kind !== 'person' || !me.owner) return <RowNote>GitHub push · Owner review</RowNote>;
  return <PushReview key={id} workspace={call.session} id={id} />;
}

function PushReview({ workspace, id }: { workspace: WorkspaceId; id: string }) {
  const list = useThings(workspace, { kind: Kind });
  const row = list.kind === 'ready' && list.rows.at(-1);
  const queue = useThing(Kind, workspace, row ? idOf(Kind, row) : undefined, ['grant', 'pending'] as const);
  const held = queue.kind === 'ready' ? queue.held : undefined;
  const action = useAction(held);
  const [message, report] = useState<string | Result>('');
  const [now, tick] = useState(Date.now);
  const ticket = held && livePush(held.data.pending, id, now);
  const expires = ticket?.expires;
  useEffect(() => {
    if (!expires) return;
    const timer = setTimeout(() => tick(Date.now()), Math.max(0, expires - Date.now()));
    return () => clearTimeout(timer);
  }, [expires]);
  const manage = held?.can.manage;
  async function decide(approve: boolean) {
    if (!manage || action.pending || !ticket || ticket.expires <= Date.now()) return;
    const result = await action.run(ctx => manage.decide({ id, approve }, ctx));
    if (approve && result.kind === 'failed') return report(pushDiagnostic(result.error) ?? recovery(result, verifyWrite));
    report(result.kind === 'done' ? approve && held ? present(held.data.grant, ticket.input, result.value) : result.value : approve ? `Push not confirmed. ${verifyWrite}` : 'Denial not confirmed.');
  }
  if (message || action.pending) return <Feedback message={message || 'Processing GitHub review…'} />;
  if (list.kind === 'loading' || queue.kind === 'loading') return <RowNote>Checking push request…</RowNote>;
  if (!held || !manage) return <RowNote>GitHub push review unavailable.</RowNote>;
  const { grant } = held.data;
  if (!ticket?.preview || !grant.operations.includes('push') || (grant.expires && grant.expires <= now))
    return <RowNote>GitHub push request closed or expired.</RowNote>;
  return <Pane><ApprovalCard ticket={ticket} account={accountLabel(grant)} origin={grant.origin}
    resource={grant.scope} expired={false} busy={action.pending} decide={(_, approve) => decide(approve)} /></Pane>;
}
// End GitHub only
