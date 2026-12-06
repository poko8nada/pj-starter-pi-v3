/**
 * `scripts/harness-sync/` のテストが使う表示の行。
 *
 * - `installLine` は `install: .pi — ...` の形を作る。
 *
 * 何をしないか
 * - ファイルもディレクトリも作らない。プロセスもソケットも開かない。
 * - テストの外から呼ばれても、拒否せず、待ち続けずに返る。
 */

/** `install: <target> — run ...` の形を作る */
export function installLine(target: string): string {
  return `install: ${target} — run \`pnpm install\` at the root after copying.`;
}
