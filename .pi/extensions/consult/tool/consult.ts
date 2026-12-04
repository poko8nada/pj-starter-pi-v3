/**
 * consult の runtime — 走っているサブエージェントを 1 か所で持ち、完了をメインエージェントに届ける。
 *
 * サブエージェントを起こすのは `consult_run`（`tool/run.ts` の面）から。1 呼び出し = 1 体で、行き先の worktree と、続きを使うかをメインエージェントが指す。
 * 設定（モデル・ツール・isolated・paths・bash・続きの既定・上限・役割）は types.json が持ち、上書きする窓口は作らない。設定は呼び出しごとに読むので、変えたら次から効く。
 *
 * 起こしたらすぐ `started: <id>` を返し、メインエージェントは待たない。サブエージェントごとの完了で `pi.sendMessage` に本文を渡す。走っているサブエージェントの一覧は同じ記録と整形（`listText`）から読み、停止は道具の `action` とスラッシュコマンドの両方から同じ `control` を呼ぶ。
 */

import { dirname } from 'node:path';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import type { AgentToolResult, AgentToolUpdateCallback } from '@earendil-works/pi-coding-agent';
import type { Static } from 'typebox';
import { runOneSubagent, type SubagentHooks, type SubagentJob } from '../run/subagent.ts';
import { findWorktree, type WorktreeDeps } from '../run/worktree.ts';
import { appendRun, KEEP_DAYS, readRuns, type CheckRecord, type RunRecord } from '../run/log.ts';
import type { Place } from '../run/place.ts';
import { listText } from './subagents.ts';
import {
  controlSubagent,
  describeSubagent,
  type ControlAction,
  type ControlOutcome,
  type RunningSubagent,
} from './control.ts';
import {
  type PARAMETERS as RUN_PARAMETERS,
  USAGE as RUN_USAGE,
  parseRunRequest,
  type RunRequest,
} from './run.ts';
import { changedFiles, reasonOf, stateOf, worktreeGit, type LaunchPorts } from '../run/run.ts';
import { readStartToken, type PsRun } from '../run/proc.ts';
import { parseEvents, usageFrom, type ConsultOptions } from '../sub/spec.ts';
import { loadTypes, resolveType } from '../policy/types.ts';
import {
  compose,
  fallbackLine,
  reportBlock,
  result,
  retryEndLine,
  retryStartLine,
  usageLine,
  type SubagentReport,
  type RetryNotice,
} from './render.ts';
import { isSoundEnabled, setSoundEnabled } from './sound.ts';

/** 設定の場所。拡張の隣（`tool/` から 1 つ上）に置く */
const EXTENSION_DIR = dirname(dirname(fileURLToPath(import.meta.url)));

/** 通知の窓口。`CommandContext` と `ConsultContext` で同じ形 */
export interface NotifyUI {
  notify(message: string, type?: 'info' | 'warning' | 'error'): void;
}

/** consult_subagents が使う ctx の面。cwd と通知の窓口を見れば足りる（テストはこれをそのまま渡せる） */
export interface ConsultContext {
  readonly cwd: string;
  readonly ui: NotifyUI;
}

/** コマンドが使う ctx の面。通知だけ見る */
export interface CommandContext {
  readonly ui: NotifyUI;
}

/** consult_run の引数。params は consult_run のもの */
type RunExecuteArgs = [
  toolCallId: string,
  params: Static<typeof RUN_PARAMETERS>,
  signal: AbortSignal | undefined,
  onUpdate: AgentToolUpdateCallback<unknown> | undefined,
  ctx: ConsultContext,
];

/** pi の sendMessage に渡す本文。テストの偽 API もこの形で受け取る */
export interface ConsultMessage {
  readonly customType: string;
  readonly content: string;
  readonly display: boolean;
  readonly details: Record<string, unknown>;
}

/** sendMessage の配送オプション。完了は次のターンでメインエージェントに届ける */
export interface ConsultSendOptions {
  readonly triggerTurn?: boolean;
  readonly deliverAs?: 'steer' | 'followUp' | 'nextTurn';
}

/** 完了の通知に要る pi の面。ここだけを使う */
export interface PiFace {
  sendMessage(message: ConsultMessage, options?: ConsultSendOptions): void;
}

/** サブエージェントの完了でメインエージェントに届ける本文と診断 */
export interface ConsultOutcome {
  readonly text: string;
  readonly details: Record<string, unknown>;
  /** 実行の記録に書く塊。走らせたサブエージェントだけが持つ（失敗の結果などは持たない） */
  readonly report?: SubagentReport;
}

/** サブエージェント 1 体を最後まで走らせる。テストではサブエージェントを起こさない差し替えを渡す */
export type ConsultRunner = (
  ctx: ConsultContext,
  options: ConsultOptions,
  job: SubagentJob,
) => Promise<ConsultOutcome>;

