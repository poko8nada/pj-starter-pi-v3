/**
 * 子の終わり方を、表示と結果に使う状態へ変える。
 *
 * ここでは状態の判定だけを見る。子を起こすところは `index.test.ts` が見る。
 */

import { describe, expect, it } from 'vitest';
import { START } from '../run/control.ts';
import type { ProcResult } from '../run/proc.ts';
import { stateOf } from './assistant.ts';

/** 正常終了した子の結果。変えたい所だけ渡す */
function aResult(overrides: Partial<ProcResult> = {}): ProcResult {
  return {
    code: 0,
    stdout: '',
    stderr: '',
    text: '',
    aborted: false,
    stopped: undefined,
    progress: START,
    ...overrides,
  };
}

describe('子の状態', () => {
  it('(error) エラーを報告して正常終了した子 → 失敗にする', () => {
    expect(stateOf(aResult({ progress: { ...START, failed: true } }))).toBe('failed');
  });

  it('(error) 上限で止まって正常終了した子 → 失敗にする', () => {
    expect(stateOf(aResult({ stopped: { kind: 'turn', limit: 3 } }))).toBe('failed');
  });
});
