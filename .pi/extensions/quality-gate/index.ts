import { resolve } from 'node:path';
import type {
  AgentActivityOutcome,
  BoundaryResult,
  ExtensionAPI,
  ExtensionContext,
  InputSource,
  SessionBoundaryDraft,
} from '@earendil-works/pi-coding-agent';
import { createGit } from '../../../tooling/git/index.ts';
import { runChecks, runEarlyChecks, toRelative } from './gate/checks.ts';
import type { ExecPort } from './gate/checks.ts';
import type { CheckRun } from './gate/report.ts';
import { buildCouldNotRunMessage, buildEarlyMessage, buildGateMessage } from './gate/report.ts';
import { snapshot, turnTargets } from './gate/targets.ts';

/**
 * 1 ターンで自動チェックをやり直せる回数の上限である。
 * 無限ループを避けるため、超えたらユーザーに報告して打ち切る。
 */
const MAX_ATTEMPTS = 3;

/** メッセージ内で使う識別子である。 */
const GATE_CUSTOM_TYPE = 'quality-gate';

/** チェック対象にする編集系ツールである。 */
const MUTATING_TOOLS = new Set(['edit', 'write']);

/** 検査と報告に使う Pi の窓口である。配線が使うものだけで足りる。 */
export interface GatePort extends ExecPort {
  readonly sendMessage: ExtensionAPI['sendMessage'];
}

/** 作業の場所と通知に使う context である。配線が使うものだけで足りる。 */
export interface GateCtx {
  readonly cwd: string;
  readonly hasUI: boolean;
  readonly ui: { readonly notify: ExtensionContext['ui']['notify'] };
}

/** `turn_end` が早期検査に渡す材料である。 */
export interface TurnEndInput {
  readonly outcome: AgentActivityOutcome;
  readonly entries: readonly SessionBoundaryDraft[];
}

/** `agent_end` から、中断されたかを判断する材料である。 */
export interface AgentEndInput {
  readonly messages: readonly unknown[];
}

/** `tool_result` から変更パスを拾う材料である。 */
export interface ToolResultInput {
  readonly toolName: string;
  readonly isError: boolean;
  readonly input: Record<string, unknown>;
}

/** イベントごとの処理である。テストはこれを直接呼ぶ。 */
export interface GateWiring {
  readonly onSessionStart: () => void;
  readonly onInput: (source: InputSource) => void;
  readonly onAgentStart: (ctx: GateCtx) => Promise<void>;
  readonly onToolResult: (event: ToolResultInput, ctx: GateCtx) => void;
  readonly onTurnEnd: (event: TurnEndInput, ctx: GateCtx) => Promise<BoundaryResult | undefined>;
  readonly onAgentEnd: (event: AgentEndInput, ctx: GateCtx) => Promise<void>;
  readonly onAgentSettled: (ctx: GateCtx) => void;
}

/** ターンをまたいで持ち越す状態である。 */
interface GateState {
  /** このランで edit と write が変更したファイルである（絶対パス）。git が使えないときの代替である。 */
  touched: Set<string>;
  /** このターンで edit と write が変更したファイルである（絶対パス）。早期検査の対象にいつも足す。 */
  turnTouched: Set<string>;
  /** ラン開始時点のフィンガープリントである。git が答えられない場合は undefined である。 */
  baseline: Map<string, string> | undefined;
  /** ターン開始時点のフィンガープリントである。git が答えられない場合は undefined である。 */
  turnBaseline: Map<string, string> | undefined;
  /** 自動チェックの連続失敗回数である。 */
  attempts: number;
  /** 直近で通らなかったチェックの名前である。変更のないターンで警告するときに使う。 */
  lastFailed: string[];
  /** 上限まで失敗して打ち切ったかどうかである。ユーザーが話すまで動かさない。 */
  gaveUp: boolean;
  /** 実行中のガードである（agent_end の多重実行を防ぐ）。 */
  running: boolean;
  /** この作業で git が変更を答えられなかったかどうかである。 */
  gitDegraded: boolean;
  /** 検出範囲の制約をすでに知らせたかどうかである。 */
  degradedNotified: boolean;
}

function createState(): GateState {
  return {
    touched: new Set(),
    turnTouched: new Set(),
    baseline: undefined,
    turnBaseline: undefined,
    attempts: 0,
    lastFailed: [],
    gaveUp: false,
    running: false,
    gitDegraded: false,
    degradedNotified: false,
  };
}

/** 連続失敗の記録を消す。 */
function clearFailures(state: GateState): void {
  state.attempts = 0;
  state.lastFailed = [];
}

