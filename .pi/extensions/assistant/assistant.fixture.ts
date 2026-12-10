/**
 * テストが使うロールのテンプレート。
 *
 * `types.json` の 1 つのロールと同じ形を、テストで作りやすい既定値つきで返す。
 * 変えたい所だけ渡す。正しい形のロールはここで作り、スキーマ違反の形は `policy/types.test.ts` が自分で組む。
 */

import type { Role } from './policy/types.ts';

/** 変えたい所だけ渡して、ロールを 1 つ作る */
export function aRole(overrides: Partial<Role> = {}): Role {
  return {
    name: 'trial',
    models: ['provider/model'],
    tools: ['read', 'edit', 'bash'],
    worktree: true,
    paths: [],
    bash: [],
    limits: { turns: 40, output: 60000 },
    ...overrides,
  };
}
