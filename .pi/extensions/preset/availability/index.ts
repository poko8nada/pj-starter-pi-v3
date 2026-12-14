/**
 * プリセットの利用可否の判定。
 *
 * `プロバイダ/モデル:エフォート` を読み、pi のモデル登録情報と突き合わせて、使えない理由を 1 つ返す。
 * pi 本体は非対応のエフォートを `clampThinkingLevel()` で補正して適用するため、補正の前にここで止める。
 * 対応レベルの判定は pi と同じ `getSupportedThinkingLevels()` に任せ、規則を二重に持たない。
 */

import {
  getSupportedThinkingLevels,
  type Api,
  type Model,
  type ModelThinkingLevel,
} from '@earendil-works/pi-ai';

/** プリセットが指定するエフォート。pi の思考レベルと同じ値 */
export type Effort = ModelThinkingLevel;

/** 判定に使う pi のモデル登録情報。テストは偽物を渡す */
export interface ModelCatalog {
  /** その名前のプロバイダが登録されているか。拡張が足したものと、設定から読んだものの両方を含む */
  readonly hasProvider: (provider: string) => boolean;
  /** 登録済みのモデル。見つからなければ undefined */
  readonly find: (provider: string, modelId: string) => Model<Api> | undefined;
  /** そのモデルのプロバイダに認証が設定されているか */
  readonly hasConfiguredAuth: (model: Model<Api>) => boolean;
}

/** `プロバイダ/モデル:エフォート` を読み取った結果 */
export type Target =
  | {
      readonly kind: 'target';
      readonly provider: string;
      readonly modelId: string;
      readonly effort: Effort;
    }
  | { readonly kind: 'unreadable'; readonly spec: string };

/** プリセットを使えない理由。設定の誤りと、pi の登録情報から分かることを区別する */
export type UnavailableReason =
  | { readonly kind: 'format'; readonly spec: string }
  | { readonly kind: 'provider'; readonly provider: string }
  | { readonly kind: 'model'; readonly provider: string; readonly modelId: string }
  | { readonly kind: 'effort'; readonly effort: Effort; readonly supported: readonly Effort[] }
  | { readonly kind: 'auth'; readonly provider: string };

/** 1 件の判定 */
export type Availability =
  | { readonly kind: 'available'; readonly model: Model<Api> }
  | { readonly kind: 'unavailable'; readonly reason: UnavailableReason };

/** pi が扱うエフォートの値。union に値が増えれば、ここを埋めるまで型が通らない */
const EFFORTS: Readonly<Record<Effort, true>> = {
  off: true,
  minimal: true,
  low: true,
  medium: true,
  high: true,
  xhigh: true,
  max: true,
};

/**
 * 指定された値がエフォートか。
 * @param value 設定に書かれた語
 * @returns エフォートなら true
 */
function isEffort(value: string): value is Effort {
  return Object.hasOwn(EFFORTS, value);
}

/**
 * `プロバイダ/モデル:エフォート` を 3 つに分ける。エフォートは最後の `:` の後ろ。
 * @param spec 設定に書かれた 1 件の指定
 * @returns 読めたら `target`、読めなければ `unreadable`
 */
export function readTarget(spec: string): Target {
  const unreadable: Target = { kind: 'unreadable', spec };
  const colon = spec.lastIndexOf(':');
  if (colon === -1) {
    return unreadable;
  }
  const rest = spec.slice(0, colon);
  const slash = rest.indexOf('/');
  if (slash <= 0 || slash === rest.length - 1) {
    return unreadable;
  }
  const effort = spec.slice(colon + 1);
  if (!isEffort(effort)) {
    return unreadable;
  }
  return {
    kind: 'target',
    provider: rest.slice(0, slash),
    modelId: rest.slice(slash + 1),
    effort,
  };
}

/**
 * 1 件のプリセットを判定する。理由は 1 つだけ返す。
 * @param target 読み取った指定
 * @param catalog pi のモデル登録情報
 * @returns 使えるならモデル、使えなければ理由
 */
export function judge(target: Target, catalog: ModelCatalog): Availability {
  if (target.kind === 'unreadable') {
    return { kind: 'unavailable', reason: { kind: 'format', spec: target.spec } };
  }
  if (!catalog.hasProvider(target.provider)) {
    return { kind: 'unavailable', reason: { kind: 'provider', provider: target.provider } };
  }
  const model = catalog.find(target.provider, target.modelId);
  if (model === undefined) {
    return {
      kind: 'unavailable',
      reason: { kind: 'model', provider: target.provider, modelId: target.modelId },
    };
  }
  const supported = getSupportedThinkingLevels(model);
  if (!supported.includes(target.effort)) {
    return {
      kind: 'unavailable',
      reason: { kind: 'effort', effort: target.effort, supported },
    };
  }
  if (!catalog.hasConfiguredAuth(model)) {
    return { kind: 'unavailable', reason: { kind: 'auth', provider: target.provider } };
  }
  return { kind: 'available', model };
}
