// 外部ツールの実行契約と同期実行を担う。
import { spawnSync } from 'node:child_process';

/** 外部ツールの実行結果である。 */
export interface ExecResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
  readonly killed: boolean;
  readonly truncated: boolean;
}

/** 外部ツールを実行する関数である。 */
export type Exec = (
  command: string,
  args: readonly string[],
  options?: { readonly cwd?: string },
) => Promise<ExecResult>;

/** 対象の指定方法である。 */
export type Targets = 'all' | readonly string[];

/** 検査の状態である。 */
export type CheckStatus = 'passed' | 'violated' | 'interrupted';

/** 検査結果である。 */
export type CheckResult =
  | { readonly kind: 'skipped' }
  | { readonly kind: CheckStatus; readonly output: string };

/** 外部ツールを同期で実行し、結果を返す。 */
export function spawnExec(
  command: string,
  args: readonly string[],
  options?: { readonly cwd?: string },
): Promise<ExecResult> {
  const result = spawnSync(command, args, { cwd: options?.cwd, encoding: 'utf8' });
  return Promise.resolve({
    code: result.status ?? 1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? (result.error ? result.error.message : ''),
    killed: result.signal !== null && result.signal !== undefined,
    truncated: false,
  });
}
