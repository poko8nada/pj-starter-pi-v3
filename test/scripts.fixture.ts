/**
 * `scripts/` と `tooling/checks/` のテストが使う表示の印と旗、一時ツリーの helper。
 *
 * 何をする物か
 * - 表示行の印（`ok`、`failed`）と区画の名（`copy`、`missing`、`same`）と旗（`--run`、`--only`）を 1 か所に集める。
 * - 一時ツリーのルートと、その下への書き込み（`fakeRoot`、`writeFile`、`writeJson`）と、実ツールの `node_modules` の項目へのリンク（`linkNodeBin`、`linkNodeModule`）を 1 か所に集める。
 * - 断言はここから取り、`'root: ok'` のような行を各所に書かない。パスと名と件数はテストが渡した値から取る。
 *
 * どう使うか
 * - `statusLine(name, OK)` で `root: ok` の形、`countLine(COPY, n)` で `copy (n):` の形、`indented(rel)` で `  <rel>` の形を作る。
 * - `RUN_FLAG` と `ONLY_FLAG`（と `onlyEquals`）で引数を組み立てる。
 * - `fakeRoot()` で一時ディレクトリの実体をルートにし、`writeFile(root, rel, content)` と `writeJson(root, rel, data)` でその下に書く。
 *
 * 何をしないか
 * - 書き込む先はテストが渡されたルートの下だけ。プロセスもソケットも開かない。テストの外で読まれても、拒否の例外を投げず、待ち続けずに返る（開いたままにするリソースがないため）。`fakeRoot()` をテストの外で呼ぶと、その場で一時ディレクトリを作る。`beforeAll` のようにテストの外で呼ぶと、その一時ディレクトリは最初のテストの後に消される。後始末は `temp-dir.fixture.ts` の `afterEach` に任せるため、テストの外では `fakeRoot()` を呼ばない。
 */

import { mkdirSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { tempDir } from '../tooling/test-support/temp-dir.fixture.ts';

/** 表示の印: 成功 */
export const OK = 'ok';

/** 表示の印: 失敗 */
export const FAILED = 'failed';

/** 区画の名: 写す物 */
export const COPY = 'copy';

/** 区画の名: 見つからなかった物 */
export const MISSING = 'missing';

/** 区画の名: 自分自身 */
export const SAME = 'same';

/** 旗: 実行する */
export const RUN_FLAG = '--run';

/** 旗: 絞る */
export const ONLY_FLAG = '--only';

/** `root: ok` の形を作る */
export function statusLine(name: string, status: string): string {
  return `${name}: ${status}`;
}

/** `copy (n):` の形を作る */
export function countLine(name: string, count: number): string {
  return `${name} (${count}):`;
}

/** `  <rel>` の形を作る */
export function indented(value: string): string {
  return `  ${value}`;
}

/** `--only=<value>` の形を作る */
export function onlyEquals(value: string): string {
  return `${ONLY_FLAG}=${value}`;
}

/** `pull: <from> → <to>` の形を作る */
export function pullLine(from: string, to: string): string {
  return `pull: ${from} → ${to}`;
}

/** `push: <from> → <to>` の形を作る */
export function pushLine(from: string, to: string): string {
  return `push: ${from} → ${to}`;
}

/** `same: <target>` の形を作る */
export function sameLine(target: string): string {
  return `${SAME}: ${target}`;
}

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
