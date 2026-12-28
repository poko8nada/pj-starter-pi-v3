/**
 * `issue/management/content/index.ts` の振る舞いを試す。
 *
 * 骨組み、Affected のパス、Files のツリー、wip と in_review の差し込み、変異検査欄、review の型を見る。
 */

import { describe, expect, it } from 'vitest';
import {
  addMutationCheck,
  addReview,
  addWip,
  affectedPaths,
  filesTree,
  reviewTypes,
  scaffold,
} from './index.ts';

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
  it('通常の issue → 定義の参照と維持理由に続けて種別ごとのテスト計画を記入できる', () => {
    const body = scaffold('題名', 'mid');
    const [, definition, acceptance] = body.split(
      /^## (?:Definition|Capability Acceptance|Affected)\n\n/m,
    );
    expect(definition).toContain(
      'セクションから対象項目までを > でつないだパス。Feature・Capability は ID で指定',
    );
    expect(definition).toContain('added|updated|dropped|kept');
    expect(definition).toContain('維持は理由');
    expect(acceptance).toMatch(/^### <Capability ID>\n/);
    for (const type of ['Integration', 'E2E', 'Unit']) {
      const group = acceptance?.split(`\n- ${type}\n`)[1]?.split('\n- ')[0];
      expect(group).toContain('  1. <Add|Update|Keep|Remove>:');
      expect(group).toContain('     - Reason:');
    }
  });

  it('通常の scaffold → Scope に通常の項目だけがあり upgrade の項目を含まない', () => {
    const body = scaffold('題名', 'mid');
    const scope = body.split('## Scope\n\n')[1]?.split('\n\n## Definition')[0];
    expect(scope).toContain('- <kind>:');
    expect(scope).not.toContain('- <依存関係の更新内容>');
  });

  it('依存更新 → 更新と付随改修を成果条件に対応付けて対象外と分ける', () => {
    const body = scaffold('依存更新', 'mid', 'upgrade');
    expect(body).toContain('影響する Capability・守る挙動・確認方法');
    expect(body.split('## Scope\n\n')[1]?.split('\n\n## Definition')[0]).toBe(
      [
        '- In:',
        '  - <依存関係の更新内容> [<対応する成果条件の番号>]',
        '  - <更新に必要な付随改修> [<対応する成果条件の番号>]',
        '- Out:',
        '  - <今回行わない変更とその理由>',
      ].join('\n'),
    );
  });

  it('(happy) Research & Trial → 出典は子バレット', () => {
    const lines = scaffold('題名', 'mid').split('\n');
    const fact = lines.indexOf('  - <知見や事実>');
    expect(fact).toBeGreaterThanOrEqual(0);
    expect(lines[fact + 1]).toBe('    - [出典名](url)');
  });

  it('(happy) 通常の scaffold → Research & Trial の直後が Scope 見出しで upgrade 専用欄を含まない', () => {
    expect(scaffold('題名', 'mid')).toContain('- <試行の要否は未判定>\n\n## Scope');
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

  it.each(['- Path: `src/<name`', '- Path: `src/name>`'])(
    '(error) 片側だけがブラケットのパス %s → エラー',
    (line) => {
      expect(() => affectedPaths(withCode([line]))).toThrow(/placeholder/);
    },
  );

  it('(happy) ファイルの後に Kind が dir のパスが続く → 前のファイルの Kind を引き継がない', () => {
    const body = withCode([
      '- Path: `src/a.ts`',
      '  - Kind: `module`',
      '- Path: `test`',
      '  - Kind: `dir`',
    ]);
    expect(affectedPaths(body)).toEqual([
      { path: 'src/a.ts', dir: false },
      { path: 'test', dir: true },
    ]);
  });

  it('(empty) パスがない → 空', () => {
    expect(affectedPaths(withCode(['なし']))).toEqual([]);
  });

  it('(error) ### Code がない → エラー', () => {
    expect(() => {
      affectedPaths('# 題名:mid\n\n## Affected\n');
    }).toThrow(/### Code/);
  });

  it('(error) ## Affected がなく ### Code だけがある → エラー', () => {
    expect(() => affectedPaths('### Code\n\n- Path: `src/a.ts`')).toThrow(/## Affected/);
  });

  it('(boundary) ## Affected と ### Code の見出しに末尾の空白がある → パスを抽出できる', () => {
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
    const wip = addWip(body);
    expect(wip).not.toContain('## Mutation check');
    expect(wip.split('\n').slice(0, 8)).toEqual([
      '# 題名:mid',
      '',
      '## Files',
      '',
      '```text',
      'src/',
      '  a.ts',
      '```',
    ]);
    const lines = wip.split('\n');
    expect(lines.filter((line) => /^[12]\. <Todo タイトル>/.test(line))).toHaveLength(2);
    expect(lines.filter((line) => line === '   - description:')).toHaveLength(2);
    expect(wip.match(/^# 題名:mid$/gm)).toHaveLength(1);
    expect(wip).toContain('### Code');
  });

  it('(error) タイトル行がない本文 → 拒否する', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']).replace(
      '# 題名:mid\n\n',
      '',
    );
    expect(() => addWip(body)).toThrow(/no title/);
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

  it('(happy) コードの更新 → 構造・責務・依存関係・実装を選ぶ', () => {
    expect(reviewTypes(withFiles(['src/a.ts        update']))).toEqual(['A', 'B', 'C', 'D']);
  });

  it.each([
    'src/a.test.ts',
    'src/a.spec.ts',
    'src/c.fixture.ts',
    'tooling/test-support/temp-dir.fixture.ts',
    'tooling/checks/test-support/tsc.fixture.ts',
    '.pi/test-support/settings.fixture.ts',
  ])('(happy) %s の追加だけ → 責務と依存関係を含め、実装ではなくテストを選ぶ', (path) => {
    expect(reviewTypes(withFiles([`${path}   add`]))).toEqual(['A', 'B', 'C', 'E']);
  });

  it('(error) ## Files がない本文 → 拒否する', () => {
    expect(() => reviewTypes('# 題名:mid\n\n## Purpose & Description\n')).toThrow(/no ## Files/);
  });

  it('(happy) 文書の削除だけ → 構造と文書を選ぶ', () => {
    expect(reviewTypes(withFiles(['README.md       drop']))).toEqual(['A', 'F']);
  });

  it('(happy) 文書・テスト・コードの混在 → 変更の記載順によらず全6種を重複なく選ぶ', () => {
    const body = withFiles([
      'README.mdx      drop',
      'src/a.test.ts   add',
      'src/a.ts        update',
    ]);
    expect(reviewTypes(body)).toEqual(['A', 'B', 'C', 'D', 'E', 'F']);
  });
});

describe('addMutationCheck', () => {
  const withPreReview = `${withCode(['- Path: `src/a.ts`', '  - Kind: `module`'])}\n\n## Pre-review Confirmation\n\n1. Verification:\n   - x\n`;

  it('(happy) Pre-review Confirmation を持つ本文 → その直前に Mutation check を1つだけ置く', () => {
    const result = addMutationCheck(withPreReview);
    expect(result.indexOf('## Mutation check')).toBeGreaterThan(result.indexOf('## Affected'));
    expect(result.indexOf('## Mutation check')).toBeLessThan(
      result.indexOf('## Pre-review Confirmation'),
    );
    expect(result.match(/^## Mutation check$/gm)).toHaveLength(1);
  });

  it('(error) Pre-review Confirmation がない本文 → 拒否する', () => {
    const body = withCode(['- Path: `src/a.ts`', '  - Kind: `module`']);
    expect(() => addMutationCheck(body)).toThrow(/Pre-review Confirmation/);
  });
});

describe('addReview', () => {
  it('(happy) 全6種のレビュー → 各2ラウンドに担当の観点を置き、最後に確認欄を置く', () => {
    const issue = withFiles(['a.ts update', 'a.test.ts add', 'README.md drop']);
    const blocks = addReview(issue).split('\n### ').slice(1);
    expect(blocks.map((block) => block.split('\n')[0])).toEqual([
      'A. Structure',
      'B. Responsibility',
      'C. Dependencies',
      'D. Coding and code comments',
      'E. Test and test comments',
      'F. Docs',
      'Confirmation',
    ]);
    const viewpoints = [
      ['1. Structure:'],
      ['1. Responsibility:'],
      ['1. Dependencies:'],
      ['1. Coding:', '2. Code comments:'],
      ['1. Test:', '2. Test comments:'],
      ['1. Docs:'],
    ];
    for (const [index, block] of blocks.slice(0, -1).entries()) {
      const rounds = block.split('\n#### ').slice(1);
      expect(rounds.map((round) => round.split('\n')[0])).toEqual(['Round 1', 'Round 2']);
      for (const round of rounds) {
        expect(round.match(/^\d+\. .+:$/gm)).toEqual(viewpoints[index]);
      }
    }
  });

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
    expect(lines.slice(start).join('\n')).not.toContain('3. Owner approval:');
  });

  it('(happy) 2観点のラウンド → 先頭観点は2行、後の観点は1行の指摘枠になる', () => {
    const blocks = addReview(withFiles(['src/a.ts update']))
      .split('\n### ')
      .slice(1);
    const coding = blocks.find((block) => block.startsWith('D. Coding and code comments')) ?? '';
    const rounds = coding.split('\n#### ').slice(1);
    expect(rounds).toHaveLength(2);
    for (const round of rounds) {
      const lines = round.split('\n').slice(1);
      const heads = lines
        .map((line, index) => ({ line, index }))
        .filter(({ line }) => /^\d+\. /.test(line));
      expect(heads).toHaveLength(2);
      const [first, second] = heads;
      if (first === undefined || second === undefined) throw new Error('heads missing');
      expect(
        lines.slice(first.index + 1, second.index).filter((line) => line.startsWith('   - ')),
      ).toHaveLength(2);
      expect(lines.slice(second.index + 1).filter((line) => line.startsWith('   - '))).toHaveLength(
        1,
      );
    }
  });

  it('(boundary) 2 度呼ぶ → 本文が変わらない', () => {
    const body = withFiles(['src/a.ts        update']);
    const once = addReview(body);
    expect(addReview(once)).toBe(once);
  });
});
