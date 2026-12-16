/**
 * `scripts/checks/git-check/index.mjs` が Git の直接起動だけを違反として判定することを試す（Unit）。
 */

import { describe, expect, it } from 'vitest';
import { analyze } from './index.mjs';

describe('git-check', () => {
  it('(happy) Git の直接起動と無関係な記述が混在する → Git を起動する呼び出しだけが違反になる', () => {
    const text = [
      "import { execFile, execFileSync, execSync, spawn, spawnSync } from 'node:child_process';",
      "import * as cp from 'node:child_process';",
      "// spawnSync('git', ['status']);",
      "spawn('node', ['git']);",
      "execFileSync('git', ['status']);",
      "execSync('git status');",
      "cp.spawnSync('git', ['log']);",
      "execFile('git', ['diff']);",
      "pi.exec('git', ['diff']);",
      "spawnSync('node', ['status']);",
      'const text = "spawnSync(\'git\', [])";',
    ].join('\n');

    const violations = analyze([{ file: 'src/example.ts', text }]);

    expect(violations).toEqual([
      { file: 'src/example.ts', line: 5, column: 1, callee: 'execFileSync' },
      { file: 'src/example.ts', line: 6, column: 1, callee: 'execSync' },
      { file: 'src/example.ts', line: 7, column: 1, callee: 'cp.spawnSync' },
      { file: 'src/example.ts', line: 8, column: 1, callee: 'execFile' },
      { file: 'src/example.ts', line: 9, column: 1, callee: 'pi.exec' },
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
