/**
 * `issue-management` の入口を、`--add` から `--set done` まで通す。
 *
 * `run` は I/O を持つので、feature の入口の試験としてここに置く。
 * store の I/O（list・locate・create・read・write・remove）も、単体の I/O 試験としてここに集める。
 * 通常 issue と upgrade 専用 issue の作成・状態移動を通して、本文と保存場所の組み合わせを確認する。
 */

import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.ts';
import { parse, USAGE } from './args/index.ts';
import { run } from './index.ts';
import { issueRoot } from './issue.fixture.ts';
import { create, list, locate, read, remove, write } from './store/index.ts';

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

describe('入口', () => {
  it('(happy) --add 題名 mid → not_yet に骨組みができる', () => {
    const root = tempDir('issue-');

    const message = call(root, ['--add', '題名', 'mid']);

    const [file] = list(root);
    expect(message).toBe(`created: ${join(root, '01not_yet', file)}`);
    expect(read(root, file.slice(0, -'.md'.length)).split('\n')[0]).toBe('# 題名:mid');
  });

  it('(error) Affected がプレースホルダーのまま wip → 移らず、本文も変わらない', () => {
    const root = tempDir('issue-');
    call(root, ['--add', '題名', 'mid']);
    const [file] = list(root);
    const name = file.slice(0, -'.md'.length);
    const before = read(root, name);

    expect(() => call(root, ['--set', 'wip', name])).toThrow(/placeholder/);

    expect(locate(root, name)).toBe(join(root, '01not_yet', file));
    expect(read(root, name)).toBe(before);
  });

  it('(happy) wip へ移す → Files と Todos が付き、10wip に移る', () => {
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
  });

  it('(happy) wip のあと in_review へ移す → Review が Files より上に付く', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');
    call(root, ['--set', 'wip', name]);
    write(root, name, read(root, name).replace('  a.ts', '  a.ts                update'));

    call(root, ['--set', 'in_review', name]);

    const lines = read(root, name).split('\n');
    expect(locate(root, name)).toBe(join(root, '20in_review', `${name}.md`));
    expect(lines.indexOf('## Review')).toBeLessThan(lines.indexOf('## Files'));
    expect(lines.filter((line) => /^### [A-D]\. /.test(line))).toEqual([
      '### A. Structure',
      '### B. Coding and code comments',
    ]);
    expect(lines.filter((line) => line.startsWith('#### Round '))).toHaveLength(4);
  });

  it('(happy) in_review から done へ移す → 30done に移る', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');
    call(root, ['--set', 'wip', name]);
    call(root, ['--set', 'in_review', name]);

    call(root, ['--set', 'done', name]);

    expect(locate(root, name)).toBe(join(root, '30done', `${name}.md`));
  });

  it('(error) 隣でない先へ移す → 移らず、本文も変わらない', () => {
    const root = tempDir('issue-');
    const name = seeded(root, 'src/a.ts');
    call(root, ['--set', 'wip', name]);
    const before = read(root, name);

    expect(() => call(root, ['--set', 'done', name])).toThrow(/cannot move/);

    expect(locate(root, name)).toBe(join(root, '10wip', `${name}.md`));
    expect(read(root, name)).toBe(before);
  });

  it('(happy) --help → 使い方の文をそのまま返す', () => {
    const root = tempDir('issue-');

    expect(call(root, ['--help'])).toBe(USAGE.trimEnd());
  });
});

/**
 * upgrade 専用 issue を作成し、保存先から名を返す。
 * @param root issue の保存場所
 * @returns 作成した issue の名
 */
function seededUpgrade(root: string): string {
  call(root, ['--add', '依存更新', 'mid', '--upgrade']);
  const [file] = list(root);
  return file.slice(0, -'.md'.length);
}

