/**
 * `issue/_scripts/issue-management/content/index.ts` の振る舞いを試す。
 *
 * 差し込みの位置と、二度入れないことを見る。
 */

import { describe, expect, it } from 'vitest';
import { addReview, addWip, affectedPaths, filesTree, reviewTypes, scaffold } from './index.ts';

/**
 * `## Affected` と `### Code` だけを持つ本文。
 * @param lines `### Code` の中身
 * @returns issue の本文
 */
function withCode(lines: readonly string[]): string {
  return ['# 題名:mid', '', '## Affected', '', '### Code', '', ...lines].join('\n');
}

/**
 * `## Files` だけを持つ本文。
 * @param lines ツリーの中身（バッジ付き）
 * @returns issue の本文
 */
function withFiles(lines: readonly string[]): string {
  return ['# 題名:mid', '', '## Files', '', '```text', ...lines, '```', '', '## Todos'].join('\n');
}

describe('scaffold', () => {
  it('(happy) タイトルと優先度 → 1 行目', () => {
    expect(scaffold('題名', 'high').split('\n')[0]).toBe('# 題名:high');
  });

  it('(happy) Research & Trial → 出典は子バレット', () => {
    const lines = scaffold('題名', 'mid').split('\n');
    const fact = lines.indexOf('  - <知見や事実>');
    expect(fact).toBeGreaterThanOrEqual(0);
    expect(lines[fact + 1]).toBe('    - [出典名](url)');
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
});

describe('reviewTypes', () => {
  it('(empty) バッジが無い → A だけ', () => {
    expect(reviewTypes(withFiles(['src/a.ts']))).toEqual(['A']);
  });

  it('(happy) コードにバッジ → A と B', () => {
    expect(reviewTypes(withFiles(['src/a.ts        update']))).toEqual(['A', 'B']);
  });

  it('(happy) テストにバッジ → A と C', () => {
    expect(reviewTypes(withFiles(['src/a.test.ts   add']))).toEqual(['A', 'C']);
  });

  it('(happy) doc にバッジ → A と D', () => {
    expect(reviewTypes(withFiles(['README.md       drop']))).toEqual(['A', 'D']);
  });

  it('(happy) コードとテストと doc → A と B と C と D', () => {
    const body = withFiles([
      'src/a.ts        update',
      'src/a.test.ts   add',
      'README.md       drop',
    ]);
    expect(reviewTypes(body)).toEqual(['A', 'B', 'C', 'D']);
  });
});

describe('addReview', () => {
  it('(happy) A だけ → Structure の 2 ラウンド', () => {
    const lines = addReview(withFiles(['src/a.ts'])).split('\n');
    expect(lines.filter((line) => line.startsWith('### '))).toEqual(['### A. Structure']);
    expect(lines.filter((line) => line.startsWith('#### Round '))).toEqual([
      '#### Round 1',
      '#### Round 2',
    ]);
  });

  it('(happy) コードとテスト → A と B と C', () => {
    const body = withFiles(['src/a.ts        update', 'src/a.test.ts   add']);
    const titles = addReview(body)
      .split('\n')
      .filter((line) => line.startsWith('### '));
    expect(titles).toEqual([
      '### A. Structure',
      '### B. Coding and code comments',
      '### C. Test and test comments',
    ]);
  });

  it('(boundary) 2 度呼ぶ → 本文が変わらない', () => {
    const body = withFiles(['src/a.ts        update']);
    const once = addReview(body);
    expect(addReview(once)).toBe(once);
  });

  it('(happy) wip の後に呼ぶ → Review が Files より上', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']);
    const files = addWip(body).replace('  a.ts', '  a.ts                update');
    const lines = addReview(files).split('\n');
    expect(lines.indexOf('## Review')).toBeLessThan(lines.indexOf('## Files'));
  });
});
