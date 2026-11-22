import { describe, expect, it } from 'vitest';
import { adrSkeleton, checkEntry, entrySkeleton } from './adr.mjs';
import {
  appendEntry,
  cycleDirName,
  deleteEntry,
  entryNumbers,
  lastEntryNumber,
  nextNNN,
  parseArgs,
  renumberEntries,
  setEntryTitle,
  setEntryType,
  slugBranch,
  toYYMMDD,
} from './cycle.mjs';

describe('adrSkeleton', () => {
  it('(happy) 題名 → ADR 007 と 01 のエントリを持つ', () => {
    const skeleton = adrSkeleton(7, '題名');
    expect(skeleton.startsWith('# ADR 007\n')).toBe(true);
    expect(skeleton).toContain('## 01: 題名');
  });
});

describe('slugBranch', () => {
  it('(happy) main → main', () => {
    expect(slugBranch('main')).toBe('main');
  });

  it('(happy) develop → dev', () => {
    expect(slugBranch('develop')).toBe('dev');
  });

  it('(happy) feature/a/b → feat-a-b', () => {
    expect(slugBranch('feature/a/b')).toBe('feat-a-b');
  });

  it('(happy) Feature/X → feat-x', () => {
    expect(slugBranch('Feature/X')).toBe('feat-x');
  });

  it('(happy) Fix/X → fix-x', () => {
    expect(slugBranch('Fix/X')).toBe('fix-x');
  });

  it('(happy) 2-consult.retry → 2-consult-retry', () => {
    expect(slugBranch('2-consult.retry')).toBe('2-consult-retry');
  });

  it('(empty) 空 → no-branch', () => {
    expect(slugBranch('')).toBe('no-branch');
  });

  it('(happy) 日本語/x → x', () => {
    expect(slugBranch('日本語/x')).toBe('x');
  });
});

describe('toYYMMDD', () => {
  it('(happy) 2026-01-02 → 260102', () => {
    expect(toYYMMDD(new Date(2026, 0, 2))).toBe('260102');
  });
});

describe('nextNNN', () => {
  it('(happy) 新形と合わない名前 → 最大 + 1', () => {
    const names = ['261010-015-main', 'archive'];
    expect(nextNNN(names)).toBe(16);
  });

  it('(empty) 空 → 1', () => {
    expect(nextNNN([])).toBe(1);
  });

  it('(happy) 旧形だけ → 最大 + 1', () => {
    const names = ['001-2026-09-20', '014-2026-10-09'];
    expect(nextNNN(names)).toBe(15);
  });
});

describe('cycleDirName', () => {
  it('(happy) 16, 261010, main → 261010-016-main', () => {
    expect(cycleDirName(16, '261010', 'main')).toBe('261010-016-main');
  });
});

