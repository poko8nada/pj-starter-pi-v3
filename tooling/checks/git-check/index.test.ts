/**
 * `tooling/checks/git-check/index.ts` が Git の直接起動だけを違反として判定し、全体検査でサブディレクトリの違反も検出することを試す。
 */

import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../test-support/file-tree.fixture.ts';
import { analyze } from './index.ts';

const GIT_CHECK_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'git-check', 'index.ts');

describe('git-check', () => {
  it('(happy) Git の直接起動と無関係な記述が混在する → Git を起動する呼び出しだけが違反になる', () => {
    const text = [
      "import { exec, execFile, execFileSync, execSync, spawn, spawnSync } from 'node:child_process';",
      "import { spawnSync as gitSpawn } from 'node:child_process';",
      "import { execSync as bareExec } from 'child_process';",
      "import childProcess from 'node:child_process';",
      "import * as cp from 'node:child_process';",
      "import { spawnSync as otherSpawn } from './other';",
      "// spawnSync('git', ['status']);",
      "spawn('node', ['git']);",
      "spawn('git', ['status']);",
      "spawnSync('git', ['status']);",
      "execFileSync('git', ['status']);",
      "execFile('git', ['diff']);",
      "exec('git status');",
      "execSync('git status');",
      "exec('echo ok && git status');",
      "cp.spawnSync('git', ['log']);",
      "gitSpawn('git', ['log']);",
      "bareExec('git status');",
      "childProcess.spawnSync('git', ['log']);",
      "execFileSync('/usr/bin/git', ['status']);",
      "pi.exec('git', ['diff']);",
      "spawnSync(command, ['git']);",
      'execSync(command);',
      'execFileSync(`git ${ref}`, []);',
      'execFileSync(git, []);',
      "otherSpawn('git', []);",
      "tool.spawnSync('git', []);",
      "other.exec('git', []);",
      "pi.other('git');",
      "otherCall('git');",
      'const text = "spawnSync(\'git\', [])";',
      "spawnSync('node', ['status']);",
      "execFileSync('git-lfs', ['status']);",
      "execFileSync('digit', ['status']);",
    ].join('\n');

    const violations = analyze([{ file: 'src/example.ts', text }]);

    expect(violations).toEqual([
      { file: 'src/example.ts', line: 9, column: 1, callee: 'spawn' },
      { file: 'src/example.ts', line: 10, column: 1, callee: 'spawnSync' },
      { file: 'src/example.ts', line: 11, column: 1, callee: 'execFileSync' },
      { file: 'src/example.ts', line: 12, column: 1, callee: 'execFile' },
      { file: 'src/example.ts', line: 13, column: 1, callee: 'exec' },
      { file: 'src/example.ts', line: 14, column: 1, callee: 'execSync' },
      { file: 'src/example.ts', line: 15, column: 1, callee: 'exec' },
      { file: 'src/example.ts', line: 16, column: 1, callee: 'cp.spawnSync' },
      { file: 'src/example.ts', line: 17, column: 1, callee: 'gitSpawn' },
      { file: 'src/example.ts', line: 18, column: 1, callee: 'bareExec' },
      { file: 'src/example.ts', line: 19, column: 1, callee: 'childProcess.spawnSync' },
      { file: 'src/example.ts', line: 20, column: 1, callee: 'execFileSync' },
      { file: 'src/example.ts', line: 21, column: 1, callee: 'pi.exec' },
    ]);
  });

  it('(boundary) 起動ファイル・旧パス・別の場所の同名ファイル・同じディレクトリの別ファイルが直接起動する → 正規の起動ファイルだけが違反の一覧から外れる', () => {
    const text = [
      "import { spawnSync } from 'node:child_process';",
      "spawnSync('git', ['status']);",
    ].join('\n');

    const violations = analyze([
      { file: 'tooling/git/exec/index.ts', text },
      { file: 'lib/git-env.mjs', text },
      { file: 'other/tooling/git/exec/index.ts', text },
      { file: 'tooling/git/exec/other.ts', text },
    ]);

    expect(violations).toEqual([
      { file: 'lib/git-env.mjs', line: 2, column: 1, callee: 'spawnSync' },
      { file: 'other/tooling/git/exec/index.ts', line: 2, column: 1, callee: 'spawnSync' },
      { file: 'tooling/git/exec/other.ts', line: 2, column: 1, callee: 'spawnSync' },
    ]);
  });

  it('(error) サブディレクトリに直接起動の違反がある → 引数なしの全体検査で違反を検出する', () => {
    const root = fakeRoot();
    writeFile(
      root,
      join('sub', 'bad.ts'),
      ["import { spawnSync } from 'node:child_process';", "spawnSync('git', ['status']);"].join(
        '\n',
      ),
    );
    const result = spawnSync('node', [GIT_CHECK_SCRIPT], { encoding: 'utf8', cwd: root });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('sub/bad.ts:2:1');
    expect(result.stdout).toContain('tooling/git/index.ts');
  });
});