/** 打ち切り後、ユーザーが新しい用件を出したら再び動かす。 */
function rearm(state: GateState): void {
  clearFailures(state);
  state.gaveUp = false;
  // 新しい用件は新しい作業である。制約の通知もやり直す。
  state.gitDegraded = false;
  state.degradedNotified = false;
}

/** ツール呼び出しから対象ファイルパスを取り出す（edit と write はいずれも path を持つ）。 */
function extractPath(input: Record<string, unknown>): string | undefined {
  const path = input.path;
  return typeof path === 'string' && path !== '' ? path : undefined;
}

/** 例外を 1 行のメッセージに正規化する。 */
function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

/** event.messages の最後の assistant メッセージから stopReason を取り出す。 */
function lastStopReason(event: AgentEndInput): string | undefined {
  for (let index = event.messages.length - 1; index >= 0; index -= 1) {
    const message = event.messages[index];
    if (
      typeof message === 'object' &&
      message !== null &&
      'role' in message &&
      message.role === 'assistant' &&
      'stopReason' in message &&
      typeof message.stopReason === 'string'
    ) {
      return message.stopReason;
    }
  }
  return undefined;
}

/**
 * 途中終了したランではゲートを動かさない。
 * stopReason の error と aborted はモデル側の失敗とユーザーの中断であり、
 * 修正指示を積んでも解決せず、エラーを繰り返すだけになる。
 */
function isInterrupted(event: AgentEndInput): boolean {
  const stopReason = lastStopReason(event);
  return stopReason === 'error' || stopReason === 'aborted';
}

/** 失敗通知に必要な情報をまとめた入力である。 */
interface FailureInput {
  readonly pi: GatePort;
  readonly ctx: GateCtx;
  readonly state: GateState;
  readonly files: readonly string[];
  readonly run: CheckRun;
}

/** 失敗内容を LLM に followUp として渡し、修正ターンを起こす。 */
function reportFailure({ pi, ctx, state, files, run }: FailureInput): void {
  state.attempts += 1;
  const { outcomes, skipped } = run;
  state.lastFailed = outcomes
    .filter((outcome) => outcome.status === 'violated')
    .map((outcome) => outcome.label);
  const isFinalAttempt = state.attempts >= MAX_ATTEMPTS;
  const toRel = (file: string) => toRelative(ctx.cwd, file);

  pi.sendMessage(
    {
      customType: GATE_CUSTOM_TYPE,
      content: buildGateMessage({
        outcomes,
        attempt: state.attempts,
        maxAttempts: MAX_ATTEMPTS,
        relativePaths: files.map(toRel),
        skippedPaths: skipped.map(toRel),
        isFinalAttempt,
      }),
      display: true,
      details: {
        attempt: state.attempts,
        maxAttempts: MAX_ATTEMPTS,
        failed: state.lastFailed,
      },
    },
    { triggerTurn: true, deliverAs: 'followUp' },
  );

  if (isFinalAttempt) {
    if (ctx.hasUI) {
      ctx.ui.notify(
        `quality-gate: still failing after ${MAX_ATTEMPTS} attempts (${state.lastFailed.join(', ')}). Stopping automatic retries.`,
        'error',
      );
    }
    // ここで打ち切る。attempts を消すだけでは、直後のターンで編集されたときに
    // 新しい予算でまた 3 回実行し、上限が上限として働かない。
    clearFailures(state);
    state.gaveUp = true;
  }
}

/** 違反がないまま実行不能だけが残った最終検査を、違反と区別してセッションに報告する。 */
function reportCouldNotRun(
  pi: GatePort,
  ctx: GateCtx,
  files: readonly string[],
  run: CheckRun,
): void {
  const toRel = (file: string) => toRelative(ctx.cwd, file);
  pi.sendMessage(
    {
      customType: GATE_CUSTOM_TYPE,
      content: buildCouldNotRunMessage({
        outcomes: run.outcomes,
        relativePaths: files.map(toRel),
        skippedPaths: run.skipped.map(toRel),
      }),
      display: true,
    },
    { triggerTurn: false },
  );
}

/** チェックを実行し、必要なら修正指示を送る。 */
async function runGate(
  pi: GatePort,
  ctx: GateCtx,
  state: GateState,
  files: readonly string[],
): Promise<void> {
  const run = await runChecks(pi, ctx, files);
  if (run.outcomes.length === 0) {
    // 全検査が対象なしで省略された。合格とも違反とも判断できないため、失敗状態と再試行回数を保つ。
    return;
  }
  if (run.outcomes.every((outcome) => outcome.status === 'passed')) {
    clearFailures(state);
    if (ctx.hasUI) {
      const labels = run.outcomes.map((outcome) => outcome.label).join(', ');
      ctx.ui.notify(`quality-gate: ${labels} passed`, 'info');
    }
    return;
  }

  const violated = run.outcomes.filter((outcome) => outcome.status === 'violated');
  if (violated.length === 0) {
    reportCouldNotRun(pi, ctx, files, run);
    return;
  }
  reportFailure({ pi, ctx, state, files, run });
}

