/**
 * assistant 拡張の入口。
 *
 * 道具を 1 つ登録する。役割（ロール）は毎回 `.pi/config/assistant.json` から読み、pi が公開しているツール名と
 * 突き合わせる。子の起動・停止・git・依存の導入は、この入口で本物の実装を配線する。
 *
 * 親セッションの開始時は、自分の場所のロックを取ってから、このリポジトリの一時データのうち、
 * 生きている親が持っていないものを片付ける。終了時は子を止めてから、自分の場所を消す。
 * `/reload` では、同じ親セッションが続くので消さない。
 */

import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ToolDefinition } from '@earendil-works/pi-coding-agent';
import type { TSchema } from 'typebox';
import { createGit } from '../../../tooling/git/index.ts';
import { takesPath } from './policy/access.ts';
import { configDirOf, loadRoles } from './policy/types.ts';
import { aliveByKill, writeLock } from './run/lock.ts';
import { ensurePlace, placeFor, projectKey, rootFor, type Place } from './run/place.ts';
import { killProcessGroup, spawnChild } from './run/proc.ts';
import { runInstall } from './run/preparation.ts';
import { removePlace, sweepPlaces } from './run/sweep.ts';
import { topLevel } from './run/worktree.ts';
import {
  createAssistant,
  type AssistantDetails,
  type AssistantInput,
  type AssistantTool,
} from './tool/assistant.ts';
import { PARAMETERS } from './tool/request.ts';
import { renderCall, renderResult, type AssistantRenderState } from './view/render.ts';

export { createAssistant } from './tool/assistant.ts';

/** 設定を置く `.pi/config` の場所。読み込まれた実装の位置を基準にする */
const CONFIG_DIR = configDirOf(dirname(fileURLToPath(import.meta.url)));

/** 既定の入口が pi に求める窓口。ExtensionAPI のうち、入口が使う部分だけを持つ */
export interface AssistantExtensionApi {
  readonly on: (
    event: 'session_start' | 'session_shutdown',
    handler: (event: { readonly reason: string }, ctx: SessionContext) => unknown,
  ) => void;
  readonly registerTool: (tool: unknown) => void;
  readonly getAllTools: () => readonly { readonly name: string; readonly parameters: unknown }[];
}

/** 入力をパスに取らない道具の名前。pi に登録された定義から決める */
export function pathlessOf(
  tools: readonly { readonly name: string; readonly parameters: unknown }[],
): ReadonlySet<string> {
  return new Set(tools.filter((tool) => !takesPath(tool.parameters)).map((tool) => tool.name));
}

/** `session_start` が渡す文脈のうち、ここが見る所 */
export interface SessionContext {
  readonly cwd: string;
  readonly sessionManager: { readonly getSessionId: () => string };
}

/** 拡張が pi に求めるもの。テストは偽物を渡す */
export interface PiPort {
  readonly onSessionStart: (
    handler: (event: { readonly reason: string }, ctx: SessionContext) => void,
  ) => void;
  readonly onSessionShutdown: (
    handler: (event: { readonly reason: string }) => Promise<void> | void,
  ) => void;
  readonly registerTool: <TParams extends TSchema, TDetails, TState>(
    tool: ToolDefinition<TParams, TDetails, TState>,
  ) => void;
}

/** 配線に要る材料。セッションの id は開始が決めるので、`session` は持たない */
export interface WireInput extends Omit<AssistantInput, 'session'> {
  readonly pid: number;
  readonly now: () => number;
  /** pid のプロセスが生きているか */
  readonly alive: (pid: number) => boolean;
}

/** 覚えておくセッションの場所 */
interface SessionState {
  session: string;
  place: Place | undefined;
  repo: string;
}

