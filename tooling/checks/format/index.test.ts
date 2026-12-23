/**
 * `tooling/checks/format/index.ts` の対象選定と CLI の実行を試す。
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync, symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../test/scripts.fixture.ts';
import { runFormat, selectFormatTargets, type Exec } from './index.ts';

const FORMAT_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'format', 'index.ts');

/** oxfmt を実行できる一時プロジェクトを作る。 */
function formatProject(): string {
  const root = fakeRoot();
  symlinkSync(join(process.cwd(), 'node_modules'), join(root, 'node_modules'), 'junction');
  copyFileSync(join(process.cwd(), '.oxfmtrc.json'), join(root, '.oxfmtrc.json'));
  return root;
}

describe('selectFormatTargets', () => {
  it('(happy) 対応形式と画像が混在する → 画像を除いた対応形式を選ぶ', () => {
    const paths = [
      'a.js',
      'b.TS',
      'c.md',
      'd.mdx',
      'e.json',
      'f.jsonc',
      'g.yaml',
      'h.yml',
      'i.css',
      'j.html',
      'k.png',
    ];

    expect(selectFormatTargets(paths)).toEqual(paths.slice(0, 10));
  });
});

describe('runFormat', () => {
  it('(empty) 空の対象 → 全体整形に切り替えず省略する', async () => {
    const called: string[] = [];
    const exec: Exec = (command) => {
      called.push(command);
      return Promise.resolve({ code: 0, stdout: '', stderr: '', killed: false, truncated: false });
    };

    const result = await runFormat(fakeRoot(), [], { check: false }, exec);

    expect(result).toEqual({ kind: 'skipped' });
    expect(called).toEqual([]);
  });
});

describe('format CLI', () => {
  it('(happy) 複数ディレクトリに未整形の対象がある → 引数なしの全体整形で整形する', () => {
    const root = formatProject();
    writeFile(root, 'a/one.ts', 'const a=1\n');
    writeFile(root, 'b/two.md', '# hi');

    const result = spawnSync('node', [FORMAT_SCRIPT], { encoding: 'utf8', cwd: root });

    expect(result.status).toBe(0);
    expect(readFileSync(join(root, 'a/one.ts'), 'utf8')).toBe('const a = 1;\n');
    expect(readFileSync(join(root, 'b/two.md'), 'utf8')).toBe('# hi\n');
  });

  it('(error) 未整形のファイルがある → 書式検査は書き換えずに失敗する', () => {
    const root = formatProject();
    const file = writeFile(root, 'a.ts', 'const a=1\n');

    const result = spawnSync('node', [FORMAT_SCRIPT, '--check'], { encoding: 'utf8', cwd: root });

    expect(result.status).not.toBe(0);
    expect(readFileSync(file, 'utf8')).toBe('const a=1\n');
  });
});
