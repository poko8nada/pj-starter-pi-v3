/**
 * 見出しがすでにあるか返す。
 * @param body 本文
 * @param heading 探す見出し
 * @returns あれば true
 */
export function hasHeading(body: string, heading: string): boolean {
  return body.split('\n').some((line) => line.trimEnd() === heading);
}
