/**
 * `issue/_scripts/issue-management/content/index.ts` の振る舞いを試す。
 *
 * 差し込みの位置と、二度入れないことを見る。
 */

import { describe, expect, it } from 'vitest';
import { addReview, addWip, affectedPaths, filesTree, scaffold } from './index.ts';

/**
 * `## Affected` と `### Code` だけを持つ本文。
 * @param lines `### Code` の中身
 * @returns issue の本文
 */
function withCode(lines: readonly string[]): string {
  return ['# 題名:mid', '', '## Affected', '', '### Code', '', ...lines].join('\n');
}

describe('scaffold', () => {
  it('(happy) タイトルと優先度 → 1 行目', () => {
    expect(scaffold('題名', 'high').split('\n')[0]).toBe('# 題名:high');
  });
});

describe('affectedPaths', () => {
  it('(happy) Path と Kind → 1 件', () => {
    const body = withCode([
      '- Path: `src/a.ts`',
      '  - Kind: `module`',
      '  - Edge: `needs` `src/b.ts`',
    ]);
    expect(affectedPaths(body)).toEqual([{ path: 'src/a.ts', dir: false }]);
  });

  it('(happy) 2 件を順に → 2 件', () => {
    const body = withCode([
      '- Path: `src/a.ts`',
      '  - Kind: `module`',
      '',
      '- Path: `src/`',
      '  - Kind: `dir`',
    ]);
    expect(affectedPaths(body)).toEqual([
      { path: 'src/a.ts', dir: false },
      { path: 'src/', dir: true },
    ]);
  });

  it('(boundary) Kind が dir → フォルダとして読む', () => {
    const body = withCode(['- Path: `test`', '  - Kind: `dir`']);
    expect(affectedPaths(body)).toEqual([{ path: 'test', dir: true }]);
  });

  it('(error) プレースホルダーのまま → エラー', () => {
    expect(() => affectedPaths(withCode(['- Path: `<パス>`']))).toThrow(/placeholder/);
  });

  it('(empty) パスがない → 空', () => {
    expect(affectedPaths(withCode(['なし']))).toEqual([]);
  });

  it('(error) ### Code がない → エラー', () => {
    expect(() => {
      affectedPaths('# 題名:mid\n\n## Affected\n');
    }).toThrow(/### Code/);
  });
});

describe('filesTree', () => {
  it('(empty) 1 件もない → なし', () => {
    expect(filesTree([])).toBe('なし');
  });

  it('(happy) フォルダを先に、同じ深さは名前順 → その並び', () => {
    const tree = filesTree([
      { path: 'b.ts', dir: false },
      { path: 'src/deep/c.ts', dir: false },
      { path: 'src/a.ts', dir: false },
    ]);
    expect(tree).toBe(['src/', '  deep/', '    c.ts', '  a.ts', 'b.ts'].join('\n'));
  });

  it('(boundary) 他のパスの前半 → ファイルではなくフォルダ', () => {
    const tree = filesTree([
      { path: 'src', dir: false },
      { path: 'src/a.ts', dir: false },
    ]);
    expect(tree).toBe(['src/', '  a.ts'].join('\n'));
  });

  it('(boundary) dir の 1 件だけ → 末尾に /', () => {
    expect(filesTree([{ path: 'test', dir: true }])).toBe('test/');
  });
});

describe('addWip', () => {
  it('(happy) タイトルのすぐ後 → Files が続く', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']);
    expect(addWip(body).split('\n').slice(0, 8)).toEqual([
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

  it('(boundary) 2 度呼ぶ → 本文が変わらない', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']);
    const once = addWip(body);
    expect(addWip(once)).toBe(once);
  });

  it('(happy) Todos → 3 つの欄を持つテンプレートが 2 件', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']);
    const added = addWip(body);
    expect(added).toContain('1. <Todo タイトル> Commit: <short commit hash>');
    expect(added).toContain('2. <Todo タイトル> Commit: <short commit hash>');
    expect(added.split('\n').filter((line) => line.startsWith('   - '))).toHaveLength(6);
  });
});

describe('addReview', () => {
  it('(happy) 3 ラウンド → 15 個の観点', () => {
    const body = withCode(['なし']);
    const lines = addReview(body).split('\n');
    expect(lines.filter((line) => line.startsWith('### Round '))).toEqual([
      '### Round 1',
      '### Round 2',
      '### Round 3',
    ]);
    expect(lines.filter((line) => /^\d\. .+:$/.test(line))).toHaveLength(15);
  });

  it('(boundary) 2 度呼ぶ → 本文が変わらない', () => {
    const body = withCode(['なし']);
    const once = addReview(body);
    expect(addReview(once)).toBe(once);
  });

  it('(happy) wip の後に呼ぶ → Review が Files より上', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']);
    const lines = addReview(addWip(body)).split('\n');
    expect(lines.indexOf('## Review')).toBeLessThan(lines.indexOf('## Files'));
  });
});
