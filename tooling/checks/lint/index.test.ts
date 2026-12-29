import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { fakeRoot, linkNodeBin, writeFile } from '../../test-support/file-tree.fixture.ts';
import { runCheckCli, writeToolStub } from '../test-support/cli.fixture.ts';
import type { Exec } from '../tool-exec/index.ts';
import { runLint } from './index.ts';

const TRUNCATED_EXEC: Exec = () =>
  Promise.resolve({
    code: 0,
    stdout: '',
    stderr: '',
    killed: false,
    truncated: true,
  });

function lintProject(config: Readonly<Record<string, unknown>>): string {
  const root = fakeRoot();
  linkNodeBin(root, 'oxlint');
  writeFile(
    root,
    '.oxlintrc.json',
    `${JSON.stringify({ ignorePatterns: ['node_modules'], ...config }, null, 2)}\n`,
  );
  return root;
}

describe('lint CLI', () => {
  it('警告を含むコードを指定 → 通常検査はファイルを変更せず、警告だけでも失敗する', () => {
    const root = lintProject({ rules: { 'no-unused-vars': 'warn' } });
    const target = writeFile(root, 'warn.ts', 'const unused = 1;\n');

    const result = runCheckCli('lint', root, ['--files', 'warn.ts']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('no-unused-vars');
    expect(result.stdout).toContain('warn.ts');
    expect(readFileSync(target, 'utf8')).toBe('const unused = 1;\n');
  });

  it('修正モードで指定対象に自動修正できる違反と残る指摘がある → 指定対象だけを直し、残る指摘の位置と内容を伝える', () => {
    const root = lintProject({
      rules: { curly: 'error', 'no-unused-vars': 'error' },
    });
    const target = writeFile(
      root,
      'a.ts',
      'const used = true;\nconst unused = 1;\nif (used) console.log(used);\n',
    );
    const other = writeFile(root, 'b.ts', 'const b = true;\nif (b) console.log(b);\n');

    const result = runCheckCli('lint', root, ['--fix', '--files', 'a.ts']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('no-unused-vars');
    expect(result.stdout).toContain('a.ts');
    expect(result.stdout).toMatch(/a\.ts:\d+:\d+/);
    expect(readFileSync(target, 'utf8')).toContain('{');
    expect(readFileSync(other, 'utf8')).not.toContain('{');
  });

  it.each([
    { name: '削除済みだけ', args: ['--files', 'deleted.ts'] },
    { name: '対象外の拡張子だけ', args: ['--files', 'a.png'] },
  ])('$nameを指定 → 全体を検査せず、違反ファイルを変更しない', ({ args }) => {
    const root = lintProject({ rules: { 'no-unused-vars': 'warn' } });
    const other = writeFile(root, 'other.ts', 'const unused = 1;\n');
    writeFile(root, 'a.png', 'x\n');

    const result = runCheckCli('lint', root, args);

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('no-unused-vars');
    expect(readFileSync(other, 'utf8')).toBe('const unused = 1;\n');
  });

  it('全体指定と空の --files → 空指定は検査せず、全体指定は警告を検出する', () => {
    const root = lintProject({ rules: { 'no-unused-vars': 'warn' } });
    writeFile(root, 'warn.ts', 'const unused = 1;\n');

    const empty = runCheckCli('lint', root, ['--files']);

    expect(empty.status).toBe(0);
    expect(empty.stdout).not.toContain('no-unused-vars');

    const all = runCheckCli('lint', root, []);

    expect(all.status).toBe(1);
    expect(all.stdout).toContain('no-unused-vars');
  });

  it('未知のオプションを渡す → 全体へ適用せず失敗する', () => {
    const root = lintProject({ rules: {} });

    const result = runCheckCli('lint', root, ['--unknown']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: --unknown');
  });

  it('Lint ツールを起動できない → 全体へ適用せず理由を示して失敗する', () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.ts', 'const a = 1;\n');

    const result = runCheckCli('lint', root, ['--files', 'a.ts']);

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('ENOENT');
    expect(readFileSync(file, 'utf8')).toBe('const a = 1;\n');
  });

  it('Lint ツールが中断される → 成功とせず、ファイルを変更しない', () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.ts', 'const a = 1;\n');
    writeToolStub(root, 'oxlint', "process.kill(process.pid, 'SIGTERM');");

    const result = runCheckCli('lint', root, ['--fix', '--files', 'a.ts']);

    expect(result.status).toBe(1);
    expect(readFileSync(file, 'utf8')).toBe('const a = 1;\n');
  });

  it('外部ツールの出力が切り詰められる → interrupted を返す', async () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.ts', 'const a = 1;\n');

    const result = await runLint(root, [file], { fix: false }, TRUNCATED_EXEC);

    expect(result).toEqual({ kind: 'interrupted', output: '' });
  });
});
