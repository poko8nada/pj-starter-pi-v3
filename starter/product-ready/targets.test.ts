import { existsSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import { tempDir } from '../../tooling/test-support/temp-dir.fixture.ts';
import { issueAt } from './product-ready.fixture.ts';
import { fillDefaults, headingsOf, jobsFor, plan, removeRecords, skeletonFor } from './targets.ts';

describe('plan', () => {
  it('(empty) 記録領域がない → 削除対象を返さない', () => {
    const root = tempDir();
    expect(plan(root)).toEqual([]);
  });

  it('(happy) 複数状態の記録がある → 記録専用領域全体の削除1行だけを返す', () => {
    const root = tempDir();
    writeFile(root, join(issueAt('01not_yet'), '261130_CIM_01.md'), '記録\n');
    writeFile(root, join(issueAt('10wip'), '261130_CIM_02.md'), '記録\n');
    writeFile(root, join(issueAt('30done'), '261130_CIM_03.md'), '記録\n');
    expect(plan(root)).toEqual([{ action: 'remove', label: 'issues' }]);
  });

  it('(happy) 記録と文書が存在し --only issues → 記録だけを対象にする', () => {
    const root = tempDir();
    writeFile(root, join(issueAt('01not_yet'), '261130_CIM_01.md'), '記録\n');
    writeFile(root, 'ROADMAP.md', '');
    writeFile(root, 'README.md', '');
    expect(plan(root, 'issues')).toEqual([{ action: 'remove', label: 'issues' }]);
  });

  it('(happy) 記録と文書が存在し --only replace → 文書だけを対象にする', () => {
    const root = tempDir();
    writeFile(root, join(issueAt('01not_yet'), '261130_CIM_01.md'), '記録\n');
    writeFile(root, 'ROADMAP.md', '');
    writeFile(root, 'README.md', '');
    writeFile(root, 'README.ja.md', '');
    expect(plan(root, 'replace')).toEqual([
      { action: 'replace', label: 'replace', at: 'ROADMAP.md', path: join(root, 'ROADMAP.md') },
      { action: 'replace', label: 'replace', at: 'README.md', path: join(root, 'README.md') },
      {
        action: 'replace',
        label: 'replace',
        at: 'README.ja.md',
        path: join(root, 'README.ja.md'),
      },
    ]);
  });

  it('(happy) 一部の置換対象文書が存在しない → 存在する文書だけを対象にする', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', '');
    writeFile(root, 'README.md', '');
    expect(plan(root, 'replace')).toEqual([
      { action: 'replace', label: 'replace', at: 'ROADMAP.md', path: join(root, 'ROADMAP.md') },
      { action: 'replace', label: 'replace', at: 'README.md', path: join(root, 'README.md') },
    ]);
  });

  it('(error) --onlyに未対応の値を指定する → 対象なしとして続行せず不正な指定として拒否する', () => {
    const root = tempDir();
    mkdirSync(join(root, issueAt('01not_yet')), { recursive: true });
    expect(() => plan(root, 'harness')).toThrow(/invalid value for --only/);
  });

  it('(happy) DEFINITION.md があっても差し替え対象に含めない', () => {
    const root = tempDir();
    writeFile(root, 'DEFINITION.md', '記入済み');
    expect(plan(root, 'replace')).toEqual([]);
    expect(() => skeletonFor(root, 'DEFINITION.md')).toThrow('no skeleton for: DEFINITION.md');
  });
});

describe('skeletonFor', () => {
  it('(happy) テンプレートがある → 対応するファイルと見出しを返す', () => {
    const root = tempDir();
    writeFile(root, 'rules/roadmap.md', '');
    writeFile(root, 'rules/readme.format.md', '');
    expect(skeletonFor(root, 'ROADMAP.md')).toEqual({
      file: 'rules/roadmap.md',
      heading: '## Skeleton',
    });
    expect(skeletonFor(root, 'README.md')).toEqual({
      file: 'rules/readme.format.md',
      heading: '## Skeleton',
    });
    expect(skeletonFor(root, 'README.ja.md')).toEqual({
      file: 'rules/readme.format.md',
      heading: '## Skeleton',
    });
  });

  it('(error) テンプレートのファイルが無い → そのパスを入れて投げる', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', '');
    expect(() => skeletonFor(root, 'ROADMAP.md')).toThrow(/rules\/roadmap\.md/);
  });
});

