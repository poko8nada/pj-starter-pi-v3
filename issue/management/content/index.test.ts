/**
 * `issue/management/content/index.ts` の本文の読み取りと組み立てを試す。
 *
 * Affected からパスを拾って Files のツリーに組む処理と、Files のバッジからレビューの種別を選ぶ処理を見る。
 */

import { describe, expect, it } from 'vitest';
import { affectedPaths, filesTree, reviewTypes } from './index.ts';

/**
 * `## Affected` と `### Code` だけを持つ本文を作る。
 * @param lines `### Code` の中身
 * @returns issue の本文
 */
function withCode(lines: readonly string[]): string {
  return ['# 題名:mid', '', '## Affected', '', '### Code', '', ...lines].join('\n');
}

/**
 * `## Files` だけを持つ本文を作る。
 * @param lines ツリーの中身（バッジ付き）
 * @returns issue の本文
 */
function withFiles(lines: readonly string[]): string {
  return ['# 題名:mid', '', '## Files', '', '```text', ...lines, '```', '', '## Todos'].join('\n');
}

describe('affectedPaths', () => {
  it('Path と Kind → パスとファイル・ディレクトリの別を返す', () => {
    const body = withCode([
      '- Path: `src/a.ts`',
      '  - Kind: `module`',
      '  - Edge: `needs` `src/b.ts`',
    ]);
    expect(affectedPaths(body)).toEqual([{ path: 'src/a.ts', dir: false }]);
  });

  it('Kind が dir → ディレクトリとして返す', () => {
    const body = withCode(['- Path: `test`', '  - Kind: `dir`']);
    expect(affectedPaths(body)).toEqual([{ path: 'test', dir: true }]);
  });

  it('Kind が dir のパスの後に Kind のないパスが続く → 前の Kind を引き継がない', () => {
    const body = withCode([
      '- Path: `src/a.ts`',
      '  - Kind: `module`',
      '- Path: `test`',
      '  - Kind: `dir`',
      '- Path: `src/c.ts`',
    ]);
    expect(affectedPaths(body)).toEqual([
      { path: 'src/a.ts', dir: false },
      { path: 'test', dir: true },
      { path: 'src/c.ts', dir: false },
    ]);
  });

  it('`## Affected` がなく `### Code` だけがある → 別セクションの `Code` を拾わず拒否する', () => {
    expect(() => affectedPaths('### Code\n\n- Path: `src/a.ts`')).toThrow(/## Affected/);
  });

  it('`## Affected` と `### Code` の見出しに末尾の空白がある → パスを抽出できる', () => {
    const body = [
      '# 題名:mid',
      '',
      '## Affected  ',
      '',
      '### Code  ',
      '',
      '- Path: `src/a.ts`',
      '  - Kind: `module`',
    ].join('\n');
    expect(affectedPaths(body)).toEqual([{ path: 'src/a.ts', dir: false }]);
  });
});

describe('filesTree', () => {
  it('共通の親・明示ディレクトリ・暗黙の親・重複・対象外セクションが混在 → ディレクトリを先に同じ深さは名前順で組む', () => {
    const body = [
      '# 題名:mid',
      '',
      '## Scope',
      '',
      '### Code',
      '',
      '- Path: `outside/before.ts`',
      '  - Kind: `module`',
      '',
      '## Affected',
      '',
      '### Code',
      '',
      '- Path: `src/lib/b.ts`',
      '  - Kind: `module`',
      '- Path: `src/a.ts`',
      '  - Kind: `module`',
      '- Path: `src/a.ts`',
      '  - Kind: `module`',
      '- Path: `test`',
      '  - Kind: `dir`',
      '- Path: `src`',
      '  - Kind: `module`',
      '',
      '### External',
      '',
      '- Path: `outside/after.ts`',
      '  - Kind: `module`',
    ].join('\n');

    expect(filesTree(affectedPaths(body))).toBe(
      ['src/', '  lib/', '    b.ts', '  a.ts', 'test/'].join('\n'),
    );
  });
});

describe('reviewTypes', () => {
  it.each([
    { name: '文書 .md', entry: 'README.md drop', expected: ['A', 'F'] },
    { name: '文書 .mdx', entry: 'guide.mdx add', expected: ['A', 'F'] },
    { name: 'テスト .test.', entry: 'src/a.test.ts update', expected: ['A', 'B', 'C', 'E'] },
    { name: 'テスト .spec.', entry: 'src/a.spec.ts add', expected: ['A', 'B', 'C', 'E'] },
    { name: 'テスト .fixture.', entry: 'src/a.fixture.ts drop', expected: ['A', 'B', 'C', 'E'] },
    { name: '実装のみ', entry: 'src/a.ts update', expected: ['A', 'B', 'C', 'D'] },
  ])('$name → $expected を選ぶ', ({ entry, expected }) => {
    expect(reviewTypes(withFiles([entry]))).toEqual(expected);
  });

  it('バッジのない行 → A だけを選ぶ', () => {
    expect(reviewTypes(withFiles(['src/a.ts', 'README.md', 'src/a.test.ts']))).toEqual(['A']);
  });

  it('`## Files` の外のバッジ行 → 種別を増やさない', () => {
    const body = [
      '# 題名:mid',
      '',
      '## Files',
      '',
      '```text',
      'src/a.ts update',
      '```',
      '',
      '## Todos',
      '',
      'README.md drop',
      'src/a.test.ts add',
    ].join('\n');
    expect(reviewTypes(body)).toEqual(['A', 'B', 'C', 'D']);
  });

  it('文書・テスト・実装が混在 → 変更の記載順によらず A〜F を重複なく選ぶ', () => {
    const body = withFiles([
      'README.mdx      drop',
      'src/a.test.ts   add',
      'src/a.ts        update',
    ]);
    expect(reviewTypes(body)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });

  it('`## Files` がない本文 → 拒否する', () => {
    expect(() => reviewTypes('# 題名:mid\n\n## Todos\n')).toThrow(/no ## Files/);
  });
});
