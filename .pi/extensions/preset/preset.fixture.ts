/**
 * 判定と一覧のテストが使う、pi のモデルとモデル登録情報の代わり。
 *
 * 本物の `ModelRegistry` の代わりに、判定が読む 3 つだけを持つ。
 */

import type { Api, Model } from '@earendil-works/pi-ai';
import type { ModelCatalog } from './availability.ts';

/** 変えたい所だけ渡して、モデルを 1 つ作る */
export function aModel(overrides: Partial<Model<Api>> = {}): Model<Api> {
  return {
    id: 'model',
    name: 'Model',
    api: 'openai-completions',
    provider: 'provider',
    baseUrl: 'https://example.test',
    input: ['text'],
    cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 },
    reasoning: true,
    contextWindow: 128000,
    maxTokens: 8192,
    ...overrides,
  };
}

/**
 * 登録済みのモデルから、判定に使う登録情報を作る。
 * @param models 登録されているモデル。プロバイダの一覧もここから作る
 * @param authorizes 認証が設定されているか
 * @returns 本物の `ModelRegistry` のうち、判定が読む 3 つ
 */
export function aCatalog(models: readonly Model<Api>[], authorizes = true): ModelCatalog {
  return {
    getRegisteredProviderIds: () => models.map((model) => model.provider),
    find: (provider, modelId) =>
      models.find((model) => model.provider === provider && model.id === modelId),
    hasConfiguredAuth: () => authorizes,
  };
}
