import { plugin } from '@earendil-works/pi-roam/v1';
import type { Provider } from './kit/types.ts';
import source from './providers/github.ts';

export const app = plugin("oddship.github");
export const provider: Provider = {
  ...source,
  operations: {
    ...source.operations,
    push: {
      write: true, sensitive: true,
      description: 'Request a Git push from the session checkout. May trigger CI. Reviewed unless direct access to one branch is explicitly approved.',
      request() { throw Error('Use the session push tool'); },
    },
  },
};
