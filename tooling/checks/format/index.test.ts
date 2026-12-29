import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, linkNodeBin, writeFile } from '../../test-support/file-tree.fixture.ts';
import { runCheckCli, writeToolStub } from '../test-support/cli.fixture.ts';
import type { Exec } from '../tool-exec/index.ts';
import { runFormat } from './index.ts';

const TRUNCATED_EXEC: Exec = () =>
  Promise.resolve({
    code: 0,
    stdout: '',
    stderr: '',
    killed: false,
    truncated: true,
  });

function formatProject(): string {
  const root = fakeRoot();
  linkNodeBin(root, 'oxfmt');
  copyFileSync(join(process.cwd(), '.oxfmtrc.json'), join(root, '.oxfmtrc.json'));
  return root;
}

describe('format CLI', () => {
  it('整形が必要な対象を指定 → 書式検査は書き換えず失敗し、整形で指定対象だけが揃い、再確認は成功する', () => {
    const root = formatProject();
    const target = writeFile(root, 'a.ts', 'const a=1\n');
    const other = writeFile(root, 'b.ts', 'const b=2\n');

    const check = runCheckCli('format', root, ['--check', '--files', 'a.ts']);

    expect(check.status).toBe(1);
    expect(check.stdout).toContain('a.ts');
    expect(readFileSync(target, 'utf8')).toBe('const a=1\n');

    const format = runCheckCli('format', root, ['--files', 'a.ts']);

    expect(format.status).toBe(0);
    expect(readFileSync(target, 'utf8')).toBe('const a = 1;\n');
    expect(readFileSync(other, 'utf8')).toBe('const b=2\n');

    const recheck = runCheckCli('format', root, ['--check', '--files', 'a.ts']);

    expect(recheck.status).toBe(0);
  });

  it.each([
    { name: '削除済みだけ', args: ['--files', 'deleted.ts'] },
    { name: '対象外の拡張子だけ', args: ['--files', 'a.png'] },
  ])('$nameを指定 → 全体を整形せず、未整形のファイルを変更しない', ({ args }) => {
    const root = formatProject();
    const other = writeFile(root, 'other.ts', 'const x=1\n');
    writeFile(root, 'a.png', 'x\n');

    const result = runCheckCli('format', root, args);

    expect(result.status).toBe(0);
    expect(readFileSync(other, 'utf8')).toBe('const x=1\n');
  });

  it('全体指定と空の --files → 空指定は整形せず、全体指定は未整形のファイルを整形する', () => {
    const root = formatProject();
    const file = writeFile(root, 'a.ts', 'const a=1\n');

    const empty = runCheckCli('format', root, ['--files']);

    expect(empty.status).toBe(0);
    expect(readFileSync(file, 'utf8')).toBe('const a=1\n');

    const all = runCheckCli('format', root, []);

    expect(all.status).toBe(0);
    expect(readFileSync(file, 'utf8')).toBe('const a = 1;\n');
  });

  it('未知のオプションを渡す → 全体へ適用せず失敗する', () => {
    const root = formatProject();
    const file = writeFile(root, 'a.ts', 'const a=1\n');

    const result = runCheckCli('format', root, ['--unknown']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: --unknown');
    expect(readFileSync(file, 'utf8')).toBe('const a=1\n');
  });

  it('整形ツールを起動できない → 全体へ適用せず理由を示して失敗する', () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.ts', 'const a=1\n');

    const result = runCheckCli('format', root, ['--files', 'a.ts']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('ENOENT');
    expect(readFileSync(file, 'utf8')).toBe('const a=1\n');
  });

  it('整形ツールが中断される → 成功とせず、ファイルを変更しない', () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.ts', 'const a=1\n');
    writeToolStub(root, 'oxfmt', "process.kill(process.pid, 'SIGTERM');");

    const result = runCheckCli('format', root, ['--files', 'a.ts']);

    expect(result.status).toBe(1);
    expect(readFileSync(file, 'utf8')).toBe('const a=1\n');
  });

  it('外部ツールの出力が切り詰められる → interrupted を返す', async () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.ts', 'const a = 1;\n');

    const result = await runFormat(root, [file], { check: false }, TRUNCATED_EXEC);

    expect(result).toEqual({ kind: 'interrupted', output: '' });
  });
});
