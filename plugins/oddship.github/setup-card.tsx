import { idOf, type WorkspaceId } from '@earendil-works/pi-roam/v1';
import { CheckRow, RowNote, RowList, useAction, useHeld, useMe, useThing, useThings, useWorkspace } from '@earendil-works/pi-roam/v1/web';
import type { ItemCall } from '@earendil-works/pi-roam/v1/web/transcript';
import { useRef, useState } from 'react';
import { Kind, Manage } from './kit/contract.ts';
import { Actions, Button, Field, Input, Pane } from './ui.tsx';
import { tokenUrl } from './setup.ts';

export function TokenLink({ scope, operations }: { scope: string; operations: readonly string[] }) {
  const href = tokenUrl(scope, operations);
  if (!href) return <RowNote>Enter a GitHub repository as owner/name.</RowNote>;
  return <div>
    <a href={href} target="_blank" rel="noopener noreferrer">Generate GitHub token ↗</a>
    <RowNote>On GitHub, select only <bdi>{scope}</bdi>. Check the permissions before generating.</RowNote>
  </div>;
}

export function SetupCard({ call }: { call: ItemCall }) {
  const me = useMe();
  const scope = call.subject?.repository;
  if (me?.kind !== 'person' || !me.owner || call.status !== 'done' || typeof scope !== 'string' || !tokenUrl(scope, []))
    return <RowNote>GitHub publishing setup · Pi owner only</RowNote>;
  return <AtSession session={call.session} scope={scope} />;
}
const info = ['info'] as const;
function AtSession({ session, scope }: { session: WorkspaceId; scope: string }) {
  const s = useWorkspace(session, info);
  const parent = s.kind === 'ready' && s.held.data.info.present && s.held.data.info.parent;
  if (!parent) return <RowNote>Open this in a coding project.</RowNote>;
  return <Project key={`${parent}:${scope}`} workspace={parent} scope={scope} />;
}
const operations = ['summary', 'push', 'workflows'];
function Project({ workspace, scope }: { workspace: WorkspaceId; scope: string }) {
  const place = useWorkspace(workspace, info);
  const project = place.kind === 'ready' ? place.held : undefined;
  const details = project?.data.info;
  const list = useThings(workspace, { kind: Kind });
  const row = list.kind === 'ready' ? list.rows.at(-1) : undefined;
  const thing = row && idOf(Kind, row);
  const local = useThing(Kind, workspace, thing, ['grant'] as const);
  const remote = useHeld(Manage, {}, ['limits'] as const);
  const manage = remote.kind === 'ready' ? remote.held : undefined;
  const action = useAction(manage);
  const secret = useRef<HTMLInputElement>(null);
  const [branch, setBranch] = useState('main');
  const [repeat, setRepeat] = useState(false);
  const [message, report] = useState('');
  const make = project?.can.make;
  if (!details?.present || details.kind !== 'pi.coding.project' || !make || list.kind !== 'ready' || !manage)
    return <RowNote>Project settings unavailable. Open this as the Pi owner in a coding project.</RowNote>;
  const limits = manage.data.limits;
  if (limits.managed || limits.origin !== 'https://api.github.com' || operations.some(k => !limits.operations.includes(k)))
    return <RowNote>Configure this managed connection in project settings.</RowNote>;
  if (row && (row.from !== null || !thing || local.kind !== 'ready' || !local.held.can.manage))
    return <RowNote>Check the existing GitHub connection in project settings.</RowNote>;
  const grant = local.kind === 'ready' && thing ? local.held.data.grant : undefined;
  if (grant?.identity || grant?.revision) return <RowNote>{grant.identity ? `GitHub connected to ${grant.scope}.` : 'Disconnected.'} Manage access in {details.name} settings.</RowNote>;
  async function save() {
    if (!manage || !make || action.pending) return;
    const token = secret.current?.value.trim();
    if (!token || (repeat && !branch.trim())) return report('Enter a token and check the branch.');
    if (secret.current) secret.current.value = '';
    report('');
    const result = await action.run(async ctx => {
      const target = thing ?? (await make.makeThing({ kind: Kind.name, name: 'GitHub', input: {} }, ctx)).thing;
      await manage.plain.configure({ workspace, thing: target, token, grant: {
        origin: 'https://api.github.com', scope, revision: '', identity: '', operations,
        shared: true, requests: true, agents: false, direct: false, expires: 0,
        ...(repeat && { pushBranch: branch.trim() }),
      } }, ctx);
    });
    report(result.kind === 'done' ? 'Saved.' : 'Could not confirm setup. Check project settings and repository permissions.');
  }
  return <Pane>
    <strong>Connect GitHub · {details.name}</strong>
    <div>{scope} · Contents write, Actions read</div>
    <TokenLink scope={scope} operations={operations} />
    <Field label="Service account token"><Input type="password" autoComplete="off" ref={secret} disabled={action.pending} /></Field>
    <RowNote>Use a dedicated service account. Sent to api.github.com and saved in Pi Secrets, not chat. Shared with project participants until revoked or the token expires.</RowNote>
    <RowList><CheckRow label="Allow requests for repeated pushes to one branch" checked={repeat} disabled={action.pending} onChange={setRepeat} /></RowList>
    {repeat && <Field label="Branch"><Input value={branch} disabled={action.pending} maxLength={200} onChange={e => setBranch(e.target.value)} /></Field>}
    <RowNote>{repeat ? 'After owner approval, automation and subagents can also push to this branch for the duration you choose, including until revoked.' : 'You review each push.'} Saving does not authorize a push.</RowNote>
    <Actions><Button hierarchy="primary" disabled={action.pending} onClick={save}>Connect to project</Button></Actions>
    <span role="status">{message}</span>
  </Pane>;
}
