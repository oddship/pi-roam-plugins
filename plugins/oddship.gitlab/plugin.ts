import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/gitlab.ts';

export const app = plugin("oddship.gitlab");
export const provider: Provider = source;
