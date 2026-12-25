/**
 * 変異を加える対象。リポジトリのルートから見た glob で書く。
 *
 * 対象は配置で決めず、ソースの拡張子で広く取る。プロダクトが `src/` 以外（`app/` など）に
 * ソースを置いても、この設定を変えずに手動実行できる。外すのは、変異させても意味がないものと、
 * 移行時に加える開発基盤の範囲だけ。
 */
import { defineConfig } from '@mizchi/mutator';

// Node の ** は隠しディレクトリに入らない。対象と除外の両方に .pi を含める。
function withPi(patterns: readonly string[]): string[] {
  return patterns.flatMap((pattern) => [pattern, `.pi/${pattern}`]);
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
