/**
 * `scripts/harness-sync/list/index.mjs` の一覧の読み取りを fake root で試す。
 *
 * `readList` は `setting.json` を読み、欠けた項目を空にし、壊れた形はパス入りの 1 行のエラーで投げる。
 */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeJson } from '../../../test/scripts.fixture.ts';
import { readList } from './index.mjs';

describe('readList', () => {
  it('(empty) copy と push を書かない → 空として返す', () => {
    const starter = '~/Desktop/main/_pj-starter-pi-v3';
    const root = fakeRoot();
    writeJson(root, 'scripts/harness-sync/setting.json', { starter });
    expect(readList(root)).toEqual({ starter, copy: [], push: [] });
  });

  it('(error) 一覧のパスが無い → パスを入れた誤りで投げる', () => {
    const root = fakeRoot();
    const missing = join(root, 'scripts', 'harness-sync', 'setting.json');
    expect(() => readList(root)).toThrow(missing);
  });

  it('(error) 一覧の starter が無い → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'scripts', 'harness-sync', 'setting.json');
    writeJson(root, 'scripts/harness-sync/setting.json', { copy: [] });
    expect(() => readList(root)).toThrow(file);
  });

  it('(error) 一覧の copy が配列でない → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'scripts', 'harness-sync', 'setting.json');
    writeJson(root, 'scripts/harness-sync/setting.json', {
      starter: '~/x',
      copy: 'x',
    });
    expect(() => readList(root)).toThrow(file);
  });
});
