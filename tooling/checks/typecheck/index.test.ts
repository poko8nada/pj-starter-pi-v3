/**
 * `tooling/checks/typecheck/index.ts` の指定ファイル検査と一時設定の後始末を試す。
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../test/scripts.fixture.ts';
import { stubTsc } from '../../../test/tsc.fixture.ts';
import { runTypecheck, type Exec } from './index.ts';

const TYPECHECK_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'typecheck', 'index.ts');
const MULTILINE_EXEC: Exec = () =>
  Promise.resolve({
    code: 0,
    stdout: 'out1\nout2\n',
    stderr: 'err\n',
    killed: false,
    truncated: false,
  });

describe('typecheck CLI', () => {
  it('(error) 指定ファイル用の一時設定でtscが失敗する → 後始末の後に元の設定だけが残る', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}\n');
    const file = writeFile(root, 'a.ts', 'export const value = 1;\n');

    const result = spawnSync('node', [TYPECHECK_SCRIPT, '--files', file], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, STUB_FAIL: root },
    });

    expect(result.status).toBe(1);
    expect(readdirSync(root).filter((name) => name.startsWith('.typecheck-staged-'))).toEqual([]);
    expect(readdirSync(root)).toContain('tsconfig.json');
  });

  it('(error) node_modulesの無いルートで実行する → 起動エラーを出してexit 1', () => {
    const root = fakeRoot();
    writeFile(root, 'tsconfig.json', '{}');

    const result = spawnSync('node', [TYPECHECK_SCRIPT], { encoding: 'utf8', cwd: root });

    expect(result.status).toBe(1);
    expect(result.stdout.trim()).toBe('root: failed');
    expect(result.stdout).not.toContain('Stryker');
    expect(result.stderr).toContain('ENOENT');
  });
});

describe('runTypecheck', () => {
  it('(happy) 全体検査でstdoutとstderrを返す → 両方を保持しoutputを改行で結合する', async () => {
    const root = fakeRoot();
    writeFile(root, 'tsconfig.json', '{}');

    const result = await runTypecheck(root, 'all', MULTILINE_EXEC);

    expect(result).toEqual({
      kind: 'passed',
      stdout: 'out1\nout2\nroot: ok',
      stderr: 'err',
      output: 'out1\nout2\nroot: ok\nerr',
    });
  });

  it('(happy) 指定ファイル検査でstdoutとstderrを返す → 両方を保持しoutputを改行で結合する', async () => {
    const root = fakeRoot();
    writeFile(root, 'tsconfig.json', '{}');
    const file = writeFile(root, 'a.ts', 'export const a = 1;\n');

    const result = await runTypecheck(root, [file], MULTILINE_EXEC);

    expect(result).toEqual({
      kind: 'passed',
      stdout: 'out1\nout2',
      stderr: 'err',
      output: 'out1\nout2\nerr',
    });
  });
});
