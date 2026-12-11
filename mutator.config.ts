/**
 * 変異を加える対象。リポジトリのルートから見た glob で書く。
 *
 * 対象は配置で決めず、ソースの拡張子で広く取る。プロダクトが `src/` 以外（`app/` など）に
 * ソースを置いても、この設定を変えずに手動実行できる。外すのは、変異させても意味がないものだけ。
 */
import { defineConfig } from '@mizchi/mutator';

export default defineConfig({
  include: ['**/*.{ts,tsx,mts,cts,js,jsx,mjs,cjs}'],
  exclude: [
    // mutator の既定の除外。バージョンに依存せず同じ方針を保つため、ここにも書く。
    '**/node_modules/**',
    '**/*.d.ts',
    '**/*.{test,spec}.*',
    '**/__tests__/**',
    // ソースでないもの、またはテストされないのが仕様のもの。
    '**/*.fixture.*',
    'test/**',
    '**/*.config.*',
    '**/dist/**',
  ],
  // 変異の型チェックは、`.pi` も含めた 1 つの Program で行う（ルートの tsconfig は `.pi` を除外している）。
  typecheckTsconfig: 'tsconfig.mutator.json',
});
