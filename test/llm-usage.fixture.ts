/**
 * テストが使う要約の使用量のファクトリ。
 *
 * Pi の `CompactionResult['usage']` を、要約の結果と assistant の entry に埋める。
 * context-precompact のテストが読む共有の品。
 *
 * 実行しても外へ出ない。ファイルだけ読まれても何も走らない。テストの外で読み込んでも hang はしない。
 */
import type { CompactionResult } from '@earendil-works/pi-coding-agent';

/** 要約の使用量を作る。 */
export function llmUsage(): NonNullable<CompactionResult['usage']> {
  return {
    input: 1,
    output: 1,
    cacheRead: 0,
    cacheWrite: 0,
    totalTokens: 2,
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
  };
}
