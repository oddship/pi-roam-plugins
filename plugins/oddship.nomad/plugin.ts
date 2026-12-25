import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/nomad.ts';

export const app = plugin("oddship.nomad");
export const provider: Provider = source;
