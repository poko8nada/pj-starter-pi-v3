import { spawnSync } from 'node:child_process';
import { chmodSync } from 'node:fs';
import { join } from 'node:path';
import { writeFile } from '../../test-support/file-tree.fixture.ts';

export interface CheckCliResult {
  readonly status: number;
  readonly stdout: string;
  readonly stderr: string;
}

/** 検査 CLI を子プロセスとして実行し、終了コードと出力を返す。 */
export function runCheckCli(
  name: string,
  root: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv = {},
): CheckCliResult {
  const script = join(process.cwd(), 'tooling', 'checks', name, 'index.ts');
  const result = spawnSync(process.execPath, [script, ...args], {
    encoding: 'utf8',
    cwd: root,
    env: { ...process.env, ...env },
  });
  return {
    status: result.status ?? -1,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
  };
}

/** node_modules/.bin に実行可能な外部ツールのスタブを置く。 */
export function writeToolStub(root: string, tool: string, body: string): string {
  const path = writeFile(
    root,
    join('node_modules', '.bin', tool),
    `#!/usr/bin/env node\n${body}\n`,
  );
  chmodSync(path, 0o755);
  return path;
}
