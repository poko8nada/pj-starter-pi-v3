/**
 * `scripts/checks/git-check/index.mjs` が Git の直接起動だけを違反として判定することを試す（Unit）。
 */

import { describe, expect, it } from 'vitest';
import { analyze } from './index.mjs';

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

  it('(boundary) 同名ファイルの別ディレクトリと lib/git-env.mjs → lib/git-env.mjs 以外の呼び出しだけが違反になる', () => {
    const text = [
      "import { spawnSync } from 'node:child_process';",
      "spawnSync('git', ['status']);",
    ].join('\n');

    const violations = analyze([
      { file: 'lib/git-env.mjs', text },
      { file: 'other/lib/git-env.mjs', text },
    ]);

    expect(violations).toEqual([
      { file: 'other/lib/git-env.mjs', line: 2, column: 1, callee: 'spawnSync' },
    ]);
  });
});
