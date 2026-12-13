/**
 * git を起動するときの環境の作り方を試す。
 *
 * フック（lefthook など）の中で走ると、git の変数が `process.env` に載る。ここでは git の起動は見ず、
 * 環境の組み立てだけを見る。
 */

import { describe, expect, it } from 'vitest';
import { gitEnv } from './git-env.mjs';

describe('gitEnv', () => {
  it('(happy) フック由来の変数と通常の変数が混在 → 通常の環境だけを引き継ぐ', () => {
    const index = '/hook/.git/index';
    const path = '/usr/bin:/bin';

    expect(gitEnv({ GIT_INDEX_FILE: index, PATH: path })).toEqual({ PATH: path });
  });
});
