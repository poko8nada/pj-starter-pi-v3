/**
 * 品質ゲートが対象を決めるための純粋な関数を試す。
 *
 * `git` の起動とファイルの stat（I/O）は機能の入口 `index.test.ts` が見る。
 * 入力と期待する値は表にし、`it.each` で前提ごとに実行する。
 */

import { describe, expect, it } from 'vitest';
import { changedSince, filterByExtensions, parseStatus, turnTargets } from './targets.ts';

const trackedA = 'src/a.ts';
const trackedB = 'src/b.ts';
const untracked = 'new.md';
const spaced = 'a b.md';
const renamedTo = 'renamed-new.md';
const renamedFrom = 'renamed-old.md';
const kept = 'keep.md';
const shortPath = 'a';

type StatusRow = {
  readonly kind: 'happy' | 'boundary' | 'empty';
  readonly given: string;
  readonly result: string;
  readonly raw: string;
  readonly expected: readonly string[];
};

const statusRows: readonly StatusRow[] = [
  {
    kind: 'happy',
    given: '変更と追加と未追跡',
    result: '現れるパスをすべて返す',
    raw: ` M ${trackedA}\0A  ${trackedB}\0?? ${untracked}\0`,
    expected: [trackedA, trackedB, untracked],
  },
  {
    kind: 'boundary',
    given: '空白を含むパス',
    result: 'そのパスを返す',
    raw: `?? ${spaced}\0`,
    expected: [spaced],
  },
  {
    kind: 'boundary',
    given: '名前の変更',
    result: '新しいパスだけを返す',
    raw: `R  ${renamedTo}\0${renamedFrom}\0 M ${kept}\0`,
    expected: [renamedTo, kept],
  },
  {
    kind: 'boundary',
    given: '1 文字のパス',
    result: 'そのパスを返す',
    raw: ` M ${shortPath}\0`,
    expected: [shortPath],
  },
  {
    kind: 'empty',
    given: '出力が空',
    result: '空を返す',
    raw: '',
    expected: [],
  },
];

describe('parseStatus', () => {
  it.each(statusRows)('($kind) $given → $result', ({ raw, expected }) => {
    expect(parseStatus(raw)).toEqual(expected);
  });
});

const pathA = 'a.ts';
const pathB = 'b.ts';
const pathC = 'c.ts';
const printA = '1:10';
const printB = '2:20';
const printC = '3:30';
const printA2 = '9:10';

/** パスとフィンガープリントの組から写像を作る。 */
function prints(entries: ReadonlyArray<readonly [string, string]>): Map<string, string> {
  return new Map(entries);
}

const before = prints([
  [pathA, printA],
  [pathB, printB],
]);

type ChangedRow = {
  readonly kind: 'happy' | 'empty';
  readonly given: string;
  readonly result: string;
  readonly after: ReadonlyMap<string, string>;
  readonly expected: readonly string[];
};

const changedRows: readonly ChangedRow[] = [
  {
    kind: 'happy',
    given: '新しく現れたパス',
    result: 'そのパスを返す',
    after: prints([
      [pathA, printA],
      [pathB, printB],
      [pathC, printC],
    ]),
    expected: [pathC],
  },
  {
    kind: 'happy',
    given: '再編集されたパス',
    result: 'そのパスを返す',
    after: prints([
      [pathA, printA2],
      [pathB, printB],
    ]),
    expected: [pathA],
  },
  {
    kind: 'empty',
    given: '変わらないパス',
    result: '空を返す',
    after: prints([
      [pathA, printA],
      [pathB, printB],
    ]),
    expected: [],
  },
  {
    kind: 'empty',
    given: '消えたパス',
    result: '空を返す',
    after: prints([[pathB, printB]]),
    expected: [],
  },
];

describe('changedSince', () => {
  it.each(changedRows)('($kind) $given → $result', ({ after, expected }) => {
    expect(changedSince(before, after)).toEqual(expected);
  });
});

type TurnRow = {
  readonly kind: 'error' | 'boundary';
  readonly given: string;
  readonly result: string;
  readonly before: ReadonlyMap<string, string> | undefined;
  readonly after: ReadonlyMap<string, string> | undefined;
  readonly edited: readonly string[];
  readonly expected: readonly string[];
};

const turnRows: readonly TurnRow[] = [
  {
    kind: 'error',
    given: 'Git のスナップショットが取れない',
    result: '記録されたパスを返す',
    before: undefined,
    after: undefined,
    edited: [pathA, pathC],
    expected: [pathA, pathC],
  },
  {
    kind: 'boundary',
    given: '片方のスナップショットだけが取れない',
    result: '記録されたパスだけを返す',
    before: prints([[pathA, printA]]),
    after: undefined,
    edited: [pathB],
    expected: [pathB],
  },
];

describe('turnTargets', () => {
  it.each(turnRows)('($kind) $given → $result', (row) => {
    expect(turnTargets(row.before, row.after, row.edited)).toEqual(row.expected);
  });
});

const ts = 'a.ts';
const upperTs = 'b.TS';
const md = 'c.md';
const json = 'd.json';
const png = 'e.png';
const paths = [ts, upperTs, md, json, png];

type FilterRow = {
  readonly kind: 'happy';
  readonly given: string;
  readonly result: string;
  readonly targets: 'format' | 'lint' | 'all';
  readonly expected: readonly string[];
};

const filterRows: readonly FilterRow[] = [
  {
    kind: 'happy',
    given: '整形できる形式と対象外の形式が混在',
    result: '整形できる拡張子を通す',
    targets: 'format',
    expected: [ts, upperTs, md, json],
  },
  {
    kind: 'happy',
    given: '大文字・小文字の拡張子と対象外の形式が混在',
    result: 'lint 対象だけを返す',
    targets: 'lint',
    expected: [ts, upperTs],
  },
  {
    kind: 'happy',
    given: 'すべての形式が混在',
    result: '拡張子で絞らない',
    targets: 'all',
    expected: paths,
  },
];

describe('filterByExtensions', () => {
  it.each(filterRows)('($kind) $given → $result', ({ targets, expected }) => {
    expect(filterByExtensions(paths, targets)).toEqual(expected);
  });
});
