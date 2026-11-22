/**
 * `scripts/checks/` のテストが使う scopes.json の書き込み。
 *
 * - `writeScopes(root, scopes)` は `scripts/checks/scopes.json` を書く。
 */
import { join } from 'node:path';
import { writeJson } from '../../test/scripts.fixture.ts';

export function writeScopes(root: string, scopes: readonly string[]): void {
  writeJson(root, join('scripts', 'checks', 'scopes.json'), scopes);
}
