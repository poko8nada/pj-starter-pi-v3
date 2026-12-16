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

/** mutator の既定の除外。バージョンに依存せず同じ方針を保つため、ここにも書く */
const EXCLUDES = [
  '**/node_modules/**',
  '**/*.d.ts',
  '**/*.{test,spec}.*',
  '**/__tests__/**',
  // ソースでないもの、またはテストされないのが仕様のもの。
  '**/*.fixture.*',
  'test/**',
  '**/*.config.*',
  '**/dist/**',
];

/** product ではハーネスの範囲を変異対象から外す */
const HARNESS_EXCLUDES = [
  ...config.harness.dirs.map((dir) => `${dir}/**`),
  ...config.harness.files,
];

export default defineConfig({
  include: withPi(['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}']),
  exclude: [...withPi(EXCLUDES), ...(config.mode === 'product' ? HARNESS_EXCLUDES : [])],
});
