/**
 * テストが使う settings.json のファクトリ。
 *
 * 一時ディレクトリを作り、settings.json を書いて、そのディレクトリを返す。
 * thinking-scrub、context-precompact のテストが読む共有の品。
 *
 * 値と文字列を組み立て、一時ファイルを開く。
 * この fixture はテストの中だけで使う。テストの外で読むと、`temp-dir.fixture.ts` の `afterEach` が `vitest` の外では使えないため、読み込みの時点でエラーになる。hang はしない。
 */
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from './temp-dir.fixture.ts';

/** 一時ディレクトリに settings.json を書いて、そのディレクトリを返す */
export function settingsDirWith(document: unknown): string {
  const dir = tempDir();
  const body = typeof document === 'string' ? document : JSON.stringify(document);
  writeFileSync(join(dir, 'settings.json'), body);
  return dir;
}
