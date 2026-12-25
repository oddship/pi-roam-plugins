// SPDX-License-Identifier: MIT
import { repository } from '../kit/repository.ts';
import { list, paging } from '../kit/git.ts';
import type { Provider } from '../kit/types.ts';

const github = repository({
  name: 'GitHub',
  prefix: '',
  pageSize: 'per_page',
  auth: (token) => ({ Authorization: `Bearer ${token}` }),
});
export default {
  ...github,
  fixedOrigin: 'https://api.github.com',
  operations: {
    ...github.operations,
    workflows: {
      description: 'Workflow run status by page, without logs or artifacts',
      request(scope, { operation, page, item, text }) {
        if (!github.valid(scope) || operation !== 'workflows' || item !== undefined || text !== undefined)
          throw Error('Expected only a page');
        return {
          path: `/repos/${scope}/actions/runs?${paging(page)}`,
          project(data) {
            if (!data || typeof data !== 'object' || !Object.hasOwn(data, 'workflow_runs'))
              throw Error('Expected workflow runs');
            return list(['id', 'name', 'head_branch', 'status', 'conclusion', 'created_at', 'updated_at'])(
              (data as Record<string, unknown>).workflow_runs,
            );
          },
        };
      },
    },
  },
} satisfies Provider;
