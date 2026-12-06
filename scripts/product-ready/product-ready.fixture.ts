/**
 * `scripts/product-ready/` のテストが使う issue のディレクトリ名。
 *
 * - `makeIssueDirs` は issue の下に置くディレクトリ名を返す。
 * - `issueAt` はルートからの相対パスを作る。
 * - `configLine` は `config: <path>` の形を作る。
 *
 * 何をしないか
 * - ファイルもディレクトリも作らない。プロセスもソケットも開かない。
 * - テストの外から呼ばれても、拒否せず、待ち続けずに返る。
 */
import { join } from 'node:path';

export function makeIssueDirs(): readonly string[] {
  return ['01not_yet', '10wip'];
}

export function issueAt(name: string): string {
  return join('issue', name);
}

/** `config: <path>` の形を作る */
export function configLine(path: string): string {
  return `config: ${path}`;
}
