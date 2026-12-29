import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  fakeRoot,
  linkNodeBin,
  linkNodeModule,
  writeFile,
} from '../../test-support/file-tree.fixture.ts';
import { runCheckCli, writeToolStub } from '../test-support/cli.fixture.ts';
import { stubTsc } from '../test-support/tsc.fixture.ts';
import type { Exec } from '../tool-exec/index.ts';
import { runTypecheck } from './index.ts';

const TSCONFIG = `${JSON.stringify(
  {
    compilerOptions: {
      target: 'ESNext',
      module: 'ESNext',
      moduleResolution: 'Bundler',
      strict: true,
      skipLibCheck: true,
      types: [],
    },
  },
  null,
  2,
)}\n`;

const TRUNCATED_EXEC: Exec = () =>
  Promise.resolve({
    code: 0,
    stdout: '',
    stderr: '',
    killed: false,
    truncated: true,
  });

function tempConfigs(root: string, dir: string): string[] {
  return readdirSync(join(root, dir)).filter((name) => name.startsWith('.typecheck-staged-'));
}

describe('typecheck CLI', () => {
  it('複数パッケージの指定ファイルに型エラー → 各グループの結果を返し、指定外を混ぜず一時設定を残さない', () => {
    const root = fakeRoot();
    linkNodeBin(root, 'tsc');
    linkNodeModule(root, '@types');
    writeFile(root, join('pkg-a', 'tsconfig.json'), TSCONFIG);
    writeFile(root, join('pkg-b', 'tsconfig.json'), TSCONFIG);
    writeFile(root, 'pkg-a/a.ts', 'export const value: number = "invalid";\n');
    writeFile(root, 'pkg-a/unrelated.ts', 'export const other: number = "invalid";\n');
    writeFile(root, 'pkg-b/b.ts', 'export const value: number = "invalid";\n');
    writeFile(root, 'loose.ts', 'export const loose: number = "invalid";\n');

    const result = runCheckCli('typecheck', root, [
      '--files',
      'pkg-a/a.ts',
      'pkg-b/b.ts',
      'loose.ts',
      'missing.ts',
    ]);

    expect(result.status).toBe(1);
    expect(result.stdout).toMatch(/a\.ts\(1,\d+\): error TS2322/);
    expect(result.stdout).toMatch(/b\.ts\(1,\d+\): error TS2322/);
    expect(result.stdout).not.toContain('unrelated.ts');
    expect(result.stdout).not.toContain('loose.ts');
    expect(tempConfigs(root, 'pkg-a')).toEqual([]);
    expect(tempConfigs(root, 'pkg-b')).toEqual([]);
  });

  it('設定がない指定ファイルとルート外の設定 → 設定なしは見送り、ルート外の設定を拾わない', () => {
    const parent = fakeRoot();
    const root = join(parent, 'inner');
    stubTsc(root);
    writeFile(parent, 'tsconfig.json', '{}');
    writeFile(root, 'a.ts', 'export const a = 1;\n');

    const result = runCheckCli('typecheck', root, ['--files', 'a.ts']);

    expect(result.status).toBe(0);
    expect(result.stdout).toBe('');
    expect(result.stderr).toBe('');
  });

  it('全体指定と空の --files → 空指定は検査せず、全体指定は各設定を検査する', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join('pkg', 'tsconfig.json'), '{}');

    const all = runCheckCli('typecheck', root, []);

    expect(all.status).toBe(0);
    expect(all.stdout).toContain(join(root, 'tsconfig.json'));
    expect(all.stdout).toContain(join(root, 'pkg', 'tsconfig.json'));

    const empty = runCheckCli('typecheck', root, ['--files']);

    expect(empty.status).toBe(0);
    expect(empty.stdout).toBe('');
    expect(empty.stderr).toBe('');
  });

  it('未知のオプションを渡す → 全体へ適用せず失敗する', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');

    const result = runCheckCli('typecheck', root, ['--bogus']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: --bogus');
    expect(result.stdout).not.toContain('stub -p');
  });

  it('型検査ツールを起動できない → 全体へ適用せず理由を示して失敗し、一時設定を残さない', () => {
    const root = fakeRoot();
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, 'a.ts', 'export const a = 1;\n');

    const result = runCheckCli('typecheck', root, ['--files', 'a.ts']);

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('ENOENT');
    expect(tempConfigs(root, '.')).toEqual([]);
  });

  it('型検査ツールが中断される → 成功とせず、一時設定を残さない', () => {
    const root = fakeRoot();
    writeToolStub(root, 'tsc', "process.kill(process.pid, 'SIGTERM');");
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, 'a.ts', 'export const a = 1;\n');

    const result = runCheckCli('typecheck', root, ['--files', 'a.ts']);

    expect(result.status).toBe(1);
    expect(tempConfigs(root, '.')).toEqual([]);
  });

  it('外部ツールの出力が切り詰められる → interrupted を返す', async () => {
    const root = fakeRoot();
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, 'a.ts', 'export const a = 1;\n');

    const result = await runTypecheck(root, ['a.ts'], TRUNCATED_EXEC);

    expect(result.kind).toBe('interrupted');
  });

  it('全体検査で一部のパッケージが失敗 → 各パッケージの成否を返して失敗する', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}');
    writeFile(root, join('pkg', 'tsconfig.json'), '{}');

    const result = runCheckCli('typecheck', root, [], { STUB_FAIL: 'pkg' });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('root: ok');
    expect(result.stdout).toContain('pkg: failed');
  });

  it('設定が一つもない全体検査 → 全体の失敗を返す', () => {
    const root = fakeRoot();
    stubTsc(root);

    const result = runCheckCli('typecheck', root, []);

    expect(result.status).toBe(1);
    expect(result.stderr.trim().split('\n')).toHaveLength(1);
    expect(result.stderr).toContain('no tsconfig.json found');
  });

  it('全体検査で JS を生成しない設定 → JS を出力せず成功する', () => {
    const root = fakeRoot();
    linkNodeBin(root, 'tsc');
    linkNodeModule(root, '@types');
    writeFile(root, 'tsconfig.json', TSCONFIG);
    writeFile(root, 'a.ts', 'export const value = 1;\n');

    const result = runCheckCli('typecheck', root, []);

    expect(result.status).toBe(0);
    expect(existsSync(join(root, 'a.js'))).toBe(false);
  });
});
