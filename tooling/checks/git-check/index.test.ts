import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../test-support/file-tree.fixture.ts';
import { runCheckCli } from '../test-support/cli.fixture.ts';
import { analyze } from './index.ts';

const DIRECT_GIT = [
  "import { spawnSync } from 'node:child_process';",
  "spawnSync('git', ['status']);",
].join('\n');

describe('git-check CLI', () => {
  it('直接起動・正規ファイル・無関係な記述が混在 → 違反だけを位置付きで報告し、共通の Git 入口を案内する', () => {
    const root = fakeRoot();
    writeFile(root, 'bad.ts', DIRECT_GIT);
    writeFile(root, 'clean.ts', "export const command = 'git status';\n");
    writeFile(root, 'tooling/git/exec/index.ts', DIRECT_GIT);
    writeFile(root, 'other/tooling/git/exec/index.ts', DIRECT_GIT);
    writeFile(root, 'tooling/git/exec/other.ts', DIRECT_GIT);

    const result = runCheckCli('git-check', root, [
      'bad.ts',
      'clean.ts',
      'tooling/git/exec/index.ts',
      'other/tooling/git/exec/index.ts',
      'tooling/git/exec/other.ts',
    ]);

    expect(result.status).toBe(1);
    const lines = result.stdout.split('\n');
    expect(lines[0]).toBe('git-check: Direct git launch is not allowed. Use tooling/git/index.ts.');
    const violationLines = lines.filter((line) => line.includes(' uses git directly;'));
    expect(violationLines).toEqual([
      'bad.ts:2:1: spawnSync uses git directly; use tooling/git/index.ts instead',
      'other/tooling/git/exec/index.ts:2:1: spawnSync uses git directly; use tooling/git/index.ts instead',
      'tooling/git/exec/other.ts:2:1: spawnSync uses git directly; use tooling/git/index.ts instead',
    ]);
    expect(result.stdout).toContain('git-check: 5 files, 3 violations.');
  });

  it('全体指定とファイル指定 → 全体は .pi とサブディレクトリだけを集め、ファイル指定はそのファイルだけを見る', () => {
    const root = fakeRoot();
    writeFile(root, join('.pi', 'x.ts'), DIRECT_GIT);
    writeFile(root, join('src', 'sub', 'y.ts'), DIRECT_GIT);
    writeFile(root, join('dist', 'a.ts'), DIRECT_GIT);
    writeFile(root, join('node_modules', 'a.ts'), DIRECT_GIT);
    writeFile(root, join('.next', 'a.ts'), DIRECT_GIT);
    writeFile(root, join('.git', 'a.ts'), DIRECT_GIT);
    writeFile(root, join('docs', 'a.md'), DIRECT_GIT);
    const external = fakeRoot();
    writeFile(external, 'ext.ts', DIRECT_GIT);
    symlinkSync(external, join(root, 'linked'), 'dir');

    const all = runCheckCli('git-check', root, []);

    expect(all.status).toBe(1);
    expect(all.stdout).toContain('.pi/x.ts:2:1:');
    expect(all.stdout).toContain('src/sub/y.ts:2:1:');
    expect(all.stdout).not.toContain('dist/a.ts');
    expect(all.stdout).not.toContain('node_modules/a.ts');
    expect(all.stdout).not.toContain('.next/a.ts');
    expect(all.stdout).not.toContain('.git/a.ts');
    expect(all.stdout).not.toContain('docs/a.md');
    expect(all.stdout).not.toContain('linked/ext.ts');
    expect(all.stdout).toContain('git-check: 2 files, 2 violations.');

    const selected = runCheckCli('git-check', root, ['src/sub/y.ts']);

    expect(selected.status).toBe(1);
    expect(selected.stdout).toContain('src/sub/y.ts:2:1:');
    expect(selected.stdout).not.toContain('.pi/x.ts');
    expect(selected.stdout).toContain('git-check: 1 files, 1 violations.');
  });
});

describe('analyze', () => {
  it.each([
    {
      name: '別名 import した関数',
      text: "import { spawnSync as gitSpawn } from 'node:child_process';\ngitSpawn('git', ['status']);\n",
      expected: [{ line: 2, column: 1, callee: 'gitSpawn' }],
    },
    {
      name: '名前空間 import の関数',
      text: "import * as cp from 'node:child_process';\ncp.spawnSync('git', ['status']);\n",
      expected: [{ line: 2, column: 1, callee: 'cp.spawnSync' }],
    },
    {
      name: 'default import の関数',
      text: "import cp from 'node:child_process';\ncp.spawnSync('git', ['status']);\n",
      expected: [{ line: 2, column: 1, callee: 'cp.spawnSync' }],
    },
    {
      name: 'シェル経由の呼び出し',
      text: "import { exec } from 'node:child_process';\nexec('echo ok && git status');\n",
      expected: [{ line: 2, column: 1, callee: 'exec' }],
    },
    {
      name: '別モジュールの同名関数',
      text: "import { spawnSync } from './other';\nspawnSync('git', ['status']);\n",
      expected: [],
    },
    {
      name: 'git を引数に持つだけの呼び出し',
      text: "import { spawnSync } from 'node:child_process';\nspawnSync('node', ['git']);\n",
      expected: [],
    },
  ])('$name → Git の直接起動だけを違反として判定する', ({ text, expected }) => {
    const violations = analyze([{ file: 'src/example.ts', text }]);

    expect(violations).toEqual(
      expected.map((violation) => ({ file: 'src/example.ts', ...violation })),
    );
  });
});
