/**
 * 失敗の形を読む小さな道具。
 *
 * 例外は型が `unknown` なので、種類（`code`）と文を取り出す所を 1 つにまとめる。
 */

/** 失敗の種類（`ENOENT` など）。文字列でなければ undefined */
export function errorCode(error: unknown): string | undefined {
  if (typeof error !== 'object' || error === null || !('code' in error)) {
    return undefined;
  }
  return typeof error.code === 'string' ? error.code : undefined;
}

/** 例外を文にする */
export function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
