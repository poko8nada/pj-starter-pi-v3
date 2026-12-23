/**
 * 変異を加える対象。リポジトリのルートから見た glob で書く。
 *
 * 対象は配置で決めず、ソースの拡張子で広く取る。プロダクトが `src/` 以外（`app/` など）に
 * ソースを置いても、この設定を変えずに手動実行できる。外すのは、変異させても意味がないものと、product でハーネスの範囲を外すものだけ。
 */
import { defineConfig } from '@mizchi/mutator';
import config from './harness.config.ts';

// Node の ** は隠しディレクトリに入らない。対象と除外の両方に .pi を含める。
function withPi(patterns: readonly string[]): string[] {
  return patterns.flatMap((pattern) => [pattern, `.pi/${pattern}`]);
}

/** 現行の mode に応じた開発基盤の除外である。 */
const HARNESS_EXCLUDES = [
  ...config.harness.dirs.map((dir) => `${dir}/**`),
  ...config.harness.files,
];

/**
 * 依存先・生成物と、現行の mode に応じた開発基盤の除外を返す。
 * @param mode 検査のモード
 * @returns 検査範囲から外す領域の glob
 */
export function excludedAreas(mode: 'starter' | 'product'): readonly string[] {
  return [
    ...withPi(['**/node_modules/**', '**/dist/**']),
    ...(mode === 'product' ? HARNESS_EXCLUDES : []),
  ];
}

/** 依存先・生成物と、現行の mode に応じた開発基盤の除外である。 */
export const EXCLUDED_AREAS = excludedAreas(config.mode);

/** 変異だけを外す glob。テスト・Fixture は再評価専用として別に扱う。 */
export const MUTATION_EXCLUDES = withPi([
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
