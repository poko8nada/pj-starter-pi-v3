import { describe, expect, it } from 'vitest';
import { filesTree, parseArgs, planSkeleton } from './plan.mjs';

describe('parseArgs', () => {
  it('plan id、order、place、entries を読む', () => {
    const args = parseArgs([
      'xxx-update',
      '--order',
      '1',
      '--place',
      'worktree',
      '--entries',
      '01,02',
    ]);
    expect(args.id).toBe('xxx-update');
    expect(args.order).toBe('01');
    expect(args.place).toBe('worktree');
    expect(args.entries).toEqual(['01', '02']);
  });

  it('-w / -b を place として読む', () => {
    expect(parseArgs(['xxx', '-w', '--order', '1', '--entries', '01']).place).toBe('worktree');
    expect(parseArgs(['xxx', '-b', '--order', '1', '--entries', '01']).place).toBe('base');
  });

  it('plan id がない → 投げる', () => {
    expect(() => parseArgs(['--order', '1', '--place', 'worktree', '--entries', '01'])).toThrow(
      /missing plan id/,
    );
  });

  it('order がない → 投げる', () => {
    expect(() => parseArgs(['xxx', '--place', 'worktree', '--entries', '01'])).toThrow(
      /missing --order/,
    );
  });

  it('place がない → 投げる', () => {
    expect(() => parseArgs(['xxx', '--order', '1', '--entries', '01'])).toThrow(/missing --place/);
  });

  it('entries がない → 投げる', () => {
    expect(() => parseArgs(['xxx', '--order', '1', '--place', 'worktree'])).toThrow(
      /missing --entries/,
    );
  });

  it('order が数でない → 投げる', () => {
    expect(() =>
      parseArgs(['xxx', '--order', 'x', '--place', 'worktree', '--entries', '01']),
    ).toThrow(/not an order/);
  });

  it('place が worktree / base でない → 投げる', () => {
    expect(() => parseArgs(['xxx', '--order', '1', '--place', 'x', '--entries', '01'])).toThrow(
      /not a place/,
    );
  });

  it('entries が数の並びでない → 投げる', () => {
    expect(() =>
      parseArgs(['xxx', '--order', '1', '--place', 'worktree', '--entries', '01,x']),
    ).toThrow(/not an entry list/);
  });

  it('place を2回書く → 投げる', () => {
    expect(() =>
      parseArgs(['xxx', '--order', '1', '--place', 'worktree', '-b', '--entries', '01']),
    ).toThrow(/too many places/);
  });

  it('未知の引数 → 投げる', () => {
    expect(() => parseArgs(['xxx', '--unknown'])).toThrow(/unknown argument/);
  });
});

describe('filesTree', () => {
  it('dir と file をツリーにする', () => {
    expect(
      filesTree([
        { path: 'src/a.ts', dir: false },
        { path: 'src/b', dir: true },
        { path: 'src/b/c.ts', dir: false },
      ]),
    ).toBe('src/\n  b/\n    c.ts\n  a.ts');
  });
});

describe('planSkeleton', () => {
  it('見出しの順と値を入れる', () => {
    const markdown = planSkeleton({
      id: 'xxx-update',
      entries: ['01', '02'],
      place: 'worktree',
      files: 'src/\n  a.ts',
    });
    expect(markdown).toContain('# PLAN `xxx-update`');
    expect(markdown).toContain('- ADR-No: 01, 02');
    expect(markdown).toContain('- Place: worktree');
    expect(markdown).toContain('```text\nsrc/\n  a.ts\n```');
    const headings = markdown.split('\n').filter((line) => line.startsWith('#'));
    expect(headings).toEqual([
      '# PLAN `xxx-update`',
      '## Goal',
      '## Refactor',
      '## Files',
      '## N.<Slice Title>',
      '## Notes',
      '### Cleanup: <what it cleaned>',
      '## Work Review',
      '### Round 1',
      '### Round 2',
      '## Acceptance',
    ]);
  });
});
