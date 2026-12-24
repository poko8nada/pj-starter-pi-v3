/**
 * `scripts/product-ready/` のテストが使う記録の場所と表示の形。
 *
 * - `issueAt` はプロジェクトのルートからの記録の相対パスを作る。
 * - `configLine` は `config: <path>` の形を作る。
 *
 * 何をしないか
 * - ファイルもディレクトリも作らない。プロセスもソケットも開かない。
 * - テストの外から呼ばれても、拒否せず、待ち続けずに返る。
 */
import { join } from 'node:path';

export function issueAt(name: string): string {
  return join('issue', 'records', name);
}

/** `config: <path>` の形を作る */
export function configLine(path: string): string {
  return `config: ${path}`;
}
