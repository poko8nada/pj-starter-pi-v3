import { configDefaults, defineConfig } from 'vitest/config';
import config from './harness.config.ts';

const verbose = process.env.TEST_VERBOSE === '1';

/** ハーネスの範囲。root の除外と harness project の include で使う */
const HARNESS = config.harness;
/** ハーネスのテスト。`.pi` は独立した pi project が走らせる */
const HARNESS_TESTS = [
  ...HARNESS.dirs.filter((dir) => dir !== '.pi').map((dir) => `${dir}/**/*.test.ts`),
  ...HARNESS.files.filter((file) => file.includes('.test.')),
];
/** root から外すハーネスの範囲。`.pi` を含む */
const HARNESS_EXCLUDES = [...HARNESS.dirs.map((dir) => `${dir}/**`), ...HARNESS.files];

export default defineConfig({
  test: {
    sequence: {
      shuffle: true,
    },
    restoreMocks: true, // vi.spyOn を各テスト前に元へ戻す
    unstubGlobals: true, // vi.stubGlobal を各テスト後に戻す
    unstubEnvs: true, // vi.stubEnv を各テスト後に戻す
    // product でプロダクト側のテストが 0 件でも失敗しない。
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
      ...(config.mode === 'starter'
        ? [
            { test: { name: 'harness', include: HARNESS_TESTS } },
            { test: { name: 'pi', root: '.pi' } },
          ]
        : []),
    ],
  },
});
