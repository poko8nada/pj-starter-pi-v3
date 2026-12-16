/**
 * git を起動するときの環境の作り方を試す。
 *
 * フック（lefthook など）の中で走ると、git の変数が `process.env` に載る。ここでは git の起動は見ず、
 * 環境の組み立てだけを見る。
 */

import { describe, expect, it } from 'vitest';
import { gitEnv } from './git-env.mjs';

describe('gitEnv', () => {
  it('(happy) フック由来の変数と位置指定以外の Git の変数と通常の変数が混在 → GIT_* 以外をすべて引き継いだコピーになる', () => {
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
