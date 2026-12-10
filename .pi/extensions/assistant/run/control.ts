/**
 * 子の走りを見張る判定。
 *
 * 子の JSONL のイベントを 1 つずつ当て、ターン数と出力トークンを数える。上限に達したら理由を返す。
 * ターン数の上限は「許可された最後のターンを終えて、まだ続けようとしたとき」に止める。
 * 出力トークンの上限は、届いた時点で止める。
 *
 * モデルの乗り換えは、子がまだ何も作業していないときの失敗だけ。作業を始めたあとの失敗は、
 * 別のモデルでやり直さず、そのまま返す。
 */

import type { Limits } from '../policy/types.ts';

/** 子の進み具合 */
export interface Progress {
  readonly turns: number;
  readonly output: number;
  /** 子がツールを 1 度でも使ったか */
  readonly worked: boolean;
  /** 最後の assistant メッセージがエラーで終わったか */
  readonly failed: boolean;
}

/** 走り始めの状態 */
export const START: Progress = { turns: 0, output: 0, worked: false, failed: false };

/** 打ち切りの理由。種類と、その上限 */
export type StopReason =
  | { readonly kind: 'turn'; readonly limit: number }
  | { readonly kind: 'output'; readonly limit: number };

/** 1 イベントを当てた結果 */
export type Step =
  | { readonly kind: 'keep'; readonly progress: Progress }
  | { readonly kind: 'stop'; readonly progress: Progress; readonly reason: StopReason };

/** 打ち切りの文（英語）。表示の契約はここだけ */
export function stopMessage(reason: StopReason): string {
  return reason.kind === 'turn'
    ? `turn limit reached (${reason.limit})`
    : `output token limit reached (${reason.limit})`;
}

/** オブジェクトか */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** キーを引く。オブジェクトでなければ undefined */
function at(value: unknown, key: string): unknown {
  return isRecord(value) ? value[key] : undefined;
}

/** 出力トークン。数でなければ 0 */
function outputOf(message: unknown): number {
  const output = at(at(message, 'usage'), 'output');
  return typeof output === 'number' ? output : 0;
}

/** メッセージの本文。text の部分だけを繋ぐ */
export function textOf(message: unknown): string {
  const content = at(message, 'content');
  if (!Array.isArray(content)) {
    return '';
  }
  const parts: string[] = [];
  for (const part of content) {
    if (at(part, 'type') === 'text') {
      const text = at(part, 'text');
      if (typeof text === 'string') {
        parts.push(text);
      }
    }
  }
  return parts.join('');
}

/**
 * `message_end` の assistant メッセージから本文を取り出す。ほかのイベントは undefined。
 *
 * 最後に届いた本文が、その子の結果になる。
 */
export function assistantText(event: unknown): string | undefined {
  if (at(event, 'type') !== 'message_end') {
    return undefined;
  }
  const message = at(event, 'message');
  if (at(message, 'role') !== 'assistant') {
    return undefined;
  }
  return textOf(message);
}

/** 止める */
function stop(progress: Progress, reason: StopReason): Step {
  return { kind: 'stop', progress, reason };
}

/**
 * 1 イベントを進み具合に当てる。
 *
 * `message_end`（assistant）でターンと出力を足し、`tool_execution_start` で作業開始を、
 * `turn_end` の `toolResults` で「次のターンへ続く」を見る。
 */
export function applyEvent(progress: Progress, event: unknown, limits: Limits): Step {
  const type = at(event, 'type');
  if (type === 'tool_execution_start') {
    return { kind: 'keep', progress: { ...progress, worked: true } };
  }
  if (type === 'turn_end') {
    const results = at(event, 'toolResults');
    const continues = Array.isArray(results) && results.length > 0;
    if (continues && progress.turns >= limits.turns) {
      return stop(progress, { kind: 'turn', limit: limits.turns });
    }
    return { kind: 'keep', progress };
  }
  if (type !== 'message_end') {
    return { kind: 'keep', progress };
  }
  const message = at(event, 'message');
  if (at(message, 'role') !== 'assistant') {
    return { kind: 'keep', progress };
  }
  const next: Progress = {
    turns: progress.turns + 1,
    output: progress.output + outputOf(message),
    worked: progress.worked,
    failed: at(message, 'stopReason') === 'error',
  };
  if (next.output > limits.output) {
    return stop(next, { kind: 'output', limit: limits.output });
  }
  if (next.turns > limits.turns) {
    return stop(next, { kind: 'turn', limit: limits.turns });
  }
  return { kind: 'keep', progress: next };
}

/** 試すモデルの並び。空なら 1 回だけ、モデルを指定せずに試す */
export function modelAttempts(models: readonly string[]): readonly (string | undefined)[] {
  return models.length === 0 ? [undefined] : [...models];
}

/** 1 回の試行の終わり方 */
export interface AttemptOutcome {
  readonly worked: boolean;
  readonly failed: boolean;
  readonly aborted: boolean;
  readonly stopped: StopReason | undefined;
}

/**
 * 次のモデルに切り替えるか。
 *
 * 切り替えるのは、候補が残っていて、中断されておらず、上限で止まっておらず、
 * まだ作業を始めておらず、失敗したときだけ。
 */
export function shouldFallback(outcome: AttemptOutcome, hasNext: boolean): boolean {
  if (!hasNext || outcome.aborted || outcome.stopped !== undefined || outcome.worked) {
    return false;
  }
  return outcome.failed;
}
