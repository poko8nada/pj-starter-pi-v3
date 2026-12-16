/**
 * `scripts/harness-sync/list/index.mjs` の一覧の読み取りを fake root で試す。
 *
 * `readList` は `harness.config.ts` の `sync` を読み、欠けた項目を空にし、壊れた形はパス入りの 1 行のエラーで投げる。
 */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../test/scripts.fixture.ts';
import { readList } from './index.mjs';

/** `harness.config.ts` に sync を書く */
function writeSync(root: string, sync: unknown): void {
  writeFile(
    root,
    'harness.config.ts',
    [
      'export default {',
      "  mode: 'starter',",
      '  harness: { dirs: [], files: [] },',
      `  sync: ${JSON.stringify(sync, null, 2)},`,
      '};',
      '',
    ].join('\n'),
  );
}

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
    writeSync(root, { starter });
    expect(readList(root)).toEqual({ starter, copy: [], push: [] });
  });

  it('(error) 共通設定のファイルが無い → パスを入れた誤りで投げる', () => {
    const root = fakeRoot();
    const missing = join(root, 'harness.config.ts');
    expect(() => readList(root)).toThrow(missing);
  });

  it('(error) 同期元の starter が無い → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'harness.config.ts');
    writeSync(root, { copy: [] });
    const message = errorMessage(() => readList(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(error) 同期設定の copy が配列でない → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'harness.config.ts');
    writeSync(root, { starter: '~/x', copy: 'x' });
    const message = errorMessage(() => readList(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(error) 共通設定を読み取れない → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'harness.config.ts');
    writeFile(root, 'harness.config.ts', 'export default {');
    const message = errorMessage(() => readList(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(error) 共通設定に sync が無い → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = join(root, 'harness.config.ts');
    writeFile(root, 'harness.config.ts', 'export default {};\n');
    const message = errorMessage(() => readList(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });
});
