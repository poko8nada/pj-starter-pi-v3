/**
 * assistant-guard — 子の pi にだけ読ませる拡張。
 *
 * 子は `--extension <このファイル>` でこれを読み込む。拡張の自動探索はディレクトリの
 * `index.ts` を見るので、このファイルが親のセッションで読まれることはない。
 *
 * 親が環境変数で渡した許可（`ASSISTANT_POLICY`）を規則にして、子の道具の呼び出しを止める。
 * `ASSISTANT_TURNS` があれば、残り 1 ターンで 1 度だけ「報告して終える」よう促す。
 *
 * 判定そのものは `access.ts` が持つ。ここは pi のイベントと結び付けるだけ。
 */

import type { ExtensionAPI, TurnEndEventResult } from '@earendil-works/pi-coding-agent';
import { judgeToolCall, parseLimits, realPath, verdictMessage } from './access.ts';

/** 残り 1 ターンで子に送る文 */
export const LAST_TURN_MESSAGE =
  '次が最後のターンです。ここまでに分かったこと・やったことと、終わっていないことを報告して終えてください。';

/** 親が渡した上限（env の文字列）。正の整数でなければ undefined */
export function turnsFrom(value: string | undefined): number | undefined {
  if (value === undefined || value.trim() === '') {
    return undefined;
  }
  const turns = Number(value);
  return Number.isInteger(turns) && turns > 0 ? turns : undefined;
}

/** 促しを出す番号。上限の 2 つ手前。上限が読めない（2 未満・数でない）ときは何もしない */
export function lastTurn(turns: number | undefined): number | undefined {
  if (turns === undefined || !Number.isInteger(turns) || turns < 2) {
    return undefined;
  }
  return turns - 2;
}

/**
 * 促しを出すときの 1 つ分。出す必要がなければ undefined。
 *
 * 純粋な形にしてあるのは、子を走らせずに「いつ出すか」を試せるようにするため。
 * `continue: true` で 1 ターンだけ続け、報告を書かせる。2 度は出さない。
 */
export function nudge(
  limit: number | undefined,
  sent: boolean,
  turnIndex: number,
): TurnEndEventResult | undefined {
  if (limit === undefined || sent || turnIndex < limit) {
    return undefined;
  }
  return {
    entries: [
      {
        type: 'custom_message',
        customType: 'assistant-budget',
        content: LAST_TURN_MESSAGE,
        display: true,
      },
    ],
    continue: true,
  };
}

export default function (pi: ExtensionAPI): void {
  const limits = parseLimits(process.env.ASSISTANT_POLICY);
  const limit = lastTurn(turnsFrom(process.env.ASSISTANT_TURNS));
  let sent = false;

  pi.on('tool_call', (event, ctx) => {
    try {
      const verdict = judgeToolCall(event.toolName, event.input, {
        cwd: ctx.cwd,
        limits,
        realpath: realPath,
      });
      const reason = verdictMessage(verdict);
      return reason === undefined ? undefined : { block: true, reason };
    } catch {
      // pi は投げた handler を捕まえない。判定できないときは止める側に倒す。
      return {
        block: true,
        reason: 'blocked: the guard could not judge this call (assistant-guard)',
      };
    }
  });

  pi.on('turn_end', (event) => {
    const result = nudge(limit, sent, event.turnIndex);
    if (result === undefined) {
      return {};
    }
    // 1 度だけ。無条件の続行はループになる。
    sent = true;
    return result;
  });
}
