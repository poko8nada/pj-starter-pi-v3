/**
 * `scripts/harness-sync/` のテストが使う表示の行。
 *
 * - `installLine` は `install: .pi — ...` の形を作る。
 *
 * 何をしないか
 * - ファイルもディレクトリも作らない。プロセスもソケットも開かない。
 * - テストの外から呼ばれても、拒否せず、待ち続けずに返る。
 */

import { writeFile } from '../../test/scripts.fixture.ts';

/** 4つの拡張設定の相対パス */
export const EXTENSION_CONFIG_FILES = [
  '.pi/config/assistant.json',
  '.pi/config/context-precompact.json',
  '.pi/config/preset.json',
  '.pi/config/thinking-scrub.json',
] as const;

/** `install: <target> — run ...` の形を作る */
export function installLine(target: string): string {
  return `install: ${target} — run \`pnpm install\` at the root after copying.`;
}

/** 4つの拡張設定を side の内容で書く */
export function writeExtensionConfigs(root: string, side: 'starter' | 'product'): void {
  for (const rel of EXTENSION_CONFIG_FILES) {
    writeFile(root, rel, `${side} ${rel}\n`);
  }
}
