/**
 * 品質ゲートの配線を動かすための fixture である。
 *
 * `wiringSetup()` は、一時ディレクトリ、実ファイルを作る関数、偽の `pi`、偽の `ctx` を返す。
 * 一時ディレクトリの実ファイルを使うのは、フィンガープリントが stat を見るためである。
 * `git` の変更一覧がいつ何を答えるかをテストが決め、ターンをまたいだ比較を再現する。
 * 外部ツールと `git` は起動しない。偽の `exec` の command と args、偽の `git` の操作を記録し、戻り値はテストが決める。
 *
 * この fixture はテストの中だけで使う。テストの外で読むと、`test/temp-dir.fixture.ts` の `afterEach` が
 * `vitest` の外では使えないため、読み込みの時点でエラーになる。hang はしない。
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import type { ExecResult, SessionBoundaryDraft } from '@earendil-works/pi-coding-agent';
import { tempDir } from '../../../test/temp-dir.fixture.ts';
import {
  createQualityGateWiring,
  type AgentEndInput,
  type GateCtx,
  type GatePort,
  type GateWiring,
  type TurnEndInput,
} from './index.ts';

/** 検査の結果を決めるための値である。 */
interface ScriptResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 1 回の `exec` または `git` 呼び出しである。 */
interface ExecCall {
  readonly command: string;
  readonly args: readonly string[];
}

/** `sendMessage` で送った修正依頼である。 */
interface SentFollowUp {
  readonly content: string;
  /** 修正依頼の試行番号。詳細から読む。なければ undefined */
  readonly attempt: number | undefined;
}

export interface WiringSetup {
  readonly wiring: GateWiring;
  readonly ctx: GateCtx;
  /** 一時ディレクトリの絶対パスである。 */
  readonly dir: string;
  /** 実ファイルを作り、絶対パスを返す。 */
  readonly file: (name: string) => string;
  /** `changedFiles` が返す変更パスを決める（dir 基準の相対パスで指定する）。 */
  readonly setStatus: (paths: readonly string[]) => void;
  /** 変更一覧の取得を失敗させる。 */
  readonly breakGit: () => void;
  /** 外部ツールごとの結果を決める。 */
  readonly setScript: (script: string, result: ScriptResult) => void;
  readonly calls: readonly ExecCall[];
  /** 型検査の一時設定に含まれた対象ファイルである。 */
  readonly typecheckTargets: readonly string[];
  /** 実行した外部ツールの論理名を呼んだ順に返す。 */
  readonly scripts: () => string[];
  readonly notified: { readonly message: string; readonly type: string | undefined }[];
  /** `sendMessage` で送った修正依頼である。 */
  readonly sent: readonly SentFollowUp[];
}

/** `exec` の戻り値を作る。 */
function execResult(code: number, stdout = '', stderr = ''): ExecResult {
  return { code, stdout, stderr, killed: false, truncated: false };
}

/** 実行コマンドと引数から論理的な検査名を返す。 */
function toolName(command: string, args: readonly string[]): string {
  const name = basename(command);
  if (name === 'oxlint') {
    return args.includes('--fix') ? 'lint:fix' : 'lint';
  }
  if (name === 'oxfmt') {
    return args.includes('--check') ? 'format:check' : 'format';
  }
  if (name === 'tsc') {
    return 'typecheck:staged';
  }
  return name;
}

/** 型検査の一時設定から対象ファイルを記録する。 */
function readTypecheckTargets(command: string, args: readonly string[], out: string[]): void {
  if (basename(command) !== 'tsc') {
    return;
  }
  const at = args.indexOf('-p');
  const configPath = at >= 0 ? args[at + 1] : undefined;
  if (configPath === undefined) {
    return;
  }
  const parsed: unknown = JSON.parse(readFileSync(configPath, 'utf8'));
  if (typeof parsed !== 'object' || parsed === null || !('files' in parsed)) {
    return;
  }
  const files = parsed.files;
  if (Array.isArray(files)) {
    out.push(...files.map(String));
  }
}

export function wiringSetup(): WiringSetup {
  const dir = tempDir();
  writeFileSync(join(dir, 'tsconfig.json'), '{}\n');
  const calls: ExecCall[] = [];
  const notified: { message: string; type: string | undefined }[] = [];
  const sent: SentFollowUp[] = [];
  const overrides = new Map<string, ScriptResult>();
  const typecheckTargets: string[] = [];
  let statusPaths: readonly string[] = [];
  let broken = false;

  const git: GatePort['git'] = {
    changedFiles: () => {
      calls.push({ command: 'git', args: ['changedFiles'] });
      if (broken) {
        return Promise.resolve({ kind: 'failed', reason: 'git failed' });
      }
      return Promise.resolve({
        kind: 'listed',
        files: statusPaths.map((path) => join(dir, path)),
      });
    },
    ignoredPaths: (_cwd, paths) => {
      calls.push({ command: 'git', args: ['ignoredPaths', ...paths] });
      return Promise.resolve({ kind: 'checked', ignored: [] });
    },
  };

  const pi: GatePort = {
    exec: (command, args) => {
      calls.push({ command, args });
      readTypecheckTargets(command, args, typecheckTargets);
      const result = overrides.get(toolName(command, args)) ?? { code: 0, stdout: '', stderr: '' };
      return Promise.resolve(execResult(result.code, result.stdout, result.stderr));
    },
    git,
    sendMessage: (message) => {
      if (typeof message.content === 'string') {
        sent.push({ content: message.content, attempt: attemptOf(message.details) });
      }
    },
  };

  const wiring = createQualityGateWiring(pi);
  const ctx: GateCtx = {
    cwd: dir,
    hasUI: true,
    ui: {
      notify: (message, type) => {
        notified.push({ message, type });
      },
    },
  };

  return {
    wiring,
    ctx,
    dir,
    file: (name) => {
      const path = join(dir, name);
      writeFileSync(path, 'x\n');
      return path;
    },
    setStatus: (paths) => {
      statusPaths = paths;
    },
    breakGit: () => {
      broken = true;
    },
    setScript: (script, result) => {
      overrides.set(script, result);
    },
    calls,
    typecheckTargets,
    scripts: () =>
      calls
        .filter((call) => call.command !== 'git')
        .map((call) => toolName(call.command, call.args)),
    notified,
    sent,
  };
}

/** 修正依頼の試行番号。詳細から読む。詳細がなければ undefined */
function attemptOf(details: unknown): number | undefined {
  if (typeof details !== 'object' || details === null || !('attempt' in details)) {
    return undefined;
  }
  return typeof details.attempt === 'number' ? details.attempt : undefined;
}

/** 完了したターンの `turn_end` である。 */
export function turnEnd(entries: readonly SessionBoundaryDraft[] = []): TurnEndInput {
  return { outcome: 'completed', entries };
}

/** モデルが終えた `agent_end` である。中断は `aborted` を渡す */
export function agentEnd(stopReason = 'stop'): AgentEndInput {
  return { messages: [{ role: 'assistant', stopReason }] };
}
