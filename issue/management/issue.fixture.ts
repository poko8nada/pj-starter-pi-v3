/**
 * issue の保存場所を 1 つ作る。
 *
 * 何をする物か
 * - OS の一時領域にプロジェクトのルートを作り、その下の `issue/records/` に置きたい issue を `<状態のフォルダ>/<名>.md` に書く。
 * - 保存場所だけを見るテストと、本文を指定して記録を置くテストが使う。
 *
 * どう呼ぶか
 * - `const root = issueRoot([['wip', '261130_CIM_01']]);`
 * - 呼んだ側は消さない。`tempDir` が、読まれたテストファイルの `afterEach` でまとめて消す。
 *
 * テストの外で読むと
 * - `tempDir` の `afterEach` が `vitest` の外では使えないため、読み込みの時点でエラーになる。hang はしない。
 */

import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tempDir } from '../../tooling/test-support/temp-dir.fixture.ts';
import { getIssue, saveIssue } from './index.ts';
import { fileName, type IssueName } from './name/index.ts';
import { directoryOf, type State } from './store/index.ts';

/** 置きたい issue の 1 件 */
export type Placed = readonly [State, IssueName, string?];

/**
 * ルートの下の記録領域に 1 件の記録を置く。
 * @param root プロジェクトのルート
 * @param state 状態
 * @param name issue の名
 * @param body 中身
 * @returns 作ったファイルのパス
 */
export function placeRecord(root: string, state: State, name: IssueName, body = ''): string {
  const directory = join(root, 'issue', 'records', directoryOf(state));
  mkdirSync(directory, { recursive: true });
  const path = join(directory, fileName(name));
  writeFileSync(path, body);
  return path;
}

/**
 * 一時の issue の保存場所を作る。
 * @param placed 置きたい issue
 * @returns プロジェクトのルートの絶対パス
 */
export function issueRoot(placed: readonly Placed[] = []): string {
  const root = tempDir('issue-');
  for (const [state, name, body] of placed) {
    placeRecord(root, state, name, body ?? '');
  }
  return root;
}

/** ID から取得した記録を返す。見つからなければ投げる */
export function foundIssue(
  root: string,
  name: IssueName,
): { readonly state: State; readonly body: string } {
  const found = getIssue(root, name);
  if (found.kind !== 'found') {
    throw new Error(`the issue must be found: ${name}`);
  }
  return { state: found.state, body: found.body };
}

/** 取得と更新のケースで使う wip の記録を 1 件置いたルートを作る */
export function wipRoot(name: IssueName, body: string): string {
  return issueRoot([['wip', name, body]]);
}

/**
 * 取得した記録を保存し直して本文を書き換える。見つからない・保存できないときは拒否する。
 * @param root プロジェクトのルート
 * @param name issue の名
 * @param edit 現在の本文から新しい本文を作る処理
 */
export function editIssue(root: string, name: IssueName, edit: (body: string) => string): void {
  const found = getIssue(root, name);
  if (found.kind !== 'found') {
    throw new Error(`the issue must be found: ${name}`);
  }
  const saved = saveIssue(root, name, { state: found.state, body: found.body }, edit(found.body));
  if (saved.kind !== 'saved') {
    throw new Error(`the issue must be saved: ${name}: ${saved.kind}`);
  }
}
