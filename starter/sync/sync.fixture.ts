/**
 * `starter/sync/` のテストが使う同期設定の書き込みと表示の補助。
 *
 * 何をするか
 * - `writeSyncConfig` は渡されたルートの `starter/config/sync.json` に設定を書く。
 * - 表示の印と区画名、CLI旗、行の形は同期のテストだけで使う。
 * - `writeExtensionConfigs` は4つの拡張設定を偽ルートの `.pi/config/` に書く。
 *
 * 何をしないか
 * - 表示の補助はファイルもディレクトリも作らない。プロセスもソケットも開かない。
 * - `writeSyncConfig` と `writeExtensionConfigs` は渡されたルートの下に書くだけ。
 * - `file-tree.fixture.ts` を読み込み、その先の `temp-dir.fixture.ts` が `vitest` の
 *   `afterEach` を使うため、テストの外で読むと読み込みの時点で拒否される。hang はしない。
 */

import { writeFile, writeJson } from '../../tooling/test-support/file-tree.fixture.ts';

/** 区画の名: 写す物 */
export const COPY = 'copy';

/** 区画の名: 見つからなかった物 */
export const MISSING = 'missing';

/** 区画の名: 完了した物 */
export const COPIED = 'copied';

/** 旗: 実行する */
export const RUN_FLAG = '--run';

/** `copy (n):` の形を作る */
export function countLine(name: string, count: number): string {
  return `${name} (${count}):`;
}

/** `  <rel>` の形を作る */
export function indented(value: string): string {
  return `  ${value}`;
}

/** `pull: <from> → <to>` の形を作る */
export function pullLine(from: string, to: string): string {
  return `pull: ${from} → ${to}`;
}

/** `push: <from> → <to>` の形を作る */
export function pushLine(from: string, to: string): string {
  return `push: ${from} → ${to}`;
}

/** `same: <target>` の形を作る */
export function sameLine(target: string): string {
  return `same: ${target}`;
}

/** `install: <target> — run ...` の形を作る */
export function installLine(target: string, at: string): string {
  return `install: ${target} — run \`pnpm install\` at ${at} after copying.`;
}

/** 4つの拡張設定の相対パス */
export const EXTENSION_CONFIG_FILES = [
  '.pi/config/assistant.json',
  '.pi/config/context-precompact.json',
  '.pi/config/preset.json',
  '.pi/config/thinking-scrub.json',
] as const;

/** 同期設定を `starter/config/sync.json` に書く */
export function writeSyncConfig(root: string, config: unknown): void {
  writeJson(root, 'starter/config/sync.json', config);
}

/** 4つの拡張設定を side の内容で書く */
export function writeExtensionConfigs(root: string, side: 'starter' | 'product'): void {
  for (const rel of EXTENSION_CONFIG_FILES) {
    writeFile(root, rel, `${side} ${rel}\n`);
  }
}