/** サブエージェント 1 体の完了を、メインエージェントに届けるメッセージにする */
export function completionMessage(
  subagent: RunningSubagent,
  outcome: ConsultOutcome,
): { message: ConsultMessage; options: ConsultSendOptions } {
  return {
    message: {
      customType: 'consult',
      content: `consult ${subagent.id} (${subagent.type}) finished\n\n${outcome.text}`,
      display: true,
      details: { id: subagent.id, type: subagent.type, ...outcome.details },
    },
    options: { triggerTurn: true, deliverAs: 'followUp' },
  };
}

/**
 * モデルの再試行と乗り換えを通知する。失敗しても実行を止めない
 *
 * `retry-start` の `maxAttempts` を覚え、`retry-end` の行に使う。行は `warning` で出す（`info` は直前の status 行を置き換えるため）。
 */
export function modelNotifier(ctx: ConsultContext, label: string): SubagentHooks {
  let maxAttempts = 0;
  const notify = (line: string): void => {
    try {
      ctx.ui.notify(line, 'warning');
    } catch {
      // 通知に失敗しても、サブエージェントの実行は止めない。記録にも残さない。
    }
  };
  return {
    onModelEvent: (event) => {
      const model = event.model ?? '(model unknown)';
      if (event.kind === 'retry-start') {
        maxAttempts = event.maxAttempts;
        notify(
          retryStartLine(
            {
              label,
              model,
              attempt: event.attempt,
              maxAttempts: event.maxAttempts,
            } satisfies RetryNotice,
            event.error,
            event.delayMs,
          ),
        );
        return;
      }
      if (maxAttempts === 0) {
        return;
      }
      notify(
        retryEndLine(
          { label, model, attempt: event.attempt, maxAttempts } satisfies RetryNotice,
          event.success,
        ),
      );
    },
    onFallback: (attempt) => {
      notify(fallbackLine(label, attempt.requested ?? 'main'));
    },
  };
}

/** サブエージェント 1 体を走らせて、メインエージェントに届ける本文と診断にする */
export function createConsult(deps: WorktreeDeps, launch: LaunchPorts): ConsultRunner {
  return async (ctx, options, job) => {
    const hooks = modelNotifier(ctx, job.id);
    const { run, install } = await runOneSubagent({ ctx, options, job, hooks, launch });
    const events = parseEvents(run.stdout);
    const usage = usageFrom(events);
    const state = stateOf(run);
    const reason = reasonOf(run);
    const files =
      job.worktree === undefined ? [] : changedFiles(worktreeGit(job.worktree.path, deps.git));
    const report: SubagentReport = {
      role: options.type,
      state,
      files,
      turns: usage.turns,
      turnsLimit: options.policy.limits.turns,
      spend: `${usage.cost.toFixed(4)} usd`,
      id: job.id,
      ...(job.worktree === undefined ? {} : { worktree: job.worktree.id }),
      ...(reason === undefined ? {} : { reason }),
    };
    // 塊を先頭に置く。メインエージェントは本文の前に、どう終わったか・どこを触ったかを見る。
    const lines = [
      reportBlock(report),
      '',
      '---',
      '',
      compose(events, run),
      '',
      `[consult] ${usageLine(events)}`,
    ];
    return {
      text: lines.join('\n').trimEnd(),
      report,
      details: {
        type: options.type,
        state,
        files,
        ...(install === undefined ? {} : { install }),
      },
    };
  };
}

/** `createRuntime` の入口。起動時に1回だけ渡す */
export interface RuntimeInput {
  readonly pi: PiFace;
  readonly place: Place;
  readonly deps: WorktreeDeps;
  readonly launch: LaunchPorts;
  readonly run: ConsultRunner;
  readonly now: () => number;
  readonly sessionNow?: () => string;
  readonly check?: CheckRecord;
  readonly psRun?: PsRun;
}

/** 走らせている consult の一式。道具とスラッシュコマンドが同じ subagents を見る */
interface RuntimeState {
  readonly pi: PiFace;
  readonly place: Place;
  readonly run: ConsultRunner;
  readonly subagents: Map<string, RunningSubagent>;
  readonly sessionNow: () => string;
  readonly now: () => number;
  /** 生死の照合。テストが差し替える関数（既定は startToken があれば `ps` の `lstart`、なければ `pidAlive`） */
  readonly check?: CheckRecord;
  /** 起動時刻を読む `ps`。テストが差し替える関数（既定は本物の `ps`） */
  readonly psRun?: PsRun;
  /** 番号の床。記録の最大で種を取り、同じ runtime で続けて起こす時も重ねない */
  number: { session: string; next: number };
}

/** バックグラウンドのサブエージェント 1 体分の起動材料 */
interface BackgroundJob {
  readonly ctx: ConsultContext;
  readonly options: ConsultOptions;
  readonly job: SubagentJob;
  readonly subagent: RunningSubagent;
  readonly session: string;
}

