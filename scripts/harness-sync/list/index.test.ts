/**
 * `scripts/harness-sync/list/index.mjs` の一覧の読み取りを fake root で試す。
 *
 * `readList` は `setting.json` を読み、欠けた項目を空にし、壊れた形はパス入りの 1 行のエラーで投げる。
 */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeJson } from '../../../test/scripts.fixture.ts';
import { readList } from './index.mjs';

/** 投げたエラーの文を返す（投げなければ空） */
function errorMessage(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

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
    const message = errorMessage(() => readList(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(error) 一覧の copy が配列でない → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'scripts', 'harness-sync', 'setting.json');
    writeJson(root, 'scripts/harness-sync/setting.json', {
      starter: '~/x',
      copy: 'x',
    });
    const message = errorMessage(() => readList(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });
});
