/**
 * ルートの共通設定。
 * モードとハーネスの範囲を Vitest・mutator・Issue 用変異検査で共有し、
 * スターターとの同期設定を harness-sync が読む。
 */

/** 検査のモード。starter はプロダクトとハーネスの両方を検査し、product はハーネスを外す */
export type Mode = 'starter' | 'product';

/** ハーネスの範囲。ディレクトリ配下と個別のファイル */
export interface HarnessRange {
  readonly dirs: readonly string[];
  readonly files: readonly string[];
}

/** スターターとの同期設定 */
export interface Sync {
  readonly starter: string;
  readonly copy: readonly string[];
  readonly push: readonly string[];
}

/** ルートの共通設定 */
export interface HarnessConfig {
  readonly mode: Mode;
  readonly harness: HarnessRange;
  readonly sync: Sync;
}

const config: HarnessConfig = {
  mode: 'starter',
  harness: {
    dirs: [
      '.pi',
      'issue/_scripts',
      'scripts/checks',
      'scripts/product-ready',
      'scripts/harness-sync',
    ],
    files: [
      'lib/git-env.mjs',
      'lib/git-env.test.ts',
      'lib/git-env.integration.test.ts',
      'lib/test-launch.mjs',
      'lib/test-launch.integration.test.ts',
      'lib/mutator-sandbox.mjs',
      'lib/mutator-sandbox.integration.test.ts',
      'harness.config.ts',
      'harness.config.test.ts',
    ],
  },
  sync: {
    starter: '~/Desktop/main/_pj-starter-pi-v3',
    copy: [
      '.pi',
      'rules',
      'lib',
      'issue/_scripts',
      '.github/workflows',
      'test/temp-dir.ts',
      'test/settings.fixture.ts',
      'test/scripts.fixture.ts',
      'test/fake-git.fixture.ts',
      'test/child-process.fixture.ts',
      'test/tsc.fixture.ts',
      'test/checks.fixture.ts',
      'AGENTS.md',
      'lefthook.yaml',
      'tsconfig.json',
      '.oxlintrc.json',
      '.oxfmtrc.json',
      'scripts/checks',
      'scripts/product-ready',
      'scripts/harness-sync/*.mjs',
      'scripts/harness-sync/*.test.ts',
      'scripts/harness-sync/*/*.mjs',
      'scripts/harness-sync/*/*.test.ts',
    ],
    push: [
      'lib',
      'issue/_scripts',
      'scripts/checks',
      'scripts/harness-sync/*.mjs',
      'scripts/harness-sync/*.test.ts',
      'scripts/harness-sync/*/*.mjs',
      'scripts/harness-sync/*/*.test.ts',
      'test/temp-dir.ts',
      'test/settings.fixture.ts',
      'test/scripts.fixture.ts',
      'test/fake-git.fixture.ts',
      'test/child-process.fixture.ts',
      'test/tsc.fixture.ts',
      'test/checks.fixture.ts',
    ],
  },
};

export default config;

/** ハーネスの範囲に属するパスか */
function isHarness(file: string): boolean {
  return (
    config.harness.dirs.some((dir) => file === dir || file.startsWith(`${dir}/`)) ||
    config.harness.files.includes(file)
  );
}

/** テストと変異の検査対象か。product ではハーネスを外す */
export function isChecked(file: string, mode: Mode = config.mode): boolean {
  return mode === 'starter' || !isHarness(file);
}
