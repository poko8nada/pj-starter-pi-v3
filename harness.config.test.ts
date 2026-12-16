import { describe, expect, it } from 'vitest';
import config, { configPath, isChecked, readSync } from './harness.config.ts';
import { fakeRoot } from './test/scripts.fixture.ts';
import { writeHarnessConfig, writeSyncConfig } from './test/harness-config.fixture.ts';

/** ハーネスに属する実装・結合テスト・補助ファイルと共通設定のテスト */
const HARNESS_FILES = [
  '.pi/extensions/preset/index.ts',
  '.pi/extensions/preset/index.test.ts',
  'issue/_scripts/mutation-check/index.ts',
  'issue/_scripts/mutation-check/index.test.ts',
  'scripts/checks/checks.integration.test.ts',
  'scripts/checks/git-check/index.mjs',
  'scripts/product-ready/index.mjs',
  'scripts/product-ready/index.test.ts',
  'scripts/harness-sync/list/index.test.ts',
  'lib/git-env.mjs',
  'lib/git-env.test.ts',
  'lib/git-env.integration.test.ts',
  'lib/test-launch.mjs',
  'lib/test-launch.integration.test.ts',
  'lib/mutator-sandbox.mjs',
  'lib/mutator-sandbox.integration.test.ts',
  'harness.config.ts',
  'harness.config.test.ts',
];

/** プロダクト独自のファイル。scripts と lib にあってもハーネスにしない */
const PRODUCT_FILES = [
  'src/app.ts',
  'src/app.test.ts',
  'scripts/deploy/index.mjs',
  'scripts/deploy/index.test.ts',
  'lib/product.mjs',
  'lib/product.test.ts',
  'scripts/checks-extra/index.mjs',
];

describe('isChecked', () => {
  it('(happy) starter でプロダクトとハーネスの実装とテストが共存する → どちらも検査対象になる', () => {
    expect(config.mode).toBe('starter');
    for (const file of [...PRODUCT_FILES, ...HARNESS_FILES]) {
      expect(isChecked(file)).toBe(true);
    }
  });

  it('(boundary) product で scripts と lib にハーネスとプロダクトのファイルが混在する → ハーネスを除きプロダクト独自の対象を残す', () => {
    for (const file of HARNESS_FILES) {
      expect(isChecked(file, 'product')).toBe(false);
    }
    for (const file of PRODUCT_FILES) {
      expect(isChecked(file, 'product')).toBe(true);
    }
  });
});

/** 投げたエラーの文を返す（投げなければ空） */
function errorMessage(run: () => unknown): string {
  try {
    run();
  } catch (error) {
    return error instanceof Error ? error.message : String(error);
  }
  return '';
}

describe('readSync', () => {
  it('(empty) copy と push を書かない → 空として返す', () => {
    const starter = '~/Desktop/main/_pj-starter-pi-v3';
    const root = fakeRoot();
    writeSyncConfig(root, { starter });
    expect(readSync(root)).toEqual({ starter, copy: [], push: [] });
  });

  it('(error) 共通設定のファイルが無い → パスを入れた誤りで投げる', () => {
    const root = fakeRoot();
    expect(() => readSync(root)).toThrow(configPath(root));
  });

  it('(error) 同期元の starter が無い → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = configPath(root);
    writeSyncConfig(root, { copy: [] });
    const message = errorMessage(() => readSync(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(error) 同期設定の copy が配列でない → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = configPath(root);
    writeSyncConfig(root, { starter: '~/x', copy: 'x' });
    const message = errorMessage(() => readSync(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(error) 共通設定を読み取れない → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = configPath(root);
    writeHarnessConfig(root, 'export default {');
    const message = errorMessage(() => readSync(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(error) 共通設定に sync が無い → ファイルパス入りの1行エラーで投げる', () => {
    const root = fakeRoot();
    const file = configPath(root);
    writeHarnessConfig(root, 'export default {};\n');
    const message = errorMessage(() => readSync(root));
    expect(message).toContain(file);
    expect(message.trim().split('\n')).toHaveLength(1);
  });
});
