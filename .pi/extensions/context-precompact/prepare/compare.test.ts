import { describe, expect, it } from 'vitest';
import { fileOpsOf, preparedCompaction } from '../prepared.fixture.ts';
import { compare } from './compare.ts';
import type { CompareResult, PreparedCompaction } from './types.ts';

function messageOf(text: string): PreparedCompaction['messagesToSummarize'][number] {
  return { role: 'user', content: [{ type: 'text', text }], timestamp: 1 };
}

function base(): PreparedCompaction {
  return preparedCompaction({
    firstKeptEntryId: 'kept-1',
    messagesToSummarize: [messageOf('a'), messageOf('b')],
    turnPrefixMessages: [messageOf('c'), messageOf('d')],
    previousSummary: 'prev',
    fileOps: fileOpsOf({
      read: ['a.ts', 'b.ts'],
      written: ['c.ts', 'd.ts'],
      edited: ['e.ts', 'f.ts'],
    }),
  });
}

describe('compare', () => {
  it.each([
    {
      name: '保持位置が違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        firstKeptEntryId: 'kept-2',
      }),
      expected: { kind: 'mismatch', fields: ['firstKeptEntryId'] },
    },
    {
      name: '要約対象が同じ件数で内容が違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        messagesToSummarize: [messageOf('a'), messageOf('changed')],
      }),
      expected: { kind: 'mismatch', fields: ['messagesToSummarize'] },
    },
    {
      name: '要約対象が同じ件数で順序が違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        messagesToSummarize: [messageOf('b'), messageOf('a')],
      }),
      expected: { kind: 'mismatch', fields: ['messagesToSummarize'] },
    },
    {
      name: 'ターン先頭が同じ件数で内容が違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        turnPrefixMessages: [messageOf('c'), messageOf('changed')],
      }),
      expected: { kind: 'mismatch', fields: ['turnPrefixMessages'] },
    },
    {
      name: 'ターン先頭が同じ件数で順序が違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        turnPrefixMessages: [messageOf('d'), messageOf('c')],
      }),
      expected: { kind: 'mismatch', fields: ['turnPrefixMessages'] },
    },
    {
      name: '前回の要約が違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        previousSummary: 'other',
      }),
      expected: { kind: 'mismatch', fields: ['previousSummary'] },
    },
    {
      name: 'fileOps の read が同じ件数で別ファイル',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        fileOps: { ...value.fileOps, read: new Set(['a.ts', 'other.ts']) },
      }),
      expected: { kind: 'mismatch', fields: ['fileOps'] },
    },
    {
      name: 'fileOps の written が同じ件数で別ファイル',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        fileOps: { ...value.fileOps, written: new Set(['c.ts', 'other.ts']) },
      }),
      expected: { kind: 'mismatch', fields: ['fileOps'] },
    },
    {
      name: 'fileOps の edited が同じ件数で別ファイル',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        fileOps: { ...value.fileOps, edited: new Set(['e.ts', 'other.ts']) },
      }),
      expected: { kind: 'mismatch', fields: ['fileOps'] },
    },
    {
      name: 'fileOps の read が同じ集合で順序だけ違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        fileOps: { ...value.fileOps, read: new Set(['b.ts', 'a.ts']) },
      }),
      expected: { kind: 'match' },
    },
    {
      name: 'fileOps の written が同じ集合で順序だけ違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        fileOps: { ...value.fileOps, written: new Set(['d.ts', 'c.ts']) },
      }),
      expected: { kind: 'match' },
    },
    {
      name: 'fileOps の edited が同じ集合で順序だけ違う',
      change: (value: PreparedCompaction): PreparedCompaction => ({
        ...value,
        fileOps: { ...value.fileOps, edited: new Set(['f.ts', 'e.ts']) },
      }),
      expected: { kind: 'match' },
    },
  ] satisfies readonly {
    readonly name: string;
    readonly change: (value: PreparedCompaction) => PreparedCompaction;
    readonly expected: CompareResult;
  }[])('$name → 期待する照合結果になる', ({ change, expected }) => {
    expect(compare(base(), change(base()))).toEqual(expected);
  });
});
