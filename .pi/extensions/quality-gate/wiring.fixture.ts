/**
 * 品質ゲートの配線を動かすための fixture である。
 *
 * `wiringSetup()` は、一時ディレクトリ、実ファイルを作る関数、偽の `pi`、偽の `ctx` を返す。
 * 一時ディレクトリの実ファイルを使うのは、フィンガープリントが stat を見るためである。
 * `git status` がいつ何を答えるかをテストが決め、ターンをまたいだ比較を再現する。
 * `pnpm` と `git` は起動しない。偽の `exec` の command と args、偽の `git` の args を記録し、戻り値はテストが決める。
 *
 * この fixture はテストの中だけで使う。テストの外で読むと、`test/temp-dir.fixture.ts` の `afterEach` が
 * `vitest` の外では使えないため、読み込みの時点でエラーになる。hang はしない。
 */

import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
  /** 一時ディレクトリの絶対パスである。`git status` はここからの相対パスで答える。 */
  readonly dir: string;
  /** 実ファイルを作り、絶対パスを返す。 */
  readonly file: (name: string) => string;
  /** `git status` が答えるパスを決める。 */
  readonly setStatus: (paths: readonly string[]) => void;
  /** git を答えられなくする。引数を渡すとその取得だけを失敗させる。 */
  readonly breakGit: (part?: 'status' | 'root') => void;
  /** スクリプトごとの結果を決める。 */
  readonly setScript: (script: string, result: ScriptResult) => void;
  readonly calls: readonly ExecCall[];
  /** pnpm で実行したスクリプトの名前を呼んだ順に返す。 */
  readonly scripts: () => string[];
  readonly notified: { readonly message: string; readonly type: string | undefined }[];
  /** `sendMessage` で送った修正依頼である。 */
  readonly sent: readonly SentFollowUp[];
}

/** `exec` の戻り値を作る。 */
function execResult(code: number, stdout = '', stderr = ''): ExecResult {
  return { code, stdout, stderr, killed: false, truncated: false };
}

export function wiringSetup(): WiringSetup {
  const dir = tempDir();
  const calls: ExecCall[] = [];
  const notified: { message: string; type: string | undefined }[] = [];
  const sent: SentFollowUp[] = [];
  const overrides = new Map<string, ScriptResult>();
  let status = '';
  let broken: 'all' | 'status' | 'root' | undefined;

  const git: GatePort['git'] = (_cwd, args) => {
    calls.push({ command: 'git', args });
    if (
      broken === 'all' ||
      (broken === 'status' && args.includes('status')) ||
      (broken === 'root' && args.includes('rev-parse'))
    ) {
      return Promise.resolve({ status: 1, stdout: '', stderr: 'not a git repository' });
    }
    if (args.includes('status')) {
      return Promise.resolve({ status: 0, stdout: status, stderr: '' });
    }
    if (args.includes('rev-parse')) {
      return Promise.resolve({ status: 0, stdout: `${dir}\n`, stderr: '' });
    }
    // check-ignore は「無視されたファイルなし」を返す。
    return Promise.resolve({ status: 1, stdout: '', stderr: '' });
  };

  const pi: GatePort = {
    exec: (command, args) => {
      calls.push({ command, args });
      const result = overrides.get(args[1] ?? '') ?? { code: 0, stdout: '', stderr: '' };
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
      status = paths.map((path) => `?? ${path}\0`).join('');
    },
    breakGit: (part) => {
      broken = part ?? 'all';
    },
    setScript: (script, result) => {
      overrides.set(script, result);
    },
    calls,
    scripts: () =>
      calls.filter((call) => call.command === 'pnpm').map((call) => call.args[1] ?? ''),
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
