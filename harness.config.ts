/**
 * ルートの共通設定。
 * モードとハーネスの範囲を Vitest・mutator・Issue 用変異検査で共有し、
 * スターターとの同期設定を harness-sync が読む。
 */
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';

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
      'tooling',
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
      'tooling/git',
      'tooling/test-support/git-repo.fixture.ts',
      '.github/workflows',
      'test/temp-dir.fixture.ts',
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
      'tooling/git',
      'tooling/test-support/git-repo.fixture.ts',
      'scripts/checks',
      'scripts/harness-sync/*.mjs',
      'scripts/harness-sync/*.test.ts',
      'scripts/harness-sync/*/*.mjs',
      'scripts/harness-sync/*/*.test.ts',
      'test/temp-dir.fixture.ts',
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

/** ルート直下の共通設定ファイルの相対名 */
export const HARNESS_CONFIG_FILE = 'harness.config.ts';

/** ルートの共通設定ファイルのパス */
export function configPath(root: string): string {
  return path.join(root, HARNESS_CONFIG_FILE);
}

/** 同期で上書きしない共通設定の相対パスか */
export function isConfigFile(rel: string): boolean {
  return rel === HARNESS_CONFIG_FILE;
}

/** モード切替の準備結果 */
export interface ModeSwitch {
  readonly file: string;
  readonly from: Mode;
  readonly text: string;
}

/**
 * 共通設定のモードを starter から product に切り替えた本文を返す（副作用なし）。
 * 切り替えられなければ投げる。
 */
export function prepareModeSwitch(root: string): ModeSwitch {
  const file = configPath(root);
  const text = fs.readFileSync(file, 'utf8');
  const found = /^(\s*mode:\s*)(['"])([a-z]+)\2/m.exec(text);
  if (found === null) {
    throw new Error(`cannot switch the mode: ${file}`);
  }
  const matched = found[0];
  const head = found[1];
  const value = found[3];
  if (matched === undefined || head === undefined || value !== 'starter') {
    throw new Error(`cannot switch the mode: ${file}`);
  }
  return { file, from: 'starter', text: text.replace(matched, `${head}'product'`) };
}

/** モード切替の結果を書き込む */
export function writeModeSwitch(change: ModeSwitch): void {
  fs.writeFileSync(change.file, change.text);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function stringsOf(value: unknown, file: string): readonly string[] {
  if (value === undefined) {
    return [];
  }
  if (!Array.isArray(value) || !value.every((item): item is string => typeof item === 'string')) {
    throw new Error(`the sync configuration is invalid: ${file}`);
  }
  return value;
}

/**
 * ルートの共通設定の `sync` を読む。無い / 読めない / 形式が不正 → パスを入れた 1 つのエラーで投げる。
 */
export function readSync(root: string): Sync {
  const file = configPath(root);
  if (!fs.existsSync(file)) {
    throw new Error(`no such file: ${file}`);
  }
  let data: unknown;
  try {
    const require = createRequire(import.meta.url);
    const loaded: unknown = require(file);
    data = isRecord(loaded) && isRecord(loaded.default) ? loaded.default.sync : undefined;
  } catch (error) {
    throw new Error(`the sync configuration cannot be read: ${file}`, { cause: error });
  }
  if (!isRecord(data)) {
    throw new Error(`the sync configuration is invalid: ${file}`);
  }
  const starter = data.starter;
  if (typeof starter !== 'string' || starter === '') {
    throw new Error(`the sync configuration is invalid: ${file}`);
  }
  return { starter, copy: stringsOf(data.copy, file), push: stringsOf(data.push, file) };
}
