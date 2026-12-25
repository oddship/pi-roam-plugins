import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/gitea.ts';

export const app = plugin("oddship.gitea");
export const provider: Provider = source;
