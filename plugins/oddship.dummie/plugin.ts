import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/dummie.ts';

export const app = plugin("oddship.dummie");
export const provider: Provider = source;