describe('plan edge cases', () => {
  it('(error) 存在しないルート → 基準ディレクトリがないため拒否する', () => {
    const root = tempDir();
    expect(() => plan(join(root, 'missing'))).toThrow(/no such directory/);
  });

  it('(happy) 記録と文書が存在し指定なし → 記録と文書の両方を対象にする', () => {
    const root = tempDir();
    writeFile(root, join(issueAt('01not_yet'), '261130_CIM_01.md'), '記録\n');
    writeFile(root, 'ROADMAP.md', '');
    writeFile(root, 'README.md', '');
    const found = plan(root);
    expect(found).toContainEqual({ action: 'remove', label: 'issues' });
    expect(found.filter((entry) => entry.action === 'replace').map((entry) => entry.at)).toEqual([
      'ROADMAP.md',
      'README.md',
    ]);
  });
});

const BLOCK = [
  '# Title',
  '',
  '## What is in it',
  '',
  '### Product',
  '',
  '### Default',
  '',
  '## Getting started',
  '',
  '## License',
].join('\n');

const SOURCE = [
  '# old',
  '',
  '  ## What is in it',
  '',
  '### Roadmap & Issue',
  '',
  '  Direction stays traceable.  ',
  '',
  '### Agent  ',
  '',
  'Work runs through a harness.',
].join('\n');

const EXPECTED = [
  '# Title',
  '',
  '## What is in it',
  '',
  '### Product',
  '',
  '### Default',
  '',
  '- Roadmap & Issue: Direction stays traceable.',
  '- Agent: Work runs through a harness.',
  '',
  '## Getting started',
  '',
  '## License',
].join('\n');

