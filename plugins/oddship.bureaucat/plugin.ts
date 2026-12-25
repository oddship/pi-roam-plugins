import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/bureaucat.ts';

export const app = plugin("oddship.bureaucat");
export const provider: Provider = source;
