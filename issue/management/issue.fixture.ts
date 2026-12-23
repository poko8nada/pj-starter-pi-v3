/**
 * issue の保存場所を 1 つ作る。
 *
 * 何をする物か
 * - OS の一時領域にプロジェクトのルートを作り、その下の `issue/records/` に置きたい issue を `<状態のフォルダ>/<名>.md` に書く。
 * - 保存場所だけを見るテストが使う。中身まで見るテストは `store` の `write` で自分で入れる。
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
import { tempDir } from '../../test/temp-dir.fixture.ts';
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
