import { describe, expect, it } from 'vitest';
import { isChecked } from './harness.config.ts';

/** ハーネスに属する実装・結合テスト・補助ファイルと共通設定のテスト */
const HARNESS_FILES = [
  '.pi/config/assistant.json',
  '.pi/config/context-precompact.json',
  '.pi/config/preset.json',
  '.pi/config/thinking-scrub.json',
  '.pi/extensions/assistant/child-process.fixture.ts',
  '.pi/extensions/preset/index.ts',
  '.pi/test-support/discovery.integration.test.ts',
  '.pi/test-support/settings.fixture.ts',
  '.pi/extensions/preset/index.test.ts',
  'issue/management/index.ts',
  'issue/management/index.test.ts',
  'issue/mutation-check/index.ts',
  'issue/mutation-check/index.test.ts',
  'tooling/checks/checks.integration.test.ts',
  'tooling/checks/code-targets/index.ts',
  'tooling/checks/format/index.ts',
  'tooling/checks/git-check/index.ts',
  'tooling/checks/ja-check/index.ts',
  'tooling/checks/lint/index.ts',
  'tooling/checks/suppression-check/index.ts',
  'tooling/checks/typecheck/index.ts',
  'tooling/config/ja-check.json',
  'tooling/config/suppression-check.json',
  'scripts/product-ready/index.mjs',
  'scripts/product-ready/index.test.ts',
  'starter/sync/index.ts',
  'starter/sync/index.test.ts',
  'starter/sync/collect/index.ts',
  'tooling/git/index.ts',
  'tooling/git/index.test.ts',
  'tooling/git/exec/index.ts',
  'tooling/git/exec/index.test.ts',
  'tooling/git/repo/index.ts',
  'tooling/git/worktrees/index.ts',
  'tooling/mutator/index.integration.test.ts',
  'tooling/mutator/index.test.ts',
  'tooling/mutator/index.ts',
  'tooling/mutator/sandbox.ts',
  'tooling/checks/test-support/checks.fixture.ts',
  'tooling/checks/test-support/tsc.fixture.ts',
  'tooling/test-support/file-tree.fixture.ts',
  'tooling/test-support/file-tree.integration.test.ts',
  'tooling/test-support/git-repo.fixture.ts',
  'tooling/test-support/harness-config.fixture.ts',
  'tooling/test-support/temp-dir.fixture.ts',
  'tooling/test-support/temp-dir.integration.test.ts',
  'tooling/vitest/index.integration.test.ts',
  'tooling/vitest/index.ts',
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
  it('(happy) starter に検査実装・設定とプロダクトが共存する → 両方が検査対象になる', () => {
    for (const file of [...PRODUCT_FILES, ...HARNESS_FILES]) {
      expect(isChecked(file)).toBe(true);
    }
  });

  it('(boundary) product に検査実装・設定とプロダクトが共存する → プロダクトの対象だけが残る', () => {
    for (const file of HARNESS_FILES) {
      expect(isChecked(file, 'product')).toBe(false);
    }
    for (const file of PRODUCT_FILES) {
      expect(isChecked(file, 'product')).toBe(true);
    }
  });
});
