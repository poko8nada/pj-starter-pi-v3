/**
 * `scripts/product-ready/` のテストが使う記録の場所、表示とCLI旗の形。
 *
 * - `issueAt` はプロジェクトのルートからの記録の相対パスを作る。
 * - `configLine` は `config: <path>` の形を作る。
 * - 表示と旗は移行のテストだけで使い、ファイルもディレクトリも作らない。
 *
 * 何をしないか
 * - ファイルもディレクトリも作らない。プロセスもソケットも開かず、テストの外から呼ばれても拒否せず返る。
 */
import { join } from 'node:path';

/** 旗: 実行する */
export const RUN_FLAG = '--run';

/** 旗: 絞る */
export const ONLY_FLAG = '--only';

/** `<name> (n):` の形を作る */
export function countLine(name: string, count: number): string {
  return `${name} (${count}):`;
}

/** `  <value>` の形を作る */
export function indented(value: string): string {
  return `  ${value}`;
}

/** `--only=<value>` の形を作る */
export function onlyEquals(value: string): string {
  return `${ONLY_FLAG}=${value}`;
}

export function issueAt(name: string): string {
  return join('issue', 'records', name);
}

/** `config: <path>` の形を作る */
export function configLine(path: string): string {
  return `config: ${path}`;
}
