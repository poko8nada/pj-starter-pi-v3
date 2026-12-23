/**
 * 変更一覧の出力からパスを復元する処理を試す。
 *
 * Git の起動とファイルの状態は機能の入口の結合テストが見る。
 */
import { describe, expect, it } from 'vitest';
import { parseStatus } from './index.ts';

const trackedA = 'src/a.ts';
const trackedB = 'src/b.ts';
const untracked = 'new.md';
const spacedA = 'src/a b.ts';
const spacedB = 'src/c d.ts';
const spacedC = 'new file.md';
const renamedTo = 'renamed-new.md';
const renamedFrom = 'renamed-old.md';
const copiedTo = 'copied-new.md';
const copiedFrom = 'copied-old.md';
const worktreeRenamedTo = 'worktree-new.md';
const worktreeRenamedFrom = 'worktree-old.md';
const worktreeCopiedTo = 'worktree-copied-new.md';
const worktreeCopiedFrom = 'worktree-copied-old.md';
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
    given: '変更・追加・未追跡のパスに空白が含まれる',
    result: '各ファイル名が分断されずに復元される',
    raw: ` M ${spacedA}\0A  ${spacedB}\0?? ${spacedC}\0`,
    expected: [spacedA, spacedB, spacedC],
  },
  {
    kind: 'boundary',
    given: '改名の直後に別の変更が続く',
    result: '改名元を含めず改名先と後続の変更が返る',
    raw: `R  ${renamedTo}\0${renamedFrom}\0 M ${kept}\0`,
    expected: [renamedTo, kept],
  },
  {
    kind: 'boundary',
    given: 'インデックス側のコピー',
    result: 'コピー元を含めずコピー先と後続の変更が返る',
    raw: `C  ${copiedTo}\0${copiedFrom}\0 M ${kept}\0`,
    expected: [copiedTo, kept],
  },
  {
    kind: 'boundary',
    given: '作業ツリー側の改名',
    result: '改名元を含めず改名先と後続の変更が返る',
    raw: ` R ${worktreeRenamedTo}\0${worktreeRenamedFrom}\0 M ${kept}\0`,
    expected: [worktreeRenamedTo, kept],
  },
  {
    kind: 'boundary',
    given: '作業ツリー側のコピー',
    result: 'コピー元を含めずコピー先と後続の変更が返る',
    raw: ` C ${worktreeCopiedTo}\0${worktreeCopiedFrom}\0 M ${kept}\0`,
    expected: [worktreeCopiedTo, kept],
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
