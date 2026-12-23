/**
 * `tooling/checks/lint/index.ts` の対象選定と CLI の実行を試す。
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, linkNodeBin, writeFile } from '../../../test/scripts.fixture.ts';
import { runLint, selectLintTargets, type Exec } from './index.ts';

const LINT_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'lint', 'index.ts');

/** oxlint を実行できる一時プロジェクトを作る。 */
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

describe('selectLintTargets', () => {
  it('(happy) 大文字と小文字のコード拡張子に文書が混在する → 対応するコードだけを選ぶ', () => {
    expect(selectLintTargets(['a.ts', 'b.TS', 'c.md', 'd.json', 'e.png'])).toEqual([
      'a.ts',
      'b.TS',
    ]);
  });
});

describe('lint CLI', () => {
  it('(error) 警告だけを生むコードがある → 引数なしの全体検査で失敗する', () => {
    const root = lintProject({ rules: { 'no-unused-vars': 'warn' } });
    writeFile(root, 'warn.ts', 'const unused = 1;\n');

    const result = spawnSync('node', [LINT_SCRIPT], { encoding: 'utf8', cwd: root });

    expect(result.status).toBe(1);
    expect(result.stdout).toContain('no-unused-vars');
  });

  it('(happy) 自動修正できる違反が指定内外にある → 指定したファイルだけを修正する', () => {
    const root = lintProject({ rules: { curly: 'error' } });
    writeFile(root, 'a.ts', "const a = true;\nif (a) console.log('a');\n");
    writeFile(root, 'b.ts', "const b = true;\nif (b) console.log('b');\n");

    const result = spawnSync('node', [LINT_SCRIPT, '--fix', 'a.ts'], {
      encoding: 'utf8',
      cwd: root,
    });

    expect(result.status).toBe(0);
    expect(readFileSync(join(root, 'a.ts'), 'utf8')).toContain('{');
    expect(readFileSync(join(root, 'b.ts'), 'utf8')).not.toContain('{');
  });

  it('(empty) 警告を生むファイルがある状態で --files のみを渡す → 全体を検査せずexit 0', () => {
    const root = lintProject({ rules: { 'no-unused-vars': 'warn' } });
    writeFile(root, 'warn.ts', 'const unused = 1;\n');

    const result = spawnSync('node', [LINT_SCRIPT, '--files'], { encoding: 'utf8', cwd: root });

    expect(result.status).toBe(0);
    expect(result.stdout).not.toContain('no-unused-vars');
  });

  it('(error) --unknownを渡す → exit 1とstderr', () => {
    const root = lintProject({ rules: {} });

    const result = spawnSync('node', [LINT_SCRIPT, '--unknown'], { encoding: 'utf8', cwd: root });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: --unknown');
  });

  it('(error) node_modulesの無いルートで実行する → 起動エラーを1行で出してexit 1', () => {
    const root = fakeRoot();
    writeFile(root, 'a.ts', 'const a = 1;\n');

    const result = spawnSync('node', [LINT_SCRIPT, '--files', 'a.ts'], {
      encoding: 'utf8',
      cwd: root,
    });

    expect(result.status).toBe(1);
    const lines = result.stdout.trim().split('\n');
    expect(lines).toHaveLength(1);
    expect(lines[0]).toContain('ENOENT');
    expect(result.stdout).not.toContain('Stryker');
  });
});

describe('runLint', () => {
  it('(empty) 空の対象 → ツールを起動せず省略する', async () => {
    const called: string[] = [];
    const exec: Exec = (command) => {
      called.push(command);
      return Promise.resolve({ code: 0, stdout: '', stderr: '', killed: false, truncated: false });
    };

    const result = await runLint(fakeRoot(), [], { fix: false }, exec);

    expect(result).toEqual({ kind: 'skipped' });
    expect(called).toEqual([]);
  });
});
