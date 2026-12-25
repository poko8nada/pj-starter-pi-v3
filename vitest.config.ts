import { configDefaults, defineConfig } from 'vitest/config';

const verbose = process.env.TEST_VERBOSE === '1';

/** root の実行から除く開発基盤の範囲 */
const HARNESS_EXCLUDES = [
  '.pi/**',
  'tooling/**',
  'starter/**',
  'issue/management/**',
  'issue/mutation-check/**',
];

// product-ready: 開発基盤テスト 開始
/** 開発基盤のテスト。`.pi` は独立した pi project が走らせる */
const HARNESS_TESTS = [
  'tooling/**/*.test.ts',
  'starter/**/*.test.ts',
  'issue/management/**/*.test.ts',
  'issue/mutation-check/**/*.test.ts',
];
// product-ready: 開発基盤テスト 終了

export default defineConfig({
  test: {
    sequence: {
      shuffle: true,
    },
    restoreMocks: true, // vi.spyOn を各テスト前に元へ戻す
    unstubGlobals: true, // vi.stubGlobal を各テスト後に戻す
    unstubEnvs: true, // vi.stubEnv を各テスト後に戻す
    // テストが 0 件であることだけでは失敗しない。
    passWithNoTests: true,
    reporters: verbose ? ['verbose'] : [['default', { summary: false }]],
    projects: [
      {
        extends: true,
        test: {
          name: 'root',
          exclude: [...configDefaults.exclude, ...HARNESS_EXCLUDES],
        },
      },
      // product-ready: 開発基盤プロジェクト 開始
      { test: { name: 'harness', include: HARNESS_TESTS } },
      { test: { name: 'pi', root: '.pi' } },
      // product-ready: 開発基盤プロジェクト 終了
    ],
  },
});