/**
 * そのランの間に変わったファイルを決める。
 * git のフィンガープリントが取れればそれを使い、取れなければ edit と write の記録に切り替わる。
 */
async function resolveTargets(
  pi: GatePort,
  cwd: string,
  state: GateState,
  edited: readonly string[],
): Promise<string[]> {
  // await の前に控える。待っている間に agent_start が来ても取り違えない。
  const before = state.baseline;
  const after = await snapshot(pi.git, cwd);
  // 待っている間に次のランが始まっていたら、そちらの基準を残す（早い方を持つ方が安全である）。
  if (state.baseline === before) {
    state.baseline = after;
  }
  if (after === undefined) {
    state.gitDegraded = true;
  }

  return turnTargets(before, after, edited);
}

/** 失敗が残ったまま変更のないターンが終わったとき、一度だけ告げてループを閉じる。 */
function reportUnresolved(ctx: GateCtx, state: GateState): void {
  if (state.attempts === 0) {
    return;
  }
  if (ctx.hasUI) {
    ctx.ui.notify(
      `quality-gate: ${state.lastFailed.join(', ')} still failing, and this turn changed nothing. Stopping automatic retries.`,
      'error',
    );
  }
  clearFailures(state);
}

/** agent_end での 1 回分の処理である。 */
async function handleAgentEnd(
  pi: GatePort,
  ctx: GateCtx,
  state: GateState,
  event: AgentEndInput,
): Promise<void> {
  if (state.running) {
    return;
  }

  // 記録はここで必ず捨てる。打ち切り中に溜めた分を再開後のターンに持ち越さない。
  const edited = [...state.touched];
  state.touched = new Set();

  // 打ち切り後はユーザーが話すまで動かない。
  if (state.gaveUp) {
    return;
  }

  // ユーザーが止めたランとモデルが失敗したランではゲートを動かさない。
  if (isInterrupted(event)) {
    clearFailures(state);
    return;
  }

  // フィンガープリントの取得も含めて running で覆う（その間に次の agent_end が来ても二重に実行しない）。
  state.running = true;
  try {
    const files = await resolveTargets(pi, ctx.cwd, state, edited);

    // 変更のないターンである。未解決の失敗が残っているなら、黙って見逃さずに一度だけ告げる。
    // エージェントが「直した」と言って何も変えていない場合がここに来る。
    if (files.length === 0) {
      reportUnresolved(ctx, state);
      return;
    }

    await runGate(pi, ctx, state, files);
  } catch (error) {
    if (ctx.hasUI) {
      ctx.ui.notify(`quality-gate: check execution failed: ${errorMessage(error)}`, 'error');
    }
    clearFailures(state);
  } finally {
    state.running = false;
  }
}

/**
 * turn_end での 1 回分の処理である。
 *
 * そのターンに変わったファイルだけを、自動修正なしの lint と型チェックで見る。
 * 違反があれば次のモデル呼び出しに差し込む entries を返し、そのためだけの追加呼び出しは要求しない。
 */
async function handleTurnEnd(
  pi: GatePort,
  ctx: GateCtx,
  state: GateState,
  event: TurnEndInput,
): Promise<BoundaryResult | undefined> {
  const edited = [...state.turnTouched];
  state.turnTouched = new Set();

  // 中断したターンは検査しない。モデルやユーザーが止めたターンの違反を積んでも直せない。
  if (event.outcome !== 'completed') {
    return undefined;
  }

  // await の前に控える。待っている間に次のターンが始まっても取り違えない。
  const before = state.turnBaseline;
  const after = await snapshot(pi.git, ctx.cwd);
  if (state.turnBaseline === before) {
    state.turnBaseline = after;
  }
  if (after === undefined) {
    state.gitDegraded = true;
  }

  const files = turnTargets(before, after, edited);
  if (files.length === 0) {
    // 検査対象の変更がないターンでは、検査を起こさない。
    return undefined;
  }

  const run = await runEarlyChecks(pi, ctx, files);
  const toRel = (file: string) => toRelative(ctx.cwd, file);
  const message = buildEarlyMessage({
    outcomes: run.outcomes,
    relativePaths: files.map(toRel),
    skippedPaths: run.skipped.map(toRel),
  });
  if (message === undefined) {
    return undefined;
  }

  // continue は返さない。ツール結果で自然に続く次のモデル呼び出しが、この entries を受け取る。
  return {
    entries: [
      ...event.entries,
      {
        type: 'custom_message',
        customType: GATE_CUSTOM_TYPE,
        content: message,
        display: true,
      },
    ],
  };
}

