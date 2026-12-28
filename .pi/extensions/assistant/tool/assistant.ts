/**
 * `assistant` ツールの本体。
 *
 * 1 回の呼び出しで、`tasks` の全件を並列に走らせる。1 件ごとに準備（ワークツリーと依存）をしてから
 * 子を起こし、進み具合を `onUpdate` で同じ表示欄に流す。親には全件が終わってから、入力順に
 * 1 つの結果として返す。1 件が失敗しても、ほかの結果は失わない。
 *
 * 中断（`AbortSignal`）は準備中のインストールにも走っている子にも渡す。中断のあとは、
 * まだ始めていない件を始めない。
 */

import { existsSync } from 'node:fs';
import type { AgentToolResult, AgentToolUpdateCallback } from '@earendil-works/pi-coding-agent';
import type { Static } from 'typebox';
import type { Role } from '../policy/types.ts';
import {
  conversationFile,
  highestNumber,
  nameOf,
  placeFor,
  projectKey,
  type Place,
} from '../run/place.ts';
import { stopMessage } from '../run/control.ts';
import { prepare, type InstallRunner } from '../run/preparation.ts';
import { childFailed, type KillGroup, type ProcResult, type Spawn } from '../run/proc.ts';
import { runSubagent } from '../run/subagent.ts';
import { topLevel, type AssistantGit } from '../run/worktree.ts';
import { failureMessage, type PARAMETERS, parseRequest } from './request.ts';

/** 子 1 体の状態。英語のラベルで表示する */
export type TaskState = 'pending' | 'preparing' | 'running' | 'done' | 'failed' | 'aborted';

/** 表示と結果に載せる 1 行 */
export interface TaskRow {
  readonly name: string;
  readonly role: string;
  /** 子に渡した指示。展開したときに見せる */
  readonly task: string;
  readonly state: TaskState;
  /** 直近の作業。`read src/auth.ts` のように短くする */
  readonly activity: string;
  /** 結果の全文、または失敗の理由 */
  readonly text: string;
}

/** ツール結果の詳細。表示はこれを描く */
export interface AssistantDetails {
  readonly tasks: readonly TaskRow[];
}

/** 状態の英語ラベル */
const LABELS: Record<TaskState, string> = {
  pending: 'Pending',
  preparing: 'Preparing',
  running: 'Running',
  done: 'Done',
  failed: 'Failed',
  aborted: 'Aborted',
};

/** 状態の英語ラベル */
export function stateLabel(state: TaskState): string {
  return LABELS[state];
}

/** 実行に要る窓口 */
export interface AssistantPorts {
  readonly spawn: Spawn;
  readonly killGroup: KillGroup;
  readonly git: AssistantGit;
  readonly install: InstallRunner;
}

/** 実行に要る材料 */
export interface AssistantInput {
  /** 毎回読む。設定を変えたら次の呼び出しから効く */
  readonly roles: () => readonly Role[];
  /** 入力をパスに取らない道具の名前。pi の道具定義から決める */
  readonly pathless: () => ReadonlySet<string>;
  /** 親セッションの id */
  readonly session: () => string;
  /** 一時保存先のルート */
  readonly root: () => string;
  /** 子に継ぐ環境 */
  readonly env: NodeJS.ProcessEnv;
  readonly ports: AssistantPorts;
}

/** ツールが使う文脈 */
export interface AssistantContext {
  readonly cwd: string;
}

/** ツールの実行に渡るもの（pi の並び） */
export type AssistantArgs = [
  toolCallId: string,
  params: Static<typeof PARAMETERS>,
  signal: AbortSignal | undefined,
  onUpdate: AgentToolUpdateCallback<AssistantDetails> | undefined,
  ctx: AssistantContext,
];

/** ツールの実行そのもの */
export type AssistantTool = (...args: AssistantArgs) => Promise<AgentToolResult<AssistantDetails>>;

/** 走らせる 1 件 */
interface Job {
  readonly role: Role;
  readonly task: string;
  readonly name: string;
  readonly continued: boolean;
  readonly row: MutableRow;
}

/** 書き換える行。外に出すときは写す */
interface MutableRow {
  name: string;
  role: string;
  task: string;
  state: TaskState;
  activity: string;
  text: string;
}

/** オブジェクトか */
function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** 英語のラベルを付けた 1 件分の塊 */
function blockOf(row: MutableRow): string {
  return `### [${row.name}] ${stateLabel(row.state)}\n\n${row.text === '' ? '(no output)' : row.text}`;
}

/** 終わり方から状態を決める */
export function stateOf(result: ProcResult): TaskState {
  if (result.aborted) {
    return 'aborted';
  }
  if (result.stopped !== undefined || childFailed(result)) {
    return 'failed';
  }
  return 'done';
}

/** 上限停止は理由と途中本文を併記する。それ以外は本文を返し、空のときの理由は呼び出し側の finish が補う */
function outcomeText(result: ProcResult): string {
  const body = result.text.trim();
  if (result.stopped === undefined) {
    return body;
  }
  const reason = stopMessage(result.stopped);
  return body === '' ? reason : `${reason}\n\n${body}`;
}

/** 終わり方の理由。なければ空 */
function reasonOf(result: ProcResult): string {
  if (result.aborted) {
    return 'stopped by the owner';
  }
  if (result.stopped !== undefined) {
    return stopMessage(result.stopped);
  }
  return (
    result.stderr
      .split('\n')
      .find((line) => line.trim() !== '')
      ?.trim() ?? ''
  );
}

