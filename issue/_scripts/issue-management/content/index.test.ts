/**
 * `issue/_scripts/issue-management/content/index.ts` の振る舞いを試す。
 *
 * 骨組み、Affected のパス、Files のツリー、wip と in_review の差し込み、review の型を見る。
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
  it('(happy) 通常の issue → 検査ごとの結果と複数の対応を別々に記録できる', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']);
    const record = addWip(body).split('## Pre-review Confirmation')[0].trimEnd();
    expect(record.slice(record.indexOf('## Mutation check'))).toBe(`## Mutation check

- Since: <ref>

### Runs

| Round | Score | Actionable | Reference | Commit |
| ----- | ----- | ---------- | --------- | ------ |

### Actions

- R<n> <Fixed/Accepted/Deferred>: <対象と対応内容・理由>`);
  });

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

  it('(happy) upgrade 専用の本文 → Pre-review Confirmation を付けない', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']).replace(
      '# 題名:mid\n',
      '# 題名:mid\n\n<!-- issue-kind: upgrade -->\n',
    );

    expect(addWip(body)).not.toContain('## Pre-review Confirmation');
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
  it('(happy) A だけ → Structure の 2 ラウンドと確認の塊', () => {
    const lines = addReview(withFiles(['src/a.ts'])).split('\n');
    expect(lines.filter((line) => line.startsWith('### '))).toEqual([
      '### A. Structure',
      '### Confirmation',
    ]);
    expect(lines.filter((line) => line.startsWith('#### Round '))).toEqual([
      '#### Round 1',
      '#### Round 2',
    ]);
  });

  it('(happy) 確認の塊 → 確認した方法と、見つかった不具合の 2 観点', () => {
    const lines = addReview(withFiles(['src/a.ts'])).split('\n');
    const start = lines.indexOf('### Confirmation');
    expect(lines.slice(start + 1, start + 8)).toEqual([
      '',
      '1. Verification:',
      '   - <確認した機能>: <どう見せたか、何が見えたか>',
      '   - <確認した機能>: <どう見せたか、何が見えたか>',
      '2. Findings:',
      '   - <見つかった不具合、またはなし>: <Fixed|Rejected>',
      '   - <見つかった不具合、またはなし>: <Fixed|Rejected>',
    ]);
  });

  it('(boundary) 2 度呼ぶ → 本文が変わらない', () => {
    const body = withFiles(['src/a.ts        update']);
    const once = addReview(body);
    expect(addReview(once)).toBe(once);
  });
});
