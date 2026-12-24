/**
 * 品質ゲートの I/O のテストの前提を組み立てる fixture である。
 *
 * `checksSetup()` は、一時ディレクトリ、その中のファイルを作る関数、偽の `pi` を返す。
 * `fakePi()` と `tsFile()` は、このファイルの中だけで使う。
 * この fixture はテストの中だけで使う。テストの外で読むと読み込みの時点で拒否する。hang はしない。
 */

import { writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import type { ExecPort } from './gate/checks.ts';

interface ExecCall {
  readonly command: string;
  readonly args: readonly string[];
}

export interface ScriptResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  /** 中断されたかどうかである。省略すると中断されていないものとする。 */
  readonly killed?: boolean;
  /** 出力が上限を超えて切り詰められたかどうかである。省略すると切り詰められていないものとする。 */
  readonly truncated?: boolean;
}

interface FakePi {
  readonly pi: ExecPort;
  readonly calls: readonly ExecCall[];
  /** 無視対象として返すパス */
  setIgnored: (paths: readonly string[]) => void;
  /** 無視対象の判定を失敗させる */
  setIgnoreFailure: () => void;
  /** 外部ツールごとの結果を決める */
  setScriptResult: (script: string, result: ScriptResult) => void;
  /** すべての外部ツールの結果をまとめて決める */
  setAllTools: (result: ScriptResult) => void;
}

/** 実行コマンドと引数から論理的な検査名を返す。 */
export function toolName(command: string, args: readonly string[]): string {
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

/** exec と Git の操作を記録するだけの偽である。外部ツールと git は起動しない。 */
function fakePi(): FakePi {
  const calls: ExecCall[] = [];
  let ignored: readonly string[] = [];
  let ignoreFailed = false;
  let defaultPnpm: ScriptResult = { code: 0, stdout: '', stderr: '' };
  const overrides = new Map<string, ScriptResult>();
  const pi: ExecPort = {
    exec: (command, args) => {
      calls.push({ command, args });
      const script = toolName(command, args);
      const result = overrides.get(script) ?? defaultPnpm;
      return Promise.resolve({
        ...result,
        killed: result.killed ?? false,
        truncated: result.truncated ?? false,
      });
    },
    git: {
      changedFiles: () => Promise.resolve({ kind: 'listed', files: [] }),
      ignoredPaths: (_cwd, paths) => {
        calls.push({ command: 'git', args: ['ignoredPaths', ...paths] });
        if (ignoreFailed) {
          return Promise.resolve({ kind: 'failed', reason: 'not a git repository' });
        }
        return Promise.resolve({ kind: 'checked', ignored });
      },
    },
  };
  return {
    pi,
    calls,
    setIgnored: (paths) => {
      ignored = paths;
    },
    setIgnoreFailure: () => {
      ignoreFailed = true;
    },
    setScriptResult: (script, result) => {
      overrides.set(script, result);
    },
    setAllTools: (result) => {
      defaultPnpm = result;
    },
  };
}

/** 1 つの ts ファイルを作り、絶対パスを返す。 */
function tsFile(dir: string, name: string): string {
  const file = join(dir, name);
  writeFileSync(file, 'x\n');
  return file;
}

export interface ChecksSetup {
  readonly dir: string;
  readonly tsFile: (name: string) => string;
  readonly fake: FakePi;
}

export function checksSetup(): ChecksSetup {
  const dir = tempDir();
  writeFileSync(join(dir, 'tsconfig.json'), '{}\n');
  return {
    dir,
    tsFile: (name) => tsFile(dir, name),
    fake: fakePi(),
  };
}
