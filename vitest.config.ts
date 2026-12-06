import { configDefaults, defineConfig } from 'vitest/config';

const verbose = process.env.TEST_VERBOSE === '1';

type Reporters = ['verbose'] | [['default', { summary: boolean }]];

/** ハーネスのパッケージ。root の除外と pi project の root で使う */
const PI = '.pi';

/** ルート側のハーネステスト。root の除外と harness project の include で使う */
const HARNESS_TESTS = ['scripts/**/*.test.ts', 'issue/_scripts/**/*.test.ts'];

export default defineConfig({
  test: {
    sequence: {
      shuffle: true,
    },
    restoreMocks: true, // vi.spyOn を各テスト前に元へ戻す
    unstubGlobals: true, // vi.stubGlobal を各テスト後に戻す
    unstubEnvs: true, // vi.stubEnv を各テスト後に戻す
    // product-ready が全テストを外したとき、0 件でも失敗しない。
    passWithNoTests: true,
    reporters: (verbose ? ['verbose'] : [['default', { summary: false }]]) as Reporters,
    projects: [
      {
        extends: true,
        test: {
          name: 'root',
          exclude: [...configDefaults.exclude, `${PI}/**`, ...HARNESS_TESTS],
        },
      },
      { test: { name: 'harness', include: HARNESS_TESTS } },
      { test: { name: 'pi', root: PI } },
    ],
  },
});