/** 失敗も本文にする。投げずにメッセージへ回す */
function failureOutcome(error: unknown): ConsultOutcome {
  const detail = error instanceof Error ? error.message : String(error);
  return { text: `(the consult could not run) ${detail}`, details: { error: detail } };
}

/**
 * 走行の完了の 1 行を作る。開始行の `token` を写す。記録への追記はしない。
 *
 * 落ちたサブエージェントも閉じる（開いたままにすると、いつまでも「走っている」と見える）。
 */
function completionRecord(
  job: BackgroundJob,
  report: SubagentReport | undefined,
  now: Date,
): RunRecord {
  return {
    session: job.session,
    subagent: job.subagent.id,
    role: job.options.type,
    pid: job.subagent.pid ?? 0,
    started: job.subagent.startedAt,
    ended: now.getTime(),
    state: report?.state ?? 'error',
    files: report === undefined ? [] : [...report.files],
    turns: report?.turns ?? 0,
    spend: report?.spend ?? '',
    token: job.job.token,
    ...(report?.reason === undefined ? {} : { reason: report.reason }),
    ...(job.job.worktree === undefined ? {} : { worktree: job.job.worktree.id }),
  };
}

/** サブエージェントを起こし、完了を記録の 1 行にする。渡すのは tick の仕事。呼び出し側は待たない */
function runInBackground(state: RuntimeState, job: BackgroundJob): void {
  const appendOutcome = (report: SubagentReport | undefined, notice: string): void => {
    const now = new Date(state.now());
    appendRun(state.place, { ...completionRecord(job, report, now), notice }, now);
  };
  state
    .run(job.ctx, job.options, job.job)
    .then((outcome) => {
      appendOutcome(outcome.report, completionMessage(job.subagent, outcome).message.content);
    })
    .catch((error: unknown) => {
      const built = completionMessage(job.subagent, failureOutcome(error));
      appendOutcome(undefined, built.message.content);
    })
    .finally(() => {
      state.subagents.delete(job.subagent.id);
      // 音は述語（記録の読み直し）が止める。ここでは止めない
    });
}

/** `consult-12` から 12 を取り出す。`consult-` の形でなければ undefined */
function numberOf(subagent: string): number | undefined {
  const found = /^consult-(\d+)$/.exec(subagent);
  return found === null ? undefined : Number(found[1]);
}

/** その session の記録にある最大の番号。`consult-` の形でない行は数えない */
function highestInRecord(place: Place, session: string, now: Date): number {
  const used = readRuns(place, { session, days: KEEP_DAYS, at: now })
    .map((record) => numberOf(record.subagent))
    .filter((value): value is number => value !== undefined);
  return Math.max(0, ...used);
}

/**
 * 次に使うサブエージェントの番号。その session の記録の最大 + 1。
 *
 * 番号を拡張のメモリーだけで数えると reload のたびに 1 に戻り、名前で 1 行にまとめる一覧
 *（`subagents.ts` の `latest`）が、走っている前のサブエージェントを新しいサブエージェントで上書きして見えなくする。
 * だから記録から数える。掃除と同じ幅で読み、長く走る session でも戻らないようにする。
 *
 * 記録に書かれるのはサブエージェントが起きた時なので、同じ runtime で続けて起こすと、2 体目が
 * 1 体目の行を見ない。だから決めた番号を覚えておき、次はその続きから振る。
 */
function nextSubagentId(state: RuntimeState, session: string, now: Date): string {
  const { session: current, next: remembered } = state.number;
  const next = 1 + (current === session ? remembered : highestInRecord(state.place, session, now));
  state.number = { session, next };
  return `consult-${next}`;
}

