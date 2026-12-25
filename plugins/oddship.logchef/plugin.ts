import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/logchef.ts';

export const app = plugin("oddship.logchef");
export const provider: Provider = source;
