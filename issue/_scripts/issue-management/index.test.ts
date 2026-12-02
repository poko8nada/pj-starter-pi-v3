/**
 * `issue-management` の入口を、`--add` から `--set done` まで通す。
 *
 * `run` は I/O を持つので、feature の入口の試験としてここに置く。
 * 単位ごとの細かい規則は、各 dir のテストが持つ。
 */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.ts';
import { parse } from './args/index.ts';
import { run } from './index.ts';
import { list, locate, read, write } from './store/index.ts';

/** 試験で固定する日付 */
const TODAY = '261130';

/**
 * 今日の日付を固定して命令を実行する。
 * @param root issue の保存場所
 * @param argv `--` より後ろの引数
 * @returns 表示する 1 行
 */
function call(root: string, argv: readonly string[]): string {
  return run(root, parse(argv), TODAY);
}

/**
 * Affected の `### Code` に、実在するパスを 1 つ入れる。
 * @param body issue の本文
 * @param path 入れるパス
 * @returns 書き換えた本文
 */
function withPath(body: string, path: string): string {
  return body
    .replace('- Path: `<パス>`', `- Path: \`${path}\``)
    .replace(
      '- Kind: `module` | `test` | `doc` | `config` | `artifact` | `dir`',
      '- Kind: `module`',
    );
}

/**
 * 1 つ作って、名を返す。
 * @param root issue の保存場所
 * @param path Affected に入れるパス
 * @returns issue の名
 */
function seeded(root: string, path: string): string {
  call(root, ['--add', '題名', 'mid']);
  const [file] = list(root);
  const name = file.slice(0, -'.md'.length);
  write(root, name, withPath(read(root, name), path));
  return name;
}

describe('issue-management', () => {
  it('(happy) --add → not_yet に骨組みができる', () => {
    const root = tempDir('issue-');
    const message = call(root, ['--add', '題名', 'mid']);
    const [file] = list(root);
    expect(message).toBe(`created: ${join(root, '01not_yet', file)}`);
    expect(read(root, file.slice(0, -'.md'.length)).split('\n')[0]).toBe('# 題名:mid');
  });

  it('(error) Affected がプレースホルダーのまま wip → 移動しない', () => {
    const root = tempDir('issue-');
    call(root, ['--add', '題名', 'mid']);
    const [file] = list(root);
    const name = file.slice(0, -'.md'.length);
    expect(() => call(root, ['--set', 'wip', name])).toThrow(/placeholder/);
    expect(locate(root, name)).toBe(join(root, '01not_yet', file));
  });

  it('(happy) wip で Files と Todos、in_review で Review がその上 → 見出しの順', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');

    call(root, ['--set', 'wip', name]);
    expect(locate(root, name)).toBe(join(root, '10wip', `${name}.md`));
    expect(read(root, name).split('\n').slice(0, 8)).toEqual([
      '# 題名:mid',
      '',
      '## Files',
      '',
      '```text',
      'src/',
      '  a.ts',
      '```',
    ]);

    write(root, name, read(root, name).replace('  a.ts', '  a.ts                update'));
    call(root, ['--set', 'in_review', name]);
    const lines = read(root, name).split('\n');
    expect(lines.indexOf('## Review')).toBeLessThan(lines.indexOf('## Files'));
    expect(lines.filter((line) => /^### [A-D]\. /.test(line))).toEqual([
      '### A. Structure',
      '### B. Coding and code comments',
    ]);
    expect(lines.filter((line) => line.startsWith('#### Round '))).toHaveLength(4);

    call(root, ['--set', 'done', name]);
    expect(locate(root, name)).toBe(join(root, '30done', `${name}.md`));
  });

  it('(error) 隣でない先へ → 移らず、本文も変わらない', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');
    call(root, ['--set', 'wip', name]);
    const before = read(root, name);
    expect(() => call(root, ['--set', 'done', name])).toThrow(/cannot move/);
    expect(locate(root, name)).toBe(join(root, '10wip', `${name}.md`));
    expect(read(root, name)).toBe(before);
  });

  it('(happy) --help → 使い方', () => {
    expect(call(tempDir('issue-'), ['--help'])).toContain('usage: issue-management');
  });
});
