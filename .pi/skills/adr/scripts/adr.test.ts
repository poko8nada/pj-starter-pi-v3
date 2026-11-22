import { describe, expect, it } from 'vitest';
import { adrSkeleton, checkEntry, entrySkeleton } from './adr.mjs';

describe('adrSkeleton', () => {
  it('(happy) 題名 → ADR 007 と 01 のエントリを持つ', () => {
    const skeleton = adrSkeleton(7, '題名');
    expect(skeleton.startsWith('# ADR 007\n')).toBe(true);
    expect(skeleton).toContain('## 01: 題名');
  });
});

describe('entrySkeleton', () => {
  it('(happy) 骨組み → 見出しの順を持つ', () => {
    const skeleton = entrySkeleton(1);
    const headings = skeleton.split('\n').filter((line) => line.startsWith('#'));
    const expected = [
      '## 01: <トピック>',
      '### Context',
      '### Research & Trial',
      '### Scope',
      '### Decision',
      '#### Details',
      '### Definition',
    ];
    expect(headings).toEqual(expected);
  });
});

const entry = (
  decision: string,
  context = '- C1: 前提\n- C2: 制約',
  research = '- F1: 事実',
  bodies: { details?: string; scope?: string } = {},
) => {
  const { details = '- 例\n  ```text\n  何か\n  ```', scope = '- In:\n  - format: 何か' } = bodies;
  return `# ADR 001

## 01: <トピック>

Type: _Full_

### Context

${context}

### Research & Trial

${research}

### Scope

${scope}

### Decision

${decision}

#### Details

${details}

### Definition

- \`Unit.<name>\`(updated): 新しい行
`;
};

const decision = (lines: string) => `- Status:
- Main: この関心事は、何がどうなるか
${lines}
`;

const carried =
  '  - Add:\n      - 何か（C1, F1）\n- Policy:\n  - Allowed:\n    - 何か（C2）\n  - Forbidden:\n    - なし';

describe('checkEntry', () => {
  it('(happy) Policy で C と F を参照する決定 → 抜けは空', () => {
    const markdown = entry(decision(carried));
    expect(checkEntry(markdown)).toEqual([]);
  });

  it('(error) C2 を参照しない決定 → C2 を抜けとして返す', () => {
    const markdown = entry(decision('  - Add:\n      - 何か（C1, F1）'));
    expect(checkEntry(markdown)).toEqual(['01: Decision does not carry C2']);
  });

  it('(error) どの行も参照しない F3 → F3 を抜けとして返す', () => {
    const markdown = entry(decision(carried), undefined, '- F1: 事実\n- F3: 事実3');
    expect(checkEntry(markdown)).toEqual(['01: F3 is not weighed']);
  });

  it('(happy) F のラベルを外した事実は、Decision に載らなくても通る', () => {
    const markdown = entry(decision(carried), undefined, '- F1: 事実\n- 事実3');
    expect(checkEntry(markdown)).toEqual([]);
  });

  it('(happy) Details のフェンス内の括弧は参照として数えない', () => {
    const markdown = entry(decision(carried)).replace('- 例', '- 例（C9, F9）');
    expect(checkEntry(markdown)).toEqual([]);
  });

  it('(error) C9 への参照 → 未知の番号として返す', () => {
    const markdown = entry(decision('  - Add:\n      - 何か（C1, C2, F1, C9）'));
    expect(checkEntry(markdown)).toEqual(['01: Decision refers to unknown C9']);
  });

  it('(error) F9 への参照 → 未知の番号として返す', () => {
    const markdown = entry(decision('  - Add:\n      - 何か（C1, C2, F1, F9）'));
    expect(checkEntry(markdown)).toEqual(['01: Decision refers to unknown F9']);
  });

  it('(error) 同じ C 番号が2回出る → 重複として返す', () => {
    const markdown = entry(decision(carried), '- C1: 前提\n- C2: 制約\n- C1: 前提2');
    expect(checkEntry(markdown)).toEqual(['01: C1 is used twice']);
  });

  it('(error) 同じ F 番号が2回出る → 重複として返す', () => {
    const markdown = entry(decision(carried), undefined, '- F1: 事実\n- F1: 事実2');
    expect(checkEntry(markdown)).toEqual(['01: F1 is used twice']);
  });

  it('(empty) Context の項目がない → 抜けは空', () => {
    const markdown = entry(decision('  - Add:\n      - 何か'), '', '');
    expect(checkEntry(markdown)).toEqual([]);
  });

  it('(happy) Secondary の行が C を運ぶ → 抜けは空', () => {
    const markdown = entry(
      decision(
        '  - Add:\n      - 何か（C1, F1）\n- Secondary: 何か\n  - Update:\n    - 何か（C2）',
      ),
    );
    expect(checkEntry(markdown)).toEqual([]);
  });
});

describe('checkEntry の Type', () => {
  it('(error) Type がない → Type is missing を返す', () => {
    const markdown = entry(decision(carried)).replace('Type: _Full_\n\n', '');
    expect(checkEntry(markdown)).toEqual(['01: Type is missing']);
  });

  it('(error) Type の値が違う → Type is not _Full_ or _Simple_ を返す', () => {
    const markdown = entry(decision(carried)).replace('Type: _Full_', 'Type: _Foo_');
    expect(checkEntry(markdown)).toEqual(['01: Type is not _Full_ or _Simple_: _Foo_']);
  });

  it('(error) Simple の Scope が書いてある → Simple Scope is not _omission_ を返す', () => {
    const markdown = entry(decision(carried), undefined, undefined, {
      details: '_omission or if needed_',
    }).replace('Type: _Full_', 'Type: _Simple_');
    expect(checkEntry(markdown)).toEqual(['01: Simple Scope is not _omission_']);
  });

  it('(happy) Simple の Details が内容 → エラーを返さない', () => {
    const markdown = entry(decision(carried), undefined, undefined, {
      scope: '_omission_',
    }).replace('Type: _Full_', 'Type: _Simple_');
    expect(checkEntry(markdown)).toEqual([]);
  });

  it('(error) Full の Scope が _omission_ → Full Scope is _omission_ を返す', () => {
    const markdown = entry(decision(carried), undefined, undefined, { scope: '_omission_' });
    expect(checkEntry(markdown)).toEqual(['01: Full Scope is _omission_']);
  });

  it('(error) Full の Details が _omission_ → Full Details is _omission_ を返す', () => {
    const markdown = entry(decision(carried), undefined, undefined, { details: '_omission_' });
    expect(checkEntry(markdown)).toEqual(['01: Full Details is _omission_']);
  });

  it('(happy) Full の Details が _omission or if needed_ → エラーを返さない', () => {
    const markdown = entry(decision(carried), undefined, undefined, {
      details: '_omission or if needed_',
    });
    expect(checkEntry(markdown)).toEqual([]);
  });
});

describe('entrySkeleton の Type', () => {
  it('(happy) Full → Type: _Full_ と Scope/Details の骨組み', () => {
    const skeleton = entrySkeleton(1, '題名', 'Full');
    expect(skeleton).toContain('Type: _Full_');
    expect(skeleton).toContain('- In:');
    expect(skeleton).toContain('```text');
  });

  it('(happy) Simple → Type: _Simple_ と Scope の _omission_、Details の _omission or if needed_', () => {
    const skeleton = entrySkeleton(1, '題名', 'Simple');
    expect(skeleton).toContain('Type: _Simple_');
    expect(skeleton).toContain('### Scope\n\n_omission_');
    expect(skeleton).toContain('#### Details\n\n_omission or if needed_');
  });
});
