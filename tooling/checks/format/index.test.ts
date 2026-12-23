/**
 * `tooling/checks/format/index.ts` の対象選定と CLI の実行を試す。
 */
import { spawnSync } from 'node:child_process';
import { copyFileSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, linkNodeBin, writeFile } from '../../../test/scripts.fixture.ts';
import { runFormat, selectFormatTargets, type Exec } from './index.ts';

const FORMAT_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'format', 'index.ts');
const KILLED_EXEC: Exec = () =>
  Promise.resolve({ code: 0, stdout: '', stderr: '', killed: true, truncated: false });
const TRUNCATED_EXEC: Exec = () =>
  Promise.resolve({ code: 0, stdout: '', stderr: '', killed: false, truncated: true });

/** oxfmt を実行できる一時プロジェクトを作る。 */
function formatProject(): string {
  const root = fakeRoot();
  linkNodeBin(root, 'oxfmt');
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

  it('(boundary) killedだけtrueの結果 → interrupted', async () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.ts', 'const a = 1;\n');

    const result = await runFormat(root, [file], { check: false }, KILLED_EXEC);

    expect(result).toEqual({ kind: 'interrupted', output: '' });
  });

  it('(boundary) truncatedだけtrueの結果 → interrupted', async () => {
    const root = fakeRoot();
    const file = writeFile(root, 'a.ts', 'const a = 1;\n');

    const result = await runFormat(root, [file], { check: false }, TRUNCATED_EXEC);

    expect(result).toEqual({ kind: 'interrupted', output: '' });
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

  it('(error) 未整形のファイルがある → 書式検査は書き換えずに診断を出して失敗する', () => {
    const root = formatProject();
    const file = writeFile(root, 'a.ts', 'const a=1\n');

    const result = spawnSync('node', [FORMAT_SCRIPT, '--check'], { encoding: 'utf8', cwd: root });

    expect(result.status).not.toBe(0);
    expect(result.stdout).toContain('a.ts');
    expect(readFileSync(file, 'utf8')).toBe('const a=1\n');
  });

  it('(happy) --filesなしでファイルを指定する → 指定したファイルだけを整形する', () => {
    const root = formatProject();
    const a = writeFile(root, 'a.ts', 'const a=1\n');
    const b = writeFile(root, 'b.ts', 'const b=2\n');

    const result = spawnSync('node', [FORMAT_SCRIPT, 'a.ts'], { encoding: 'utf8', cwd: root });

    expect(result.status).toBe(0);
    expect(readFileSync(a, 'utf8')).toBe('const a = 1;\n');
    expect(readFileSync(b, 'utf8')).toBe('const b=2\n');
  });

  it('(error) --unknownを渡す → exit 1とstderr', () => {
    const root = formatProject();

    const result = spawnSync('node', [FORMAT_SCRIPT, '--unknown'], { encoding: 'utf8', cwd: root });

    expect(result.status).toBe(1);
    expect(result.stderr).toContain('unknown argument: --unknown');
  });

  it('(error) node_modulesの無いルートで実行する → 起動エラーを1行で出してexit 1', () => {
    const root = fakeRoot();
    writeFile(root, 'a.ts', 'const a = 1;\n');

    const result = spawnSync('node', [FORMAT_SCRIPT, '--files', 'a.ts'], {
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
