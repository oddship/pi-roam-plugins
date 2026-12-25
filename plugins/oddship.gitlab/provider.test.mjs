// SPDX-License-Identifier: MIT
import assert from 'node:assert/strict';
import test from 'node:test';
import gitlab from './providers/gitlab.ts';

const scope = 'group/project';
const jobs = (item) => gitlab.operations['pipeline-jobs'].request(scope, { operation: 'pipeline-jobs', item });

test('IDs from a pipeline listing work unchanged in the jobs endpoint', () => {
  const listing = gitlab.operations.pipelines.request(scope, { operation: 'pipelines' });
  const rows = listing.project([{ id: 2147483648 }, { id: Number.MAX_SAFE_INTEGER }, { id: '9223372036854775807' }]);
  assert.deepEqual(rows.map((row) => String(row.id)), ['2147483648', '9007199254740991', '9223372036854775807']);
  for (const row of rows) {
    const item = String(row.id);
    assert.equal(jobs(item).path, `/api/v4/projects/group%2Fproject/pipelines/${item}/jobs?page=1&per_page=10`);
  }
});

test('pipeline IDs must be positive decimal strings in signed 64-bit range', () => {
  for (const item of [undefined, 1, '', '0', '-1', '01', '1e2', '1/2', '9223372036854775808']) {
    assert.throws(() => jobs(item), /pipeline ID/);
  }
  assert.throws(() => gitlab.operations.issues.request(scope, { operation: 'issues', item: '2147483648' }));
});