describe('fillDefaults', () => {
  it('(happy) 見出しが2つあり後続セクションがある → Defaultを生成し後続セクションを保つ', () => {
    expect(fillDefaults(BLOCK, SOURCE)).toEqual({
      text: EXPECTED,
      filled: ['Roadmap & Issue', 'Agent'],
    });
  });

  it('(happy) 複数行の段落と空白だけの行 → 段落を空白でつなぎ、空白だけの行で区切る', () => {
    const source = [
      '# old',
      '',
      '## What is in it',
      '',
      '### A',
      '',
      'First line',
      'second # note  ',
      '   ',
      'ignored second paragraph',
      '',
      '### B',
      '',
      'Paragraph B',
    ].join('\n');
    const result = fillDefaults(BLOCK, source);
    expect(result.text).toContain('- A: First line second # note\n- B: Paragraph B');
    expect(result.text).not.toContain('ignored second paragraph');
    expect(result.filled).toEqual(['A', 'B']);
  });

  it('(happy) 対象見出しの直前が別の見出し → 対象セクションの見出しだけを集める', () => {
    const source = [
      '### Extra',
      '## What is in it',
      '',
      '### A',
      '',
      'A text',
      '',
      '### B',
      '',
      'B text',
    ].join('\n');
    const result = fillDefaults(BLOCK, source);
    expect(result.filled).toEqual(['A', 'B']);
  });

  it('(happy) 連続する##見出しの中で対象セクション → 後続見出しを範囲に含めずに埋める', () => {
    const block = ['## Previous', '## What is in it', '### Product', '### Default'].join('\n');
    const source = ['## What is in it', '', '### A', '', 'A text', '', '### B', '', 'B text'].join(
      '\n',
    );
    const result = fillDefaults(block, source);
    expect(result.text).toContain('- A: A text\n- B: B text');
    expect(result.filled).toEqual(['A', 'B']);
  });

  it.each([
    ['対象の見出しがない', '# old\n', /no such heading: ## What is in it/],
    [
      '見出しが1件しかない',
      ['## What is in it', '', '### A', '', 'text'].join('\n'),
      /not enough headings under ## What is in it/,
    ],
    [
      '見出し名が空',
      ['## What is in it', '', '### ', '', 'text', '', '### B', '', 'text'].join('\n'),
      /no heading name under ## What is in it/,
    ],
    [
      '段落がない',
      ['## What is in it', '', '### A', '### B', '', 'text'].join('\n'),
      /no paragraph under ### A/,
    ],
  ])('(error) %s → 内容を補わず拒否する', (_name, source, pattern) => {
    expect(() => fillDefaults(BLOCK, source)).toThrow(pattern);
  });
});

describe('jobsFor', () => {
  const FENCE_CASES: readonly (readonly [string, string, string])[] = [
    ['チルダ3本', '~~~md\nBLOCK\n~~~', 'BLOCK'],
    ['チルダ4本', '~~~~md\nBLOCK\n~~~~', 'BLOCK'],
    ['バッククォート4本', '````md\nBLOCK\n````', 'BLOCK'],
    ['先頭に空白があるフェンス', '  ```md\n  BLOCK\n  ```', '  BLOCK'],
    ['装飾行の後に実フェンス', 'note ``` not fence\n```md\nBLOCK\n```', 'BLOCK'],
    ['終了フェンスの後に空白', '```md\nBLOCK\n```   ', 'BLOCK'],
  ];

  it.each(FENCE_CASES)(
    '(happy) %s → 見出しの後ろの最初のブロックを取得する',
    (_name, fence, expected) => {
      const root = tempDir();
      writeFile(root, 'ROADMAP.md', 'old\n');
      writeFile(root, 'rules/roadmap.md', `# Roadmap format\n\n## Skeleton\n\n${fence}\n`);
      const jobs = jobsFor(root, [
        {
          action: 'replace',
          label: 'replace',
          at: 'ROADMAP.md',
          path: join(root, 'ROADMAP.md'),
        },
      ]);
      expect(jobs[0]?.text).toBe(`${expected}\n`);
    },
  );

  it('(happy) 複数のブロックがある → 最初のブロックだけを取得する', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', 'old\n');
    writeFile(
      root,
      'rules/roadmap.md',
      [
        '# Roadmap',
        '',
        '## Skeleton',
        '',
        '```md',
        'FIRST',
        '```',
        '',
        'text',
        '',
        '```md',
        'SECOND',
        '```',
        '',
      ].join('\n'),
    );
    const jobs = jobsFor(root, [
      {
        action: 'replace',
        label: 'replace',
        at: 'ROADMAP.md',
        path: join(root, 'ROADMAP.md'),
      },
    ]);
    expect(jobs[0]?.text).toBe('FIRST\n');
  });

  it('(error) 見出しがなくてもフェンスがある → ブロックなしとして拒否する', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', 'old\n');
    writeFile(root, 'rules/roadmap.md', '# Roadmap\n\n## Notes\n\n```md\nUNRELATED\n```\n');
    expect(() =>
      jobsFor(root, [
        {
          action: 'replace',
          label: 'replace',
          at: 'ROADMAP.md',
          path: join(root, 'ROADMAP.md'),
        },
      ]),
    ).toThrow(/no block under ## Skeleton/);
  });

  it('(error) 閉じフェンスがない → ブロックなしとして拒否する', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', 'old\n');
    writeFile(root, 'rules/roadmap.md', '# Roadmap\n\n## Skeleton\n\n```md\nCONTENT\n');
    expect(() =>
      jobsFor(root, [
        {
          action: 'replace',
          label: 'replace',
          at: 'ROADMAP.md',
          path: join(root, 'ROADMAP.md'),
        },
      ]),
    ).toThrow(/no block under ## Skeleton/);
  });

  it('(happy) replace以外の対象とreplaceが混在する → replaceの仕事だけを作る', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', 'old\n');
    writeFile(root, 'rules/roadmap.md', '# Roadmap\n\n## Skeleton\n\n```md\nNEW ROADMAP\n```\n');
    const jobs = jobsFor(root, [
      { action: 'remove', label: 'issues' },
      {
        action: 'replace',
        label: 'replace',
        at: 'ROADMAP.md',
        path: join(root, 'ROADMAP.md'),
      },
    ]);
    expect(jobs).toEqual([
      {
        at: 'ROADMAP.md',
        path: join(root, 'ROADMAP.md'),
        text: 'NEW ROADMAP\n',
        filled: [],
      },
    ]);
  });
});

describe('headingsOf and removeRecords', () => {
  it('(happy) 複数の仕事に見出しがある → 重複を除き最初の出現順に並べる', () => {
    expect(
      headingsOf([
        { at: 'README.md', path: '', text: '', filled: ['Roadmap & Issue', 'Agent'] },
        { at: 'README.ja.md', path: '', text: '', filled: ['Agent', 'Checks'] },
      ]),
    ).toEqual(['Roadmap & Issue', 'Agent', 'Checks']);
  });

  it('(happy) 記録領域がある → 記録専用領域全体を削除する', () => {
    const root = tempDir();
    writeFile(root, join(issueAt('10wip'), '261130_CIM_01.md'), '記録\n');
    removeRecords(root);
    expect(existsSync(join(root, 'issue', 'records'))).toBe(false);
  });
});