/** サブエージェントを起こして、すぐ `started: <id>` を返す。完了はメッセージで届く */
function beginRun(input: {
  readonly state: RuntimeState;
  readonly ctx: ConsultContext;
  readonly request: RunRequest;
  readonly deps: WorktreeDeps;
  readonly now: Date;
}): AgentToolResult<Record<string, unknown>> {
  const { state, ctx, request, deps, now } = input;
  const policy = resolveType(loadTypes(EXTENSION_DIR), request.role);
  // 行き先を決める。隔離するロールは worktree が要る（暗黙に作らない）。
  const worktree =
    request.worktree === undefined ? undefined : findWorktree(ctx.cwd, deps, request.worktree);
  if (request.worktree !== undefined && worktree === undefined) {
    throw new Error(`consult_run: no such worktree: ${request.worktree}. ${RUN_USAGE}`);
  }
  if (policy.isolated && worktree === undefined) {
    throw new Error(`consult_run: ${policy.name} writes, so it needs a worktree. ${RUN_USAGE}`);
  }
  const token = randomUUID();
  const options: ConsultOptions = { type: policy.name, task: request.task, policy, token };
  // 番号は記録から決める。reload でメモリーが消えても、戻らないように。
  const session = state.sessionNow();
  const subagent: RunningSubagent = {
    id: nextSubagentId(state, session, now),
    type: policy.name,
    task: request.task,
    startedAt: now.getTime(),
    controller: new AbortController(),
  };
  const job: SubagentJob = {
    task: request.task,
    token,
    id: subagent.id,
    signal: subagent.controller.signal,
    ...(worktree === undefined ? {} : { worktree }),
    continueSession: request.continue ?? policy.continueByDefault,
    // 起きたら、まず「走っている」1 行を記録に足す。reload をまたいでも一覧に出るように
    onStarted: (pid) => {
      subagent.pid = pid;
      const startToken =
        state.psRun === undefined ? readStartToken(pid) : readStartToken(pid, state.psRun);
      appendRun(
        state.place,
        {
          session,
          subagent: subagent.id,
          role: policy.name,
          pid,
          started: subagent.startedAt,
          token,
          ...(startToken === undefined ? {} : { startToken }),
          ...(worktree === undefined ? {} : { worktree: worktree.id }),
        },
        now,
      );
    },
  };
  state.subagents.set(subagent.id, subagent);
  runInBackground(state, { ctx, options, job, subagent, session });
  const running = [...state.subagents.values()].map(describeSubagent).join('\n');
  return result(`started: ${subagent.id}\n\nrunning now:\n${running}`, {
    action: 'run',
    id: subagent.id,
    type: policy.name,
    ...(worktree === undefined ? {} : { worktree: worktree.id }),
  });
}

export interface ConsultRuntime {
  readonly subagents: ReadonlyMap<string, RunningSubagent>;
  run(...args: RunExecuteArgs): Promise<AgentToolResult<Record<string, unknown>>>;
  control(action: ControlAction, session: string): ControlOutcome;
  commands: {
    status(args: string, ctx: CommandContext): Promise<void>;
    cancel(args: string, ctx: CommandContext): Promise<void>;
    sound(args: string, ctx: CommandContext): Promise<void>;
  };
}

/** `/consult-sound` に出す 1 行。いま音が鳴るかと、切り替え方を示す */
function soundStatus(): string {
  return `consult sound is ${isSoundEnabled() ? 'on' : 'off'}. /consult-sound on|off`;
}

/**
 * 拡張の入口が 1 つだけ作る。道具とスラッシュコマンドは同じ subagents を共有する。
 * テストは `pi` と `run` を差し替えて、サブエージェントを起こさずに確かめられる。`launch` は必須で、起動を使わない偽物（触れたら投げるもの）を渡す。
 */
export function createRuntime(input: RuntimeInput): ConsultRuntime {
  const { pi, place, deps, run, now, sessionNow = () => '', check, psRun } = input;
  const controlAt = (action: ControlAction, session: string): ControlOutcome => {
    const at = new Date(state.now());
    return controlSubagent({
      action,
      subagents: state.subagents,
      place: state.place,
      session,
      now: at,
      check,
    });
  };
  const state: RuntimeState = {
    pi,
    place,
    run,
    subagents: new Map(),
    number: { session: '', next: 0 },
    sessionNow,
    now,
    ...(check === undefined ? {} : { check }),
    ...(psRun === undefined ? {} : { psRun }),
  };
  return {
    subagents: state.subagents,
    run: async (...args: RunExecuteArgs) => {
      const [, params, , , ctx] = args;
      return beginRun({
        state,
        ctx,
        request: parseRunRequest(params),
        deps,
        now: new Date(state.now()),
      });
    },
    control: controlAt,
    commands: {
      status: async (_args, ctx) => {
        const at = new Date(state.now());
        const records = readRuns(state.place, { session: state.sessionNow(), at });
        ctx.ui.notify(listText(records, at.getTime(), state.check, 'running'), 'info');
      },
      cancel: async (args, ctx) => {
        const id = args.trim();
        if (id === '') {
          ctx.ui.notify(
            'consult_subagents: /consult-cancel needs an id. Usage: /consult-cancel <id>',
            'error',
          );
          return;
        }
        const outcome = controlAt({ action: 'cancel', id }, state.sessionNow());
        ctx.ui.notify(outcome.text, outcome.details.cancelled === true ? 'info' : 'error');
      },
      sound: async (args, ctx) => {
        const verb = args.trim().toLowerCase();
        if (verb !== '' && verb !== 'on' && verb !== 'off') {
          ctx.ui.notify('consult sound: usage /consult-sound on|off', 'error');
          return;
        }
        if (verb !== '') {
          setSoundEnabled(verb === 'on');
        }
        ctx.ui.notify(soundStatus(), 'info');
      },
    },
  };
}
