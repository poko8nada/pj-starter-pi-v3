/**
 * `starter/product-ready/` のテストで使う、移行前の設定のテンプレートと表示・CLI の補助である。
 *
 * 何をするか
 * - `VITEST_CONFIG_TEXT` と `MUTATOR_CONFIG_TEXT` は初期提供時の設定全文を返す。
 * - 表示と CLI の補助は文字列を作るだけで、ファイルもディレクトリも作らない。
 *
 * 何をしないか
 * - ファイルもディレクトリも作らない。テストの外から読まれても拒否せず返る。
 */
import { join } from 'node:path';

/** 実行するフラグ */
export const RUN_FLAG = '--run';

/** 初期化対象を絞るフラグ */
export const ONLY_FLAG = '--only';

/** `--only=<value>` の形を作る */
export function onlyEquals(value: string): string {
  return `${ONLY_FLAG}=${value}`;
}

/** 記録の場所の相対パスを作る */
export function issueAt(name: string): string {
  return join('issue', 'records', name);
}

/** `<name> (<count>):` の形を作る */
export function countLine(name: string, count: number): string {
  return `${name} (${count}):`;
}

/** `  <value>` の形を作る */
export function indented(value: string): string {
  return `  ${value}`;
}

/** 初期提供時の Vitest 設定の全文 */
export const VITEST_CONFIG_TEXT = `import { configDefaults, defineConfig } from 'vitest/config';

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
/** 開発基盤のテスト。\`.pi\` は独立した pi project が走らせる */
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
`;

/** 初期提供時の Mutator 設定の全文 */
export const MUTATOR_CONFIG_TEXT = `/**
 * 変異を加える対象。リポジトリのルートから見た glob で書く。
 *
 * 対象は配置で決めず、ソースの拡張子で広く取る。プロダクトが \`src/\` 以外（\`app/\` など）に
 * ソースを置いても、この設定を変えずに手動実行できる。外すのは、変異させても意味がないものと、
 * 移行時に加える開発基盤の範囲だけ。
 */
import { defineConfig } from '@mizchi/mutator';

// Node の ** は隠しディレクトリに入らない。対象と除外の両方に .pi を含める。
function withPi(patterns: readonly string[]): string[] {
  return patterns.flatMap((pattern) => [pattern, \`.pi/\${pattern}\`]);
}

/** 検査範囲から外す領域の glob。開発基盤の除外は product-ready が移行時に挿入する。 */
export const EXCLUDED_AREAS: readonly string[] = [
  ...withPi(['**/node_modules/**', '**/dist/**']),
  // product-ready: 開発基盤の除外
];

/** 変異だけを外す glob。テスト・Fixture は再評価専用として別に扱う。 */
const MUTATION_EXCLUDES = withPi([
  '**/*.d.ts',
  '**/*.{test,spec}.*',
  '**/__tests__/**',
  '**/*.fixture.*',
  'test/**',
  '**/*.config.*',
]);

export default defineConfig({
  include: withPi(['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}']),
  exclude: [...EXCLUDED_AREAS, ...MUTATION_EXCLUDES],
});
`;
