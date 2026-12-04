/** consult のサブエージェントの一覧と停止。道具の action とスラッシュコマンドが同じ 1 か所を呼ぶ */

import { isRunning, readRuns, type CheckRecord, type RunRecord } from '../run/log.ts';
import type { Place } from '../run/place.ts';
import { latest } from './subagents.ts';

/** 走っているサブエージェントを止める操作。道具の action とコマンドが同じ形を使う */
export type ControlAction =
  | { readonly action: 'list' }
  | { readonly action: 'cancel'; readonly id: string };

/** 一覧や停止の結果。本文と、テストと呼び出し側が読める診断 */
export interface ControlOutcome {
  readonly text: string;
  readonly details: Record<string, unknown>;
}

/** バックグラウンドで走っているサブエージェント 1 体 */
export interface RunningSubagent {
  readonly id: string;
  readonly type: string;
  readonly task: string;
  readonly startedAt: number;
  readonly controller: AbortController;
  /** サブエージェントのプロセス。走っている間だけ入る（実行の記録に書く） */
  pid?: number;
}

/** サブエージェント 1 体を一覧に出す 1 行。task は最初の行だけ */
export function describeSubagent(subagent: RunningSubagent): string {
  const line = subagent.task.split('\n', 1)[0] ?? '';
  const task = line.length > 80 ? `${line.slice(0, 77)}...` : line;
  return `${subagent.id}  ${subagent.type}  ${task}`;
}

/** 停止の判断。記録と、掴んでいるかどうかだけで決まる */
export type CancelDecision =
  | { readonly kind: 'held'; readonly held: RunningSubagent }
  | { readonly kind: 'stop'; readonly run: RunRecord }
  | { readonly kind: 'finished'; readonly run: RunRecord }
  | { readonly kind: 'lost' }
  | { readonly kind: 'other-session' }
  | { readonly kind: 'unknown' };

/**
 * 停止の判断を、読んだ記録から決める。ここでは何も止めず、記録も書かない。
 *
 * `own` はこの session の記録、`all` は全ての session の記録。掴んでいるサブエージェントは記録より先に決まる。
 * 終わりの行があるものは終わっている。走っている（startToken の照合が通る、または pid が生きている）ものだけを `stop` とする。
 */
export function decideCancel(input: {
  readonly id: string;
  readonly held: RunningSubagent | undefined;
  readonly own: readonly RunRecord[];
  readonly all: readonly RunRecord[];
  readonly check?: CheckRecord;
}): CancelDecision {
  const { id, held, own, all, check } = input;
  if (held !== undefined) {
    return { kind: 'held', held };
  }
  const run = latest(own).find((record) => record.subagent === id);
  if (run === undefined) {
    const elsewhere = latest(all).find((record) => record.subagent === id);
    return elsewhere === undefined ? { kind: 'unknown' } : { kind: 'other-session' };
  }
  if (run.ended !== undefined) {
    return { kind: 'finished', run };
  }
  if (!isRunning(run, check)) {
    return { kind: 'lost' };
  }
  return { kind: 'stop', run };
}

/** 停止の判断を、道具とコマンドが返す形にする。ここでは何も止めない */
function cancelOutcome(id: string, decision: CancelDecision): ControlOutcome {
  switch (decision.kind) {
    case 'held':
      return {
        text: `consult_subagents: cancelled ${decision.held.id} (${decision.held.type})`,
        details: { action: 'cancel', id: decision.held.id, cancelled: true },
      };
    case 'stop':
      return {
        text: `consult_subagents: cancelled ${decision.run.subagent} (${decision.run.role})`,
        details: { action: 'cancel', id: decision.run.subagent, cancelled: true },
      };
    case 'finished':
      return {
        text: `consult_subagents: ${id} already finished (${decision.run.state ?? 'done'})`,
        details: { action: 'cancel', id, cancelled: false },
      };
    case 'lost':
      return {
        text: `consult_subagents: ${id} is not running (lost)`,
        details: { action: 'cancel', id, cancelled: false },
      };
    case 'other-session':
      return {
        text: `consult_subagents: ${id} belongs to another session (it cannot be stopped here)`,
        details: { action: 'cancel', id, cancelled: false },
      };
    case 'unknown':
      return {
        text: `consult_subagents: no such subagent: ${id}`,
        details: { action: 'cancel', id, cancelled: false },
      };
  }
  const exhaustive: never = decision;
  return exhaustive;
}

/**
 * 走っているサブエージェントの一覧と、1 体の停止。道具の action とスラッシュコマンドが呼ぶ 1 か所。
 *
 * 掴んでいるサブエージェント（このインスタンスが起こしたもの）は `abort()` で止める。掴んでいないサブエージェントは記録から
 * 引いて、まだ走っている（同じ subagent に終わりの行がなく、startToken の照合が通る）ものにだけ `kill`（既定は SIGTERM）を送る.
 * 記録は書かない（終わりの行は、そのサブエージェントを持っていた側の完了処理が書く。持っていた側が既に居なければ、行方不明として見える）。
 * 知らない id・終わったサブエージェント・照合の通らないもの・別の session のサブエージェントは、理由を返して止めない。
 */
export function controlSubagent(input: {
  readonly action: ControlAction;
  readonly subagents: ReadonlyMap<string, RunningSubagent>;
  readonly place: Place;
  readonly session: string;
  readonly now: Date;
  readonly kill?: (pid: number) => void;
  readonly check?: CheckRecord;
}): ControlOutcome {
  const {
    action,
    subagents,
    place,
    session,
    now,
    kill = (pid) => {
      process.kill(pid, 'SIGTERM');
    },
    check,
  } = input;
  if (action.action === 'list') {
    const running = [...subagents.values()];
    return {
      text:
        running.length === 0
          ? 'consult_subagents: no subagent is running.'
          : running.map(describeSubagent).join('\n'),
      details: {
        action: 'list',
        running: running.map((subagent) => ({
          id: subagent.id,
          type: subagent.type,
          task: subagent.task,
        })),
      },
    };
  }
  const all = readRuns(place, { at: now });
  const own = all.filter((run) => run.session === session);
  const decision = decideCancel({ id: action.id, held: subagents.get(action.id), own, all, check });
  if (decision.kind === 'held') {
    decision.held.controller.abort();
  } else if (decision.kind === 'stop') {
    kill(decision.run.pid);
  }
  return cancelOutcome(action.id, decision);
}
