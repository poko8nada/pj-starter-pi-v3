import { describe, expect, it } from 'vitest';
import { readTarget } from './index.ts';

describe('readTarget', () => {
  it('プロバイダ・モデル・エフォートが揃う → 3 つに分けて返す', () => {
    expect(readTarget('acme/model-a:high')).toEqual({
      kind: 'target',
      provider: 'acme',
      modelId: 'model-a',
      effort: 'high',
    });
  });

  it.each([
    { name: 'プロバイダが空', spec: '/model-a:high' },
    { name: 'モデルが空', spec: 'acme/:high' },
    { name: 'エフォートとの区切りが無い', spec: 'acme/model-a' },
    { name: 'プロバイダとの区切りが無い', spec: 'model-a:high' },
    { name: '許可されないエフォート', spec: 'acme/model-a:turbo' },
    { name: 'エフォートが空', spec: 'acme/model-a:' },
    { name: '指定が空', spec: '' },
  ])('$name → 有効な指定として解釈しない', ({ spec }) => {
    expect(readTarget(spec)).toEqual({ kind: 'unreadable', spec });
  });
});
