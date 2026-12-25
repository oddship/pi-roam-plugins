import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/mattermost.ts';

export const app = plugin("oddship.mattermost");
export const provider: Provider = source;
