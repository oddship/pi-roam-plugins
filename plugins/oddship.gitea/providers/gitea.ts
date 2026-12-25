// SPDX-License-Identifier: MIT
import { repository } from '../kit/repository.ts';

export default repository({
  name: 'Gitea',
  prefix: '/api/v1',
  pageSize: 'limit',
  auth: (token) => ({ Authorization: `token ${token}` }),
});
