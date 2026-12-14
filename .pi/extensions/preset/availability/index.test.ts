import { describe, expect, it } from 'vitest';
import { judge, readTarget } from './index.ts';
import { aCatalog, aModel } from '../preset.fixture.ts';

/** 判定の対象にするモデル。テストごとに変えたい所だけ上書きする */
const MODEL = aModel({ id: 'hy4-flash', provider: 'opencode-go' });

describe('readTarget', () => {
  it('(happy) プロバイダ/モデル:エフォート → 3 つに分かれる', () => {
    expect(readTarget('opencode-go/hy4-flash:high')).toEqual({
      kind: 'target',
      provider: 'opencode-go',
      modelId: 'hy4-flash',
      effort: 'high',
    });
  });

  it('(error) エフォートの区切りが無い → 読み取れない', () => {
    expect(readTarget('opencode-go/hy4-flash')).toEqual({
      kind: 'unreadable',
      spec: 'opencode-go/hy4-flash',
    });
  });

  it('(error) プロバイダの区切りが無い → 読み取れない', () => {
    expect(readTarget('hy4-flash:high')).toEqual({ kind: 'unreadable', spec: 'hy4-flash:high' });
  });

  it('(error) プロバイダが空 → 読み取れない', () => {
    expect(readTarget('/hy4-flash:high')).toEqual({ kind: 'unreadable', spec: '/hy4-flash:high' });
  });

  it('(error) モデルが空 → 読み取れない', () => {
    expect(readTarget('opencode-go/:high')).toEqual({
      kind: 'unreadable',
      spec: 'opencode-go/:high',
    });
  });

  it('(error) エフォートが不正 → 読み取れない', () => {
    expect(readTarget('opencode-go/hy4-flash:ultra')).toEqual({
      kind: 'unreadable',
      spec: 'opencode-go/hy4-flash:ultra',
    });
  });
});

describe('judge', () => {
  it('(happy) 登録済み・対応・認証あり → そのモデルで利用できる', () => {
    expect(judge(readTarget('opencode-go/hy4-flash:high'), aCatalog([MODEL]))).toEqual({
      kind: 'available',
      model: MODEL,
    });
  });

  it('(error) プロバイダが未登録 → プロバイダの理由', () => {
    expect(judge(readTarget('other/hy4-flash:high'), aCatalog([MODEL]))).toEqual({
      kind: 'unavailable',
      reason: { kind: 'provider', provider: 'other' },
    });
  });

  it('(error) モデルが見つからない → モデルの理由', () => {
    expect(judge(readTarget('opencode-go/unknown:high'), aCatalog([MODEL]))).toEqual({
      kind: 'unavailable',
      reason: { kind: 'model', provider: 'opencode-go', modelId: 'unknown' },
    });
  });

  it('(error) エフォートが非対応 → 対応する値を持つ理由', () => {
    const model = aModel({ id: 'hy4-flash', provider: 'opencode-go', reasoning: false });
    expect(judge(readTarget('opencode-go/hy4-flash:high'), aCatalog([model]))).toEqual({
      kind: 'unavailable',
      reason: { kind: 'effort', effort: 'high', supported: ['off'] },
    });
  });

  it('(error) 認証が未設定 → 認証の理由', () => {
    expect(judge(readTarget('opencode-go/hy4-flash:high'), aCatalog([MODEL], false))).toEqual({
      kind: 'unavailable',
      reason: { kind: 'auth', provider: 'opencode-go' },
    });
  });

  it('(error) 読み取れない指定 → 形式の理由', () => {
    expect(judge(readTarget('opencode-go/hy4-flash'), aCatalog([MODEL]))).toEqual({
      kind: 'unavailable',
      reason: { kind: 'format', spec: 'opencode-go/hy4-flash' },
    });
  });
});
