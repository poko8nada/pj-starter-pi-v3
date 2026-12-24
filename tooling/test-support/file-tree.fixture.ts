/**
 * 一時ツリーのルートと、その下へのファイル・JSONの書き込み、実ツールの node_modules へのリンク。
 *
 * 何をする物か
 * - `fakeRoot()` は `tempDir()` の実体パスを返す。
 * - `writeFile` と `writeJson` は渡されたルートの下にファイルを書く。
 * - `linkNodeBin` と `linkNodeModule` はルートの node_modules に、このプロジェクトの実行ファイルとパッケージへのリンクを置く。
 *
 * どう呼ぶか
 * - テストの中か `beforeEach` で `fakeRoot()` を呼び、後始末は `temp-dir.fixture.ts` の `afterEach` に任せる。
 *
 * テストの外での挙動
 * - この fixture は `temp-dir.fixture.ts` を読み込み、その `afterEach` が `vitest` の外では使えないため、テストの外で読むと読み込みの時点で拒否される。hang はしない。
 * - 書き込む先は渡されたルートの下だけ。プロセスもソケットも開かない。
 */
import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tempDir } from './temp-dir.fixture.ts';

/** 一時ツリーのルート（実体解決済み） */
export function fakeRoot(): string {
  return realpathSync(tempDir());
}

/** ルートの下にファイルを書き、絶対パスを返す */
export function writeFile(root: string, rel: string, content = 'x\n'): string {
  const file = join(root, rel);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, content);
  return file;
}

/** ルートの下に JSON を書く */
export function writeJson(root: string, rel: string, data: unknown): void {
  writeFile(root, rel, `${JSON.stringify(data, null, 2)}\n`);
}

/** ルートの node_modules の下に、指定した相対パスの項目をこのプロジェクトへのリンクとして置く */
function linkNodeEntry(root: string, rel: string): string {
  const link = join(root, 'node_modules', rel);
  mkdirSync(dirname(link), { recursive: true });
  symlinkSync(join(process.cwd(), 'node_modules', rel), link);
  return link;
}

/** ルートの node_modules/.bin に、このプロジェクトの実行ファイルへのリンクを置く */
export function linkNodeBin(root: string, tool: string): string {
  return linkNodeEntry(root, join('.bin', tool));
}

/** ルートの node_modules に、このプロジェクトのパッケージへのリンクを置く */
export function linkNodeModule(root: string, name: string): string {
  return linkNodeEntry(root, name);
}
