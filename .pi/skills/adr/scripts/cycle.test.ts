import { describe, expect, it } from 'vitest';
import { adrSkeleton } from './adr.mjs';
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
  it('(happy) 新形1件と対象外1件 → 最大+1', () => {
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

describe('setEntryType', () => {
  it('(happy) setEntryType 2 を Full → Type行とScope/DetailsをFullの形にし題名を変える', () => {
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

  it('(error) ない番号9 → 投げる', () => {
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
  it('(happy) 指定番号2 → 題名を置き換える', () => {
    const markdown = appendEntry(adrSkeleton(7), 2, '旧');
    const next = setEntryTitle(markdown, 2, '新');
    expect(next).toContain('## 02: 新');
    expect(next).not.toContain('旧');
    expect(next).toContain('## 01: <トピック>');
  });

  it('(error) ない番号9 → 投げる', () => {
    expect(() => setEntryTitle(adrSkeleton(7), 9, '新')).toThrow(/entry not found/);
  });
});

describe('deleteEntry', () => {
  it('(happy) 指定番号2 → 削除して振り直す', () => {
    const markdown = appendEntry(appendEntry(adrSkeleton(7, '一'), 2, '二'), 3, '三');
    const next = deleteEntry(markdown, 2);
    expect(next).toContain('## 01: 一');
    expect(next).toContain('## 02: 三');
    expect(next).not.toContain('二');
  });

  it('(error) ない番号9 → 投げる', () => {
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
