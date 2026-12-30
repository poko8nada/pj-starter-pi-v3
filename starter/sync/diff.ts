// 両側の同じパスの中身を比べ、写す物を作る。
import * as fs from 'node:fs';
import * as path from 'node:path';

/** コピー元からコピー先へ写す物と、コピー元で見つからなかった項目 */
export interface Diff {
  readonly copy: readonly string[];
  readonly missing: readonly string[];
}

/**
 * 両側の同じパスの中身を比べる。
 * 読み取れないときは差分とみなさず、エラーを投げる。
 */
export function sameFile(fromRoot: string, toRoot: string, rel: string): boolean {
  const source = fs.readFileSync(path.join(fromRoot, rel));
  const target = fs.readFileSync(path.join(toRoot, rel));
  return source.equals(target);
}

/**
 * 写す物を作る（副作用なし）。`isSame` が中身の比較。
 * 結果は辞書順で、`fromPaths` に重複があると同じパスも残る。
 */
export function diffPaths(
  fromPaths: readonly string[],
  toPaths: readonly string[],
  isSame: (rel: string) => boolean,
): readonly string[] {
  const toSet = new Set(toPaths);
  const copy: string[] = [];
  for (const rel of fromPaths) {
    if (!toSet.has(rel) || !isSame(rel)) {
      copy.push(rel);
    }
  }
  return copy.toSorted((left, right) => (left < right ? -1 : left > right ? 1 : 0));
}
