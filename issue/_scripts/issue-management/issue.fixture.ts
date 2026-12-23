/**
 * issue の保存場所を 1 つ作る。
 *
 * 何をする物か
 * - OS の一時領域に `issue/` を作り、置きたい issue を `<状態のフォルダ>/<名>.md` に空で書く。
 * - 保存場所所だけを見るテストが使う。中身まで見るテストは `store` の `write` で自分で入れる。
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
import { tempDir } from '../../../test/temp-dir.fixture.ts';
import { fileName, type IssueName } from './name/index.ts';
import { directoryOf, type State } from './store/index.ts';

/** 置きたい issue の 1 件 */
export type Placed = readonly [State, IssueName];

/**
 * 一時の issue の保存場所を作る。
 * @param placed 置きたい issue
 * @returns 保存場所の絶対パス
 */
export function issueRoot(placed: readonly Placed[] = []): string {
  const root = tempDir('issue-');
  for (const [state, name] of placed) {
    const directory = join(root, directoryOf(state));
    mkdirSync(directory, { recursive: true });
    writeFileSync(join(directory, fileName(name)), '');
  }
  return root;
}