/** ツール実行のイベントから、表示する作業を作る */
function activityOf(event: unknown): string | undefined {
  if (!isRecord(event) || event.type !== 'tool_execution_start') {
    return undefined;
  }
  const name = typeof event.toolName === 'string' ? event.toolName : 'tool';
  const args = event.args;
  for (const key of ['path', 'command', 'pattern']) {
    const value = isRecord(args) ? args[key] : undefined;
    if (typeof value === 'string' && value !== '') {
      const short = value.length > 60 ? `${value.slice(0, 60)}…` : value;
      return `${name} ${short}`;
    }
  }
  return name;
}

/**
 * ツールを組み立てる。
 *
 * 走っている子の名前は 1 か所（この関数の閉包）で持ち、継続先が実行中でないかを見る。
 */
export function createAssistant(input: AssistantInput): AssistantTool {
  const running = new Set<string>();
  return async (...args) => {
    const [, params, signal, onUpdate, ctx] = args;
    const roles = input.roles();
    const pathless = input.pathless();
    const repo = topLevel(input.ports.git, ctx.cwd);
    const place = placeFor(input.root(), projectKey(repo), input.session());
    const parsed = parseRequest(params, {
      roles,
      conversationExists: (name) => existsSync(conversationFile(place, name)),
      running: (name) => running.has(name),
    });
    if (!parsed.ok) {
      return {
        content: [{ type: 'text', text: failureMessage(parsed) }],
        details: { tasks: [] },
        isError: true,
      };
    }
    let number = highestNumber(place);
    const jobs: Job[] = parsed.tasks.map((task) => {
      if (task.kind === 'continue') {
        const row: MutableRow = {
          name: task.name,
          role: task.role.name,
          task: task.task,
          state: 'pending',
          activity: '',
          text: '',
        };
        return { role: task.role, task: task.task, name: task.name, continued: true, row };
      }
      number += 1;
      const name = nameOf(task.role.name, number);
      const row: MutableRow = {
        name,
        role: task.role.name,
        task: task.task,
        state: 'pending',
        activity: '',
        text: '',
      };
      return { role: task.role, task: task.task, name, continued: false, row };
    });
    const rows = jobs.map((job) => job.row);
    const publish = (): void => {
      onUpdate?.({
        content: [{ type: 'text', text: summarize(rows) }],
        details: { tasks: rows.map(copyOf) },
      });
    };
    publish();
    await Promise.all(
      jobs.map((job) =>
        runOne({
          job,
          place,
          repo,
          cwd: ctx.cwd,
          signal,
          running,
          ports: input.ports,
          publish,
          env: input.env,
          pathless,
        }),
      ),
    );
    const done = rows.filter((row) => row.state === 'done').length;
    const blocks = rows.map(blockOf).join('\n\n---\n\n');
    const content = [`Assistant  ${done}/${rows.length} done`, '', blocks];
    return {
      content: [{ type: 'text', text: content.join('\n') }],
      details: { tasks: rows.map(copyOf) },
    };
  };
}

/** 外に出す行の写し */
function copyOf(row: MutableRow): TaskRow {
  return {
    name: row.name,
    role: row.role,
    task: row.task,
    state: row.state,
    activity: row.activity,
    text: row.text,
  };
}

/** 表示用の 1 行（進捗の本文） */
function summarize(rows: readonly MutableRow[]): string {
  const done = rows.filter((row) => row.state === 'done').length;
  return `Assistant  ${done}/${rows.length} done`;
}

/** 1 件を準備して走らせる。行を終わらせて公開する */
async function runOne(step: {
  readonly job: Job;
  readonly place: Place;
  readonly repo: string;
  readonly cwd: string;
  readonly signal: AbortSignal | undefined;
  readonly running: Set<string>;
  readonly ports: AssistantPorts;
  readonly publish: () => void;
  readonly env: NodeJS.ProcessEnv;
  readonly pathless: ReadonlySet<string>;
}): Promise<void> {
  const { job, place, repo, cwd, signal, running, ports, publish, env, pathless } = step;
  const { row } = job;
  running.add(job.name);
  try {
    if (signal?.aborted === true) {
      finish(row, { state: 'aborted', text: '', reason: 'stopped by the owner' }, publish);
      return;
    }
    row.state = 'preparing';
    row.activity = job.role.worktree ? 'Preparing · pnpm install' : 'Preparing';
    publish();
    const prepared = await prepare(
      {
        place,
        name: job.name,
        role: job.role,
        cwd,
        repo,
        continued: job.continued,
        signal,
      },
      { git: ports.git, install: ports.install },
    );
    if (prepared.kind !== 'ready') {
      const state: TaskState = prepared.kind === 'aborted' ? 'aborted' : 'failed';
      const reason = prepared.kind === 'failed' ? prepared.reason : 'stopped by the owner';
      finish(row, { state, text: '', reason }, publish);
      return;
    }
    row.state = 'running';
    row.activity = 'Running';
    publish();
    const result = await runSubagent(
      {
        role: job.role,
        name: job.name,
        task: job.task,
        conversation: conversationFile(place, job.name),
        cwd: prepared.cwd,
        isolated: prepared.worktree !== undefined,
        signal,
        env,
        pathless,
        onEvent: (event) => {
          const activity = activityOf(event);
          if (activity !== undefined) {
            row.activity = activity;
            publish();
          }
        },
      },
      { spawn: ports.spawn, killGroup: ports.killGroup },
    );
    finish(
      row,
      { state: stateOf(result), text: outcomeText(result), reason: reasonOf(result) },
      publish,
    );
  } finally {
    running.delete(job.name);
  }
}

/** 行を終わらせて公開する */
function finish(
  row: MutableRow,
  end: { readonly state: TaskState; readonly text: string; readonly reason: string },
  publish: () => void,
): void {
  row.state = end.state;
  row.text = end.text.trim() === '' ? end.reason.trim() : end.text.trim();
  row.activity = '';
  publish();
}
