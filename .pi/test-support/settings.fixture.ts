/**
 * テストが使う設定ファイルのファクトリ。
 *
 * 一時ディレクトリを作り、指定した名前の設定ファイルを書いて、そのディレクトリを返す。
 * thinking-scrub、context-precompact のテストが読む共有の品。
 *
 * 値と文字列を組み立て、一時ファイルを開く。
 * この fixture はテストの中だけで使う。テストの外で読むと、`temp-dir.fixture.ts` の `afterEach` が `vitest` の外では使えないため、読み込みの時点でエラーになる。hang はしない。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from '../../tooling/test-support/temp-dir.fixture.ts';

/** 一時ディレクトリに指定した名前の設定ファイルを書いて、そのディレクトリを返す */
export function settingsDirWith(document: unknown, fileName: string): string {
  const dir = tempDir();
  const body = typeof document === 'string' ? document : JSON.stringify(document);
  writeFileSync(join(dir, fileName), body);
  return dir;
}
