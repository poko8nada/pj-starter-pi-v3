/**
 * consult 拡張の入口であり、道具、スラッシュコマンド、完了報告のレンダラーの登録を行う。
 *
 * 走っているサブエージェントの管理は `tool/consult.ts` の `createRuntime` が 1 か所で持つ。一覧は同じ記録と整形（`listText`）から読み、停止は道具の `action` とコマンドが同じ `control` を呼ぶ。
 * 保存場所（`Place`）はここで 1 回だけ決め、runtime に渡す。テストは保存場所を一時ディレクトリに逃がせる。
 */

import { spawn as runSpawn, spawnSync as runSpawnSync } from 'node:child_process';
import { rmSync } from 'node:fs';
import { dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import type { ExtensionAPI, ExtensionContext } from '@earendil-works/pi-coding-agent';
import { createConsult, createRuntime, type ConsultRuntime, type PiFace } from './tool/consult.ts';
import { PARAMETERS as SUBAGENTS_PARAMETERS, createSubagentsTool } from './tool/subagents.ts';
import { PARAMETERS as RUN_PARAMETERS } from './tool/run.ts';
import { SOUND_INTERVAL_MS, playSound } from './tool/sound.ts';
import { appendDelivered, pendingReports, pruneCursors } from './run/delivery.ts';
import {
  closeOrphans,
  KEEP_DAYS,
  runningRuns,
  type CheckRecord,
  type RunRecord,
} from './run/log.ts';
import { oldFiles, placeFor, type Place } from './run/place.ts';
import { CONSULT_ROOT, cleanWorktrees, topLevel, type WorktreeDeps } from './run/worktree.ts';
import { PARAMETERS as WORKTREE_PARAMETERS, createWorktreeTool } from './tool/worktree.ts';
import { PARAMETERS as COMMIT_PARAMETERS, createCommitTool } from './tool/commit.ts';
import { git as runGit, gitEnv } from '../../../lib/git-env.mjs';
import type { GitOutput, LaunchPorts, Spawn, SpawnSync } from './run/run.ts';
import { loadTypes } from './policy/types.ts';
import { countRoles, showRunning, type WidgetUI } from './view/widget.ts';
import { registerNotice } from './view/notice.ts';

/** いまの pi のセッション id である。`session_start` で読み直す（照合に使うだけ） */
let session = '';

/** 拡張のルート。`types.json` はここに置く */
const EXTENSION_DIR = dirname(fileURLToPath(import.meta.url));

/** cwd から保存場所を決める。頂点が取れなければ cwd 自身に落とす（読み込みで例外を投げない） */
function placeOf(cwd: string, deps: WorktreeDeps): Place {
  let toplevel: string;
  try {
    toplevel = topLevel(cwd, deps);
  } catch {
    toplevel = cwd;
  }
  return placeFor(deps.root, toplevel);
}

/** session_start の文脈からセッション id を読む。取れなければ今のままにする */
function readSession(ctx: ExtensionContext): string {
  const id = ctx.sessionManager.getSessionId();
  return id === '' ? session : id;
}

/** 渡す通知の details を作る。記録の欄から組み直す（完了のメッセージと同じ形） */
function noticeDetails(record: RunRecord): Record<string, unknown> {
  return {
    id: record.subagent,
    type: record.role,
    ...(record.worktree === undefined ? {} : { worktree: record.worktree }),
    ...(record.state === undefined ? {} : { state: record.state }),
    ...(record.files === undefined ? {} : { files: [...record.files] }),
    ...(record.turns === undefined ? {} : { turns: record.turns }),
    ...(record.spend === undefined ? {} : { spend: record.spend }),
    ...(record.reason === undefined ? {} : { reason: record.reason }),
  };
}

/** tick に渡す窓口。保存場所、いまのセッション、完了を渡す pi、表示の窓口を持つ */
export interface TickPort {
  readonly pi: PiFace;
  readonly place: Place;
  readonly sessionNow: () => string;
  readonly now: () => Date;
  readonly check?: CheckRecord;
  /** 表示の窓口。tick が 5 秒ごとにウィジェットをセットし直す */
  readonly ui: WidgetUI;
}

/** tick に渡す窓口を組み立てる。時計は呼ぶたびに読み直す */
export function tickPortFor(
  pi: PiFace,
  place: Place,
  sessionNow: () => string,
  ui: WidgetUI,
): TickPort {
  return { pi, place, sessionNow, now: () => new Date(), ui };
}

/**
 * まだ渡していない完了を 1 件ずつ渡す。渡した数を返す。
 *
 * 記録には、渡した完了ごとに「渡し済み」の行を 1 行足す。
 * 例外が出たら、その完了の行は足さない。次の tick が送り直す。
 */
export function flushPending(port: TickPort, now: Date): number {
  const current = port.sessionNow();
  if (current === '') {
    return 0;
  }
  let count = 0;
  for (const record of pendingReports(port.place, { session: current, days: KEEP_DAYS, at: now })) {
    port.pi.sendMessage(
      {
        customType: 'consult',
        content: record.notice ?? '',
        display: true,
        details: noticeDetails(record),
      },
      { triggerTurn: true, deliverAs: 'followUp' },
    );
    appendDelivered(port.place, record, now);
    count += 1;
  }
  return count;
}

let tickTimer: ReturnType<typeof setInterval> | undefined;

/** 表示に並べる役割の順序。`types.json` の並びを読み込み、失敗時は空の配列を返す */
export function roleOrder(dir = EXTENSION_DIR): readonly string[] {
  try {
    return loadTypes(dir).map((type) => type.name);
  } catch {
    return [];
  }
}

/** いまの session の稼働表示を 1 回セットする。失敗は握って、呼び出し側を止めない */
export function showRunningOnce(input: {
  readonly ui: WidgetUI;
  readonly place: Place;
  readonly sessionId: string;
  readonly now: Date;
  readonly check?: CheckRecord;
}): void {
  const { ui, place, sessionId, now, check } = input;
  try {
    showRunning(
      ui,
      countRoles(runningRuns(place, { session: sessionId, at: now }, check), roleOrder()),
    );
  } catch {
    // 表示は補助。失敗しても開始を止めない
  }
}

/**
 * 5 秒ごとに、まだ渡していない完了を 1 件ずつ渡す。
 * 走っているサブエージェント、今回渡した完了、まだ渡していない完了のどれかがあれば音を鳴らす。
 * すでに動いていれば何もしない。
 *
 * `flushPending` の失敗は捕まえ、次の tick に任せる。音の判定に失敗しても tick は止めない。
 */
export function startTick(port: TickPort): void {
  if (tickTimer !== undefined) {
    return;
  }
  tickTimer = setInterval(() => {
    const now = port.now();
    let delivered = 0;
    try {
      delivered = flushPending(port, now);
    } catch {
      // 次の tick に任せる。記録を足していないので、同じ完了をもう一度渡す
    }
    try {
      const current = port.sessionNow();
      if (current === '') {
        return;
      }
      const running = runningRuns(port.place, { session: current, at: now }, port.check);
      const pending =
        pendingReports(port.place, { session: current, days: KEEP_DAYS, at: now }).length > 0;
      if (running.length > 0 || delivered > 0 || pending) {
        playSound();
      }
      try {
        showRunning(port.ui, countRoles(running, roleOrder()));
      } catch {
        // 表示の更新で落ちても、実行と音と完了報告は止めない
      }
    } catch {
      // 音の判定で落ちても tick は止めない
    }
  }, SOUND_INTERVAL_MS);
}

/** tick のタイマーを止める。なければ何もしない */
export function stopTick(): void {
  if (tickTimer === undefined) {
    return;
  }
  clearInterval(tickTimer);
  tickTimer = undefined;
}

/**
 * 前のセッション（reload の前）のサブエージェントがまだ走っていれば、そのことを知らせる。
 *
 * いまの session の走っているサブエージェントだけを見る（別の session のサブエージェントの報告はここには来ないので、
 * 待たせない）。
 */
function announceRunningSubagents(input: {
  readonly place: Place;
  readonly announced: string;
  readonly ctx: ExtensionContext;
  readonly now: Date;
  readonly check?: CheckRecord;
}): void {
  const { place, announced, ctx, now, check } = input;
  if (runningRuns(place, { session: announced, at: now }, check).length === 0) {
    return;
  }
  const count = runningRuns(place, { session: announced, at: now }, check).length;
  ctx.ui.notify(
    `consult: ${count} subagent(s) are still running from an earlier session (see consult_subagents)`,
    'info',
  );
}

/** 人が使う入口である。サブエージェントの一覧と停止、音の切り替えを受け付ける */
function registerCommands(pi: ExtensionAPI, consult: ConsultRuntime): void {
  pi.registerCommand('consult-status', {
    description: 'List the running consult subagents of this session',
    handler: (args, ctx) => consult.commands.status(args, ctx),
  });
  pi.registerCommand('consult-cancel', {
    description: 'Stop a running consult subagent (usage: /consult-cancel <id>)',
    handler: (args, ctx) => consult.commands.cancel(args, ctx),
  });
  pi.registerCommand('consult-sound', {
    description: 'Turn the consult sound on or off (usage: /consult-sound on|off)',
    handler: (args, ctx) => consult.commands.sound(args, ctx),
  });
}

/**
 * 起動の掃除を行う。古い記録のファイルと、ゴーストの登録・取り込み済みの孤児のブランチを、知らせずに 1 回片付ける。
 *
 * 失敗は握って続ける（開始を止めない）。
 */
function sweep(place: Place, cwd: string, deps: WorktreeDeps, now: Date): void {
  try {
    for (const file of oldFiles(place, now, KEEP_DAYS)) {
      rmSync(file, { force: true });
    }
  } catch (error) {
    void error;
  }
  try {
    cleanWorktrees(cwd, deps);
  } catch (error) {
    void error;
  }
}

/** 終わりのない開始行を閉じる。失敗は握って続ける（開始を止めない） */
function closeQuietly(place: Place, current: string, now: Date): void {
  try {
    closeOrphans({ place, session: current, now });
  } catch {
    // 閉じ損ねても開始は止めない。走っていないものは次の判定で止まる
  }
}

/** consult_run の道具を登録する。サブエージェントを始めた直後に、表示をセットし直す */
function registerRunTool(pi: ExtensionAPI, consult: ConsultRuntime, place: Place): void {
  pi.registerTool({
    name: 'consult_run',
    label: 'Consult run',
    description:
      'Run one subagent pi in the background, with a role and a place: consult_run{role, task, worktree?, continue?}. One call starts exactly one subagent; call it again for another. The subagent reads the files it needs itself, so name them in task. An isolated role needs a worktree (consult_worktree); one that is not runs in the base when worktree is omitted. continue reopens the same conversation in that worktree. Returns started: <id> at once; the result arrives later as a message. No need to sleep while waiting; the response wake you.',
    promptSnippet:
      'Run one background subagent pi with a role (research / review / proofreader / trial / code) and a place',
    promptGuidelines: [
      'Use consult_run when a question or a piece of work is better done without this conversation in view: a review, a second opinion, or a role you were not given.',
      'One call is one subagent. For several, call it several times; it is background work, so do not wait.',
      'Pass the unit id in worktree for a role that writes; make the worktree first with consult_worktree.',
      'The policy (models, tools, isolated, paths, bash, continueByDefault, limits, role) lives in .pi/extensions/consult/types.json; the caller cannot override it.',
    ],
    parameters: RUN_PARAMETERS,
    execute: (...args) => {
      const started = consult.run(...args);
      const [, , , , ctx] = args;
      showRunningOnce({ ui: ctx.ui, place, sessionId: session, now: new Date() });
      return started;
    },
  });
}

/** 入口で読んだ環境から、保存場所の解決に使う材料を組み立てる */
function buildDeps(
  env: Readonly<NodeJS.ProcessEnv>,
  git: (cwd: string, args: readonly string[], env: Readonly<NodeJS.ProcessEnv>) => GitOutput,
): WorktreeDeps {
  return {
    git: (cwd, args) => git(cwd, args, env),
    root: env.CONSULT_ROOT ?? CONSULT_ROOT,
  };
}

/** 入口で読んだ材料から、起動経路が外から受け取るものを組み立てる */
function buildLaunch(
  env: Readonly<NodeJS.ProcessEnv>,
  spawn: Spawn,
  spawnSync: SpawnSync,
  now: () => number,
): LaunchPorts {
  return { spawn, spawnSync, env: gitEnv(env), now };
}

/** 入口が起動時に読む材料 */
export interface Wiring {
  readonly deps: WorktreeDeps;
  readonly launch: LaunchPorts;
  readonly place: Place;
}

/** 配線を組み立てる入力。`env` には起動時の環境を渡す */
export interface WiringInput {
  readonly env: Readonly<NodeJS.ProcessEnv>;
  readonly cwd: string;
  readonly git: (
    cwd: string,
    args: readonly string[],
    env: Readonly<NodeJS.ProcessEnv>,
  ) => GitOutput;
  readonly spawn: Spawn;
  readonly spawnSync: SpawnSync;
  readonly now: () => number;
}

/**
 * 起動時の env と cwd から、deps・launch・place を 1 回だけ組み立てる。
 *
 * launch.env には起動時の env の写しが入る。起動後に process.env が変わっても伝わらない。
 */
export function buildWiring(input: WiringInput): Wiring {
  const { env, cwd, git, spawn, spawnSync, now } = input;
  const deps = buildDeps(env, git);
  return { deps, launch: buildLaunch(env, spawn, spawnSync, now), place: placeOf(cwd, deps) };
}

/** session が始まったときの入口の仕事。前の実行を閉じ、知らせ、表示し、渡し、掃除して tick を始める */
function onSessionStart(
  pi: ExtensionAPI,
  ctx: ExtensionContext,
  place: Place,
  deps: WorktreeDeps,
): void {
  session = readSession(ctx);
  const now = new Date();
  const port = tickPortFor(pi, place, () => session, ctx.ui);
  closeQuietly(place, session, now);
  announceRunningSubagents({ place, announced: session, ctx, now });
  showRunningOnce({ ui: ctx.ui, place, sessionId: session, now });
  sweep(place, ctx.cwd, deps, now);
  flushPending(port, now);
  pruneCursors(place, now, KEEP_DAYS);
  startTick(port);
}

export default function (pi: ExtensionAPI) {
  const { deps, launch, place } = buildWiring({
    env: process.env,
    cwd: process.cwd(),
    git: runGit,
    spawn: runSpawn,
    spawnSync: runSpawnSync,
    now: Date.now,
  });
  const run = createConsult(deps, launch);
  const consult = createRuntime({
    pi,
    place,
    deps,
    launch,
    run,
    sessionNow: () => session,
    now: Date.now,
  });

  // 完了報告は折りたたみ時に1行で表示し、ホストで設定したキーまたはクリックで本文を開ける
  registerNotice(pi);

  // reload をまたいだサブエージェントがまだ走っていれば知らせ、tick で記録を読み直す
  pi.on('session_start', (_event, ctx) => {
    onSessionStart(pi, ctx, place, deps);
  });

  registerRunTool(pi, consult, place);

  pi.registerTool({
    name: 'consult_subagents',
    label: 'Consult subagents',
    description:
      'Show the subagents of this session, and stop one: consult_subagents{action: list|cancel, id?}. Rows carry id, role, worktree, elapsed, turns and spend. The list comes from a record on disk, so it still shows subagents this session started (even ones from before a reload). cancel stops a running subagent of this session, including one a previous instance started (by process id); a subagent from another session is named in the reply and left alone.',
    promptSnippet: 'List the consult subagents (and stop one) — works across reloads',
    promptGuidelines: [
      'Use consult_subagents to see what is still running before you wait or act: one call lists this session’s subagents, including ones from before a reload.',
      'Use action: cancel with the id to stop one; a subagent started by another session cannot be stopped, and says so.',
    ],
    parameters: SUBAGENTS_PARAMETERS,
    execute: createSubagentsTool({
      place,
      sessionNow: () => session,
      now: Date.now,
      control: (action, subagentSession) => consult.control(action, subagentSession),
    }),
  });

  pi.registerTool({
    name: 'consult_worktree',
    label: 'Consult worktree',
    description:
      "Work with the unit worktrees: 'new' makes one (branch consult/<unit>, under /tmp/pi-consult), 'list' shows them with their state, 'remove' deletes one and takes its merged branch (an unmerged one is kept), refusing while a subagent runs in it. A worktree stays until it is removed.",
    promptSnippet: 'Make, list or remove a unit worktree (it stays until removed)',
    promptGuidelines: [
      'Use consult_worktree with action: "new" and a unit id before starting a subagent that writes: the subagent runs in that worktree.',
      'Use action: "remove" only when the work is taken or dropped: the worktree is the record of what the subagent did.',
    ],
    parameters: WORKTREE_PARAMETERS,
    execute: createWorktreeTool({ place, deps, now: () => new Date() }),
  });

  registerCommands(pi, consult);

  // reload / セッションの差し替えで古いインスタンスが残っても、始めたタイマーが鳴り続けないように閉じる
  pi.on('session_shutdown', () => {
    stopTick();
  });

  pi.registerTool({
    name: 'consult_commit',
    label: 'Consult commit',
    description:
      "Commit the work a subagent left in its worktree, on that worktree's branch: consult_commit{worktree}. The message is made here (consult(<unit>): the subagent's work), so the log stays countable. Returns committed: <hash>, rejected: <hook output> (the work is left in place), or no change. Merging into your branch is a plain git command, run by you.",
    promptSnippet: "Commit a subagent's work in its worktree (by unit id)",
    promptGuidelines: [
      'Use consult_commit when a subagent that writes has finished and you have judged its work: one call commits the whole worktree.',
      'You never need the tmp path; the tool finds the worktree from the unit id.',
      'A rejected commit leaves the work in place; read the output, fix it, and call again, or discard the worktree with consult_worktree.',
      'Take the commit into your branch yourself with git merge --no-ff <branch>; consult does not merge.',
    ],
    parameters: COMMIT_PARAMETERS,
    execute: createCommitTool(deps),
  });
}
