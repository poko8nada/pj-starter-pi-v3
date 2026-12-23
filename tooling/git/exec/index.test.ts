/**
 * Git を起動するときの環境の作り方を試す。
 *
 * フック由来の `GIT_*` が残ると別のリポジトリを操作するため、環境の組み立てだけを確かめる。
 */
import { describe, expect, it } from 'vitest';
import { gitEnv } from './index.ts';

describe('gitEnv', () => {
  it('(happy) フック由来の変数と通常の変数が混在する → 元の環境から GIT_* だけを除いたコピーになる', () => {
    const env = {
      GIT_DIR: '/hook/.git',
      GIT_INDEX_FILE: '/hook/.git/index',
      GIT_AUTHOR_NAME: 'hook',
      PATH: '/usr/bin:/bin',
      HOME: '/home/tester',
    };
    const original = { ...env };

    expect(gitEnv(env)).toEqual({ PATH: '/usr/bin:/bin', HOME: '/home/tester' });
    expect(env).toEqual(original);
  });
});