describe('parseArgs', () => {
  it('(happy) --add 題名 → type は Full', () => {
    expect(parseArgs(['--add', '題名']).add).toEqual({ title: '題名', type: 'Full' });
  });

  it('(happy) --add 題名 Simple → type は Simple', () => {
    expect(parseArgs(['--add', '題名', 'Simple']).add).toEqual({ title: '題名', type: 'Simple' });
  });

  it('(happy) --set 番号 題名 → type は null', () => {
    expect(parseArgs(['--set', '1', '題名']).set).toEqual({ nn: 1, title: '題名', type: null });
  });

  it('(happy) --set 番号 題名 Full → type は Full', () => {
    expect(parseArgs(['--set', '2', '題名', 'Full']).set).toEqual({
      nn: 2,
      title: '題名',
      type: 'Full',
    });
  });

  it('(happy) --root dir → root は dir', () => {
    expect(parseArgs(['--root', '/tmp/x']).root).toBe('/tmp/x');
  });

  it('(boundary) --delete 0 → 投げる', () => {
    expect(() => parseArgs(['--delete', '0'])).toThrow(/not an entry number/);
  });

  it('(error) --delete 1.5 → 投げる', () => {
    expect(() => parseArgs(['--delete', '1.5'])).toThrow(/not an entry number/);
  });

  it('(error) --root の値なし → 投げる', () => {
    expect(() => parseArgs(['--root'])).toThrow(/missing value for --root/);
  });

  it('(error) --add の値なし → 投げる', () => {
    expect(() => parseArgs(['--add'])).toThrow(/missing value for --add/);
  });

  it('(error) --add の空題名 → 投げる', () => {
    expect(() => parseArgs(['--add', ' '])).toThrow(/empty title/);
  });

  it('(error) --add の不正 type → 投げる', () => {
    expect(() => parseArgs(['--add', '題名', 'Foo'])).toThrow(/unknown argument/);
  });

  it('(error) --delete の値なし → 投げる', () => {
    expect(() => parseArgs(['--delete'])).toThrow(/missing value for --delete/);
  });

  it('(error) --set の値なし → 投げる', () => {
    expect(() => parseArgs(['--set', '1'])).toThrow(/missing value for --set/);
  });

  it('(error) --add と --delete → 投げる', () => {
    expect(() => parseArgs(['--add', '題名', '--delete', '1'])).toThrow(/too many operations/);
  });

  it('(error) 未知の引数 → 投げる', () => {
    expect(() => parseArgs(['--unknown'])).toThrow(/unknown argument/);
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

describe('lastEntryNumber', () => {
  it('(happy) ## NN: を持つ → 最大値', () => {
    expect(lastEntryNumber(adrSkeleton(7))).toBe(1);
    expect(lastEntryNumber(appendEntry(adrSkeleton(7), 2))).toBe(2);
  });

  it('(empty) エントリーなし → null', () => {
    expect(lastEntryNumber('# ADR 007\n')).toBe(null);
  });

  it('(error) ## 1: → 投げる', () => {
    expect(() => lastEntryNumber('# ADR 007\n\n## 1: <トピック>\n')).toThrow(/## NN:/);
  });
});

describe('entryNumbers', () => {
  it('(happy) 3 エントリ → 出現順', () => {
    const markdown = appendEntry(appendEntry(adrSkeleton(7), 2, '二'), 3, '三');
    expect(entryNumbers(markdown)).toEqual([1, 2, 3]);
  });
});

describe('setEntryType', () => {
  it('(happy) Full → Type 行と Scope/Details を Full の形にし、題名を変える', () => {
    const markdown = appendEntry(adrSkeleton(7, '一', 'Simple'), 2, '二', 'Simple');
    const next = setEntryType(markdown, 2, '新', 'Full');
    expect(next).toContain('## 02: 新\n\nType: _Full_');
    expect(next.match(/_omission_/g) ?? []).toHaveLength(1);
  });

  it('(happy) Simple 化で実質的な Details → 保持し題名を変える', () => {
    const markdown = adrSkeleton(7, '一').replace(
      '- <フェンスのタイトル>\n  ```text\n  <決まったコードや文書>\n  ```',
      '- 決定\n  ```text\n  何か\n  ```',
    );
    const next = setEntryType(markdown, 1, '新', 'Simple');
    expect(next).toContain('## 01: 新\n\nType: _Simple_');
    expect(next).not.toContain('- In:');
    expect(next).toContain('- 決定\n  ```text\n  何か\n  ```');
  });

  it('(happy) Simple 化で Full の骨格の Details → _omission or if needed_ にする', () => {
    const next = setEntryType(adrSkeleton(7, '一'), 1, '新', 'Simple');
    expect(next).toContain('## 01: 新\n\nType: _Simple_');
    expect(next).not.toContain('- In:');
    expect(next).not.toContain('```text');
    expect(next).toContain('#### Details\n\n_omission or if needed_');
  });

  it('(happy) Full 化で _omission or if needed_ の Details → 骨格にする', () => {
    const next = setEntryType(adrSkeleton(7, '一', 'Simple'), 1, '新', 'Full');
    expect(next).toContain('#### Details\n\n- <フェンスのタイトル>');
  });

  it('(happy) Full 化で実質的な Details → 保持する', () => {
    const markdown = adrSkeleton(7, '一').replace(
      '- <フェンスのタイトル>\n  ```text\n  <決まったコードや文書>\n  ```',
      '- 決定\n  ```text\n  何か\n  ```',
    );
    const next = setEntryType(markdown, 1, '新', 'Full');
    expect(next).toContain('- 決定\n  ```text\n  何か\n  ```');
  });

  it('(error) ない番号 → 投げる', () => {
    expect(() => setEntryType(adrSkeleton(7), 9, '新', 'Full')).toThrow(/entry not found/);
  });

  it('(error) Scope がない → 投げる', () => {
    const markdown = adrSkeleton(7, '一').replace('### Scope\n', '');
    expect(() => setEntryType(markdown, 1, '新', 'Simple')).toThrow(/section not found: ### Scope/);
  });

  it('(error) Details がない → 投げる', () => {
    const markdown = adrSkeleton(7, '一').replace('#### Details\n', '');
    expect(() => setEntryType(markdown, 1, '新', 'Simple')).toThrow(
      /section not found: #### Details/,
    );
  });
});

describe('setEntryTitle', () => {
  it('(happy) 指定番号 → 題名を置き換える', () => {
    const markdown = appendEntry(adrSkeleton(7), 2, '旧');
    const next = setEntryTitle(markdown, 2, '新');
    expect(next).toContain('## 02: 新');
    expect(next).not.toContain('旧');
    expect(next).toContain('## 01: <トピック>');
  });

  it('(error) ない番号 → 投げる', () => {
    expect(() => setEntryTitle(adrSkeleton(7), 9, '新')).toThrow(/entry not found/);
  });
});

describe('deleteEntry', () => {
  it('(happy) 指定番号 → 削除して振り直す', () => {
    const markdown = appendEntry(appendEntry(adrSkeleton(7, '一'), 2, '二'), 3, '三');
    const next = deleteEntry(markdown, 2);
    expect(next).toContain('## 01: 一');
    expect(next).toContain('## 02: 三');
    expect(next).not.toContain('二');
  });

  it('(error) ない番号 → 投げる', () => {
    expect(() => deleteEntry(adrSkeleton(7), 9)).toThrow(/entry not found/);
  });
});

describe('renumberEntries', () => {
  it('(happy) 飛んだ番号 → 詰める', () => {
    const markdown = appendEntry(appendEntry(adrSkeleton(7, '一'), 3, '三'), 5, '五');
    expect(entryNumbers(renumberEntries(markdown))).toEqual([1, 2, 3]);
  });
});

describe('appendEntry', () => {
  it('(happy) 次の番号 → エントリを足す', () => {
    const next = appendEntry(adrSkeleton(7), 2, '題名');
    expect(next).toContain('\n\n## 02: 題名');
  });

  it('(empty) エントリーなし → ## 01: を足す', () => {
    const next = appendEntry('# ADR 007\n', 1, '題名');
    expect(next).toContain('\n\n## 01: 題名');
  });
});
