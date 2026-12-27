import { agentTool } from '@earendil-works/pi-roam/v1';
import { app } from './plugin.ts';

export const setup = app.id('setup');
export const setupTool = agentTool(setup, 'publishing');

export function tokenUrl(scope: string, operations: readonly string[]) {
  if (!/^[a-zA-Z0-9][a-zA-Z0-9-]{0,38}\/[\w.-]{1,100}$/.test(scope) || /\/\.{1,2}$/.test(scope)) return;
  const [owner, repository] = scope.split('/');
  const url = new URL('https://github.com/settings/personal-access-tokens/new');
  const p = url.searchParams;
  p.set('target_name', owner!);
  p.set('name', `Pi Roam ${repository}`.slice(0, 40));
  p.set('description', `Pi Roam connector for ${scope}`);
  p.set('expires_in', '90');
  if (operations.includes('push')) p.set('contents', 'write');
  if (operations.includes('workflows')) p.set('actions', 'read');
  if (operations.includes('issues') || operations.includes('comments')) p.set('issues', 'read');
  if (operations.some(op => ['pull-requests', 'pull-files', 'reviews'].includes(op))) p.set('pull_requests', 'read');
  if (operations.includes('comment')) p.set('issues', 'write');
  return url.href;
}