/** 道具の定義。1 か所で組み立てる */
function assistantTool(
  run: AssistantTool,
): ToolDefinition<typeof PARAMETERS, AssistantDetails, AssistantRenderState> {
  return {
    name: 'assistant',
    label: 'Assistant',
    description:
      'Run subagents in the foreground, with a role each: assistant{tasks:[{role,task} | {continue,task}]}. All tasks run in parallel and the call returns when every one of them ends, with the results in input order. A child reads the files it needs itself, so name them in task. Use continue with an existing subagent name (role-number) to reopen the same conversation; a role that works in a worktree gets it made and installed for you.',
    promptSnippet:
      'Run subagents in parallel with a role (research / review / proofreader / trial)',
    promptGuidelines: [
      'Use assistant when a piece of work is better done by a subagent with its own role: research, review, proofreading or a trial.',
      'One call carries every task; they run in parallel and the results come back in input order.',
      'Use continue with a subagent name from an earlier call to carry on the same conversation.',
    ],
    parameters: PARAMETERS,
    execute: run,
    renderCall,
    renderResult,
  };
}

/**
 * 拡張を配線する。
 *
 * 道具の実行は、セッションの中断（終了）とツールの中断（`Esc`）の両方に従う。
 * 終了時は、走っている子が止まるのを待ってから場所を消す。
 */
export function wire(port: PiPort, input: WireInput): void {
  const state: SessionState = { session: '', place: undefined, repo: '' };
  const inflight = new Set<Promise<unknown>>();
  let controller: AbortController | undefined;

  /** 片付けの材料。`project` は場所から決まる */
  const sweeping = (repo: string, project: string) => ({
    root: input.root(),
    project,
    repo,
    git: input.ports.git,
    alive: input.alive,
  });

  port.onSessionStart((event, ctx) => {
    const repo = topLevel(input.ports.git, ctx.cwd);
    const place = placeFor(input.root(), projectKey(repo), ctx.sessionManager.getSessionId());
    ensurePlace(place);
    writeLock(place.dir, { pid: input.pid, session: place.session, at: input.now() });
    // `/reload` では同じ親が続くので、自分の場所は消さない
    sweepPlaces({
      ...sweeping(repo, place.project),
      keep: event.reason === 'reload' ? [place.session] : [],
    });
    state.session = place.session;
    state.place = place;
    state.repo = repo;
    controller = new AbortController();
  });

  port.onSessionShutdown(async (event) => {
    if (event.reason === 'reload' || state.place === undefined) {
      return;
    }
    controller?.abort();
    await Promise.allSettled(inflight);
    removePlace({ ...sweeping(state.repo, state.place.project), session: state.session });
    state.place = undefined;
    controller = undefined;
  });

  const run = createAssistant({ ...input, session: () => state.session });

  /** 走っている道具の実行を覚えておく。終了時に待つ */
  const track = <T>(promise: Promise<T>): Promise<T> => {
    inflight.add(promise);
    void promise.then(
      () => inflight.delete(promise),
      () => inflight.delete(promise),
    );
    return promise;
  };

  const execute: AssistantTool = (...args) => {
    const [toolCallId, params, signal, onUpdate, ctx] = args;
    const sessionSignal = controller?.signal;
    const combined =
      sessionSignal === undefined
        ? signal
        : signal === undefined
          ? sessionSignal
          : AbortSignal.any([signal, sessionSignal]);
    return track(run(toolCallId, params, combined, onUpdate, ctx));
  };

  port.registerTool(assistantTool(execute));
}

export default function (pi: AssistantExtensionApi): void {
  wire(
    {
      onSessionStart: (handler) => {
        pi.on('session_start', (event, ctx) => {
          handler({ reason: event.reason }, ctx);
        });
      },
      onSessionShutdown: (handler) => {
        pi.on('session_shutdown', (event) => handler({ reason: event.reason }));
      },
      registerTool: (tool) => {
        pi.registerTool(tool);
      },
    },
    {
      roles: () => loadRoles(CONFIG_DIR, new Set(pi.getAllTools().map((tool) => tool.name))),
      pathless: () => pathlessOf(pi.getAllTools()),
      root: () => rootFor(process.getuid?.()),
      env: process.env,
      pid: process.pid,
      now: Date.now,
      alive: aliveByKill,
      ports: {
        spawn: spawnChild,
        killGroup: killProcessGroup,
        git: createGit(process.env),
        install: runInstall,
      },
    },
  );
}
