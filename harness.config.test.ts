import { describe, expect, it } from 'vitest';
import config, { isChecked } from './harness.config.ts';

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
