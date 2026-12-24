/**
 * ルートの共通設定。
 * モードとハーネスの範囲を Vitest・mutator・Issue 用変異検査で共有する。
 */
import * as fs from 'node:fs';
import * as path from 'node:path';

/** 検査のモード。starter はプロダクトとハーネスの両方を検査し、product はハーネスを外す */
export type Mode = 'starter' | 'product';

/** ハーネスの範囲。ディレクトリ配下と個別のファイル */
export interface HarnessRange {
  readonly dirs: readonly string[];
  readonly files: readonly string[];
}

/** ルートの共通設定 */
export interface HarnessConfig {
  readonly mode: Mode;
  readonly harness: HarnessRange;
}

const config: HarnessConfig = {
  mode: 'starter',
  harness: {
    dirs: [
      '.pi',
      'issue/management',
      'issue/mutation-check',
      'scripts/product-ready',
      'starter/sync',
      'tooling',
    ],
    files: ['harness.config.ts', 'harness.config.test.ts'],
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