/**
 * 作業全体の終了時に、検出範囲の制約を一度だけ知らせる。
 *
 * 検査が無効になったのではなく、git が答えないあいだは edit と write 以外の変更を
 * 見られない、と伝える。最終検査も commit 時のフックも動く。
 */
function handleAgentSettled(ctx: GateCtx, state: GateState): void {
  if (!state.gitDegraded || state.degradedNotified) {
    return;
  }
  state.degradedNotified = true;
  if (ctx.hasUI) {
    ctx.ui.notify(
      'quality-gate: git could not list changes in this work, so early checks only see files changed through edit and write. The final check and the commit hook still run.',
      'warning',
    );
  }
}

/** 配線を組み立てる。状態はこの呼び出しの中だけで持つ。 */
export function createQualityGateWiring(pi: GatePort): GateWiring {
  const state = createState();

  // agent_start が重なったとき、古い snapshot が新しい基準を上書きしないようにする。
  let baselineEpoch = 0;

  return {
    onSessionStart: () => {
      Object.assign(state, createState());
    },

    // ユーザーが新しく入力した時点でリセットする（打ち切りも解く）。
    // 拡張自身の sendMessage は source が extension のためここには来ない。
    onInput: (source) => {
      if (source !== 'extension') {
        rearm(state);
      }
    },

    // 変更の検出は git のフィンガープリントで行う。ランとターンの開始時点を記録しておく。
    onAgentStart: async (ctx) => {
      baselineEpoch += 1;
      const epoch = baselineEpoch;
      const current = await snapshot(pi.git, ctx.cwd);
      if (epoch !== baselineEpoch) {
        return;
      }
      state.baseline = current;
      state.turnBaseline = current;
      if (current === undefined) {
        state.gitDegraded = true;
      }
    },

    // edit と write が触ったパスを記録する。agent_end の messages にはツール入力がないためここで集める。
    // 記録は git の差分にいつも足す（ターンの途中の commit で差分から消えるため）。git が答えられないときは、これだけが対象になる。
    // 相対パスで来るため cwd 基準の絶対パスに直す（existsSync と git は process.cwd() で解決するため）。
    onToolResult: (event, ctx) => {
      if (!MUTATING_TOOLS.has(event.toolName) || event.isError) {
        return;
      }
      const path = extractPath(event.input);
      if (path === undefined) {
        return;
      }
      const absolute = resolve(ctx.cwd, path);
      state.touched.add(absolute);
      state.turnTouched.add(absolute);
    },

    onTurnEnd: (event, ctx) => handleTurnEnd(pi, ctx, state, event),

    // agent_settled から送ると 2 周目で extension の ctx が stale になるため agent_end を使う。
    // この時点の isIdle() は false であり、followUp として積むのが正しい振る舞いである。
    onAgentEnd: (event, ctx) => handleAgentEnd(pi, ctx, state, event),

    onAgentSettled: (ctx) => {
      handleAgentSettled(ctx, state);
    },
  };
}

export default function (pi: ExtensionAPI) {
  const port: GatePort = {
    exec: (command, args, options) =>
      pi.exec(command, [...args], options?.cwd === undefined ? undefined : { cwd: options.cwd }),
    sendMessage: (message, options) => {
      pi.sendMessage(message, options);
    },
    git: createGit(process.env),
  };
  const wiring = createQualityGateWiring(port);

  pi.on('session_start', async () => {
    wiring.onSessionStart();
  });

  pi.on('input', async (event) => {
    wiring.onInput(event.source);
  });

  pi.on('agent_start', async (_event, ctx) => {
    await wiring.onAgentStart(ctx);
  });

  pi.on('tool_result', async (event, ctx) => {
    wiring.onToolResult(event, ctx);
  });

  // ターンの変更分を早期に検査し、違反だけを次のモデル呼び出しに渡す。
  pi.on('turn_end', async (event, ctx) => wiring.onTurnEnd(event, ctx));

  pi.on('agent_end', async (event, ctx) => {
    await wiring.onAgentEnd(event, ctx);
  });

  // 自動継続まで終わったことを知らせる唯一の点である。検出範囲の制約をここで 1 回だけ伝える。
  pi.on('agent_settled', async (_event, ctx) => {
    wiring.onAgentSettled(ctx);
  });
}
