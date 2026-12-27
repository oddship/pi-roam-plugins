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
      description: 'Request a Git push from the session checkout. Always requires owner review; may trigger CI.',
      request() { throw Error('Use the session push tool'); },
    },
  },
};