describe('upgrade 専用 issue', () => {
  it('(happy) 専用 issue を作成して完了 → 専用形式を保って移動する', () => {
    const root = tempDir('issue-');
    const name = seededUpgrade(root);
    const initial = read(root, name);
    expect(locate(root, name)).toBe(join(root, '01not_yet', `${name}.md`));
    expect(initial.trimEnd()).toBe(
      [
        '# 依存更新:mid',
        '',
        '<!-- issue-kind: upgrade -->',
        '',
        '## Target & Decisions',
        '',
        '## Changes & Verification',
      ].join('\n'),
    );

    call(root, ['--set', 'wip', name]);
    expect(locate(root, name)).toBe(join(root, '10wip', `${name}.md`));
    expect(read(root, name)).toBe(initial);

    const decisions = `${initial}\n- 適用済み: example-lib\n`;
    write(root, name, decisions);
    call(root, ['--set', 'in_review', name]);
    expect(locate(root, name)).toBe(join(root, '20in_review', `${name}.md`));
    const reviewed = `${decisions}\n## Review & Audit\n`;
    expect(read(root, name)).toBe(reviewed);

    call(root, ['--set', 'done', name]);
    expect(locate(root, name)).toBe(join(root, '30done', `${name}.md`));
    expect(read(root, name)).toBe(reviewed);
  });

  it('(error) 隣でない先へ移す → レビュー欄を追加せず、元の場所に残す', () => {
    const root = tempDir('issue-');
    const name = seededUpgrade(root);
    const before = read(root, name);

    expect(() => call(root, ['--set', 'in_review', name])).toThrow(/cannot move/);

    expect(locate(root, name)).toBe(join(root, '01not_yet', `${name}.md`));
    expect(read(root, name)).toBe(before);
  });

  it('(happy) 保留してレビューへ戻る → 再開の記録とレビュー欄を保つ', () => {
    const root = tempDir('issue-');
    const name = seededUpgrade(root);
    call(root, ['--set', 'wip', name]);
    call(root, ['--set', 'in_review', name]);
    const before = `${read(root, name)}\n## Pending\n\n- 再開条件: 別 issue の完了\n`;
    write(root, name, before);

    call(root, ['--set', 'pending', name]);
    expect(locate(root, name)).toBe(join(root, '40pending', `${name}.md`));
    expect(read(root, name)).toBe(before);

    call(root, ['--set', 'in_review', name]);
    expect(locate(root, name)).toBe(join(root, '20in_review', `${name}.md`));
    expect(read(root, name)).toBe(before);
  });
});

describe('store の I/O', () => {
  it('(happy) 別々のフォルダに置く → すべてのファイル名を集める', () => {
    const root = issueRoot([
      ['not_yet', '261130_01'],
      ['wip', '261130_02'],
      ['archive', '261129_01'],
    ]);

    expect(list(root).toSorted()).toEqual(['261129_01.md', '261130_01.md', '261130_02.md']);
  });

  it('(happy) 保存済みの名 → その場所を返す', () => {
    const root = issueRoot([['in_review', '261130_01']]);

    expect(locate(root, '261130_01')).toBe(join(root, '20in_review', '261130_01.md'));
  });

  it('(error) 同じ名が 2 か所にある → エラー', () => {
    const root = issueRoot([
      ['not_yet', '261130_01'],
      ['wip', '261130_01'],
    ]);

    expect(() => locate(root, '261130_01')).toThrow(/more than one place/);
  });

  it('(error) 同じ名が既にある → 作成しない', () => {
    const root = issueRoot([['wip', '261130_01']]);

    expect(() => create(root, '261130_01', '')).toThrow(/already exists/);
  });

  it('(happy) 書いた本文 → そのまま読める', () => {
    const root = issueRoot([['wip', '261130_01']]);
    write(root, '261130_01', '一行目\n二行目\n');

    expect(read(root, '261130_01')).toBe('一行目\n二行目\n');
  });

  it('(error) ない名を読む → エラー', () => {
    expect(() => read(tempDir('issue-'), '261130_01')).toThrow(/no such issue/);
  });

  it('(happy) done にある issue → 消える', () => {
    const root = issueRoot([['done', '261130_01']]);

    remove(root, '261130_01');

    expect(list(root)).toEqual([]);
  });
});
