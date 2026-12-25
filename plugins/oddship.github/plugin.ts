import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/github.ts';

export const app = plugin("oddship.github");
export const provider: Provider = source;
