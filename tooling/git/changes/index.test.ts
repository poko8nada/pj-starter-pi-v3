/**
 * 変更一覧の出力からパスを復元する処理を試す。
 *
 * Git の起動とファイルの状態は入口の Integration が見る。
 */

import { describe, expect, it } from 'vitest';
import { parseStatus } from './index.ts';

describe('parseStatus', () => {
  it.each([
    {
      name: '区切りを含む名前 → ファイル名を分断せずに返す',
      raw: ' M src/a b.ts\0A  src/c d.ts\0?? new file.md\0',
      expected: ['src/a b.ts', 'src/c d.ts', 'new file.md'],
    },
    {
      name: '改名の後に別の変更が続く出力 → 改名元を除いて改名先と後続の変更を返す',
      raw: 'R  renamed-new.md\0renamed-old.md\0 M keep.md\0',
      expected: ['renamed-new.md', 'keep.md'],
    },
    {
      name: 'インデックス側のコピー → コピー元を除いてコピー先と後続の変更を返す',
      raw: 'C  copied-new.md\0copied-old.md\0 M keep.md\0',
      expected: ['copied-new.md', 'keep.md'],
    },
    {
      name: '作業ツリー側の改名 → 改名元を除いて改名先と後続の変更を返す',
      raw: ' R worktree-new.md\0worktree-old.md\0 M keep.md\0',
      expected: ['worktree-new.md', 'keep.md'],
    },
    {
      name: '作業ツリー側のコピー → コピー元を除いてコピー先と後続の変更を返す',
      raw: ' C worktree-copied-new.md\0worktree-copied-old.md\0 M keep.md\0',
      expected: ['worktree-copied-new.md', 'keep.md'],
    },
    {
      name: '改名が連続する出力 → 元のパスを読み飛ばして次の改名先へ進む',
      raw: 'R  new1.md\0old1.md\0R  new2.md\0old2.md\0',
      expected: ['new1.md', 'new2.md'],
    },
  ])('$name', ({ raw, expected }) => {
    expect(parseStatus(raw)).toEqual(expected);
  });
});
