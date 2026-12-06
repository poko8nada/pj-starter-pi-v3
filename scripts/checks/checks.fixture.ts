/**
 * `scripts/checks/` のテストと `scripts/checks.integration.test.ts` が使う scopes.json の書き込み。
 *
 * - `writeScopes(root, scopes)` は `scripts/checks/scopes.json` を書く。
 *
 * 何をしないか
 * - 書き込むのは、与えられた root の下だけ。プロセスもソケットも開かない。
 * - テストの外から呼ばれても、拒否せず、待ち続けずに返る。
 */
import { join } from 'node:path';
import { writeJson } from '../../test/scripts.fixture.ts';

export function writeScopes(root: string, scopes: readonly string[]): void {
  writeJson(root, join('scripts', 'checks', 'scopes.json'), scopes);
}
