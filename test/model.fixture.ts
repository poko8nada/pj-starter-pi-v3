/**
 * テストが使う Pi のモデルのファクトリ。
 *
 * `ExtensionContext['model']` を、型の欄をすべて埋めたリテラルで作る。
 * context-precompact のテストが読む共有の品。
 *
 * 実行しても外へ出ない。ファイルだけ読まれても何も走らない。テストの外で読み込んでも hang はしない。
 */
import type { ExtensionContext } from '@earendil-works/pi-coding-agent';

/** モデルを作る。文脈の窓だけ `contextWindow` で差し替える。 */
export function modelFake(contextWindow = 200_000): ExtensionContext['model'] {
  return {
    id: 'm1',
    name: 'test model',
    api: 'openai-completions',
    provider: 'test',
    baseUrl: 'http://localhost',
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    reasoning: false,
    contextWindow,
    maxTokens: 8_000,
  };
}
