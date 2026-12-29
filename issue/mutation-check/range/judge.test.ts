/**
 * 検査範囲の判定を試す。
 *
 * 記録した Todo のコミットと履歴の対応、順序、未コミット変更の扱いを確認する。
 */

import { describe, expect, it } from 'vitest';
import { judgeRange, type JudgeInput } from './judge.ts';

/**
 * 判定の材料を作る。
 * @param overrides 差し替える項目
 * @returns 判定の材料
 */
function input(overrides: Partial<JudgeInput> = {}): JudgeInput {
  return {
    recorded: ['aaaaaaa'],
    history: ['aaaaaaa'],
    parent: 'ppppppp',
    changes: [],
    ...overrides,
  };
}

describe('judgeRange', () => {
  it('短縮ハッシュの記録と full ハッシュの履歴 → 同じコミットとして比較起点を返す', () => {
    const history = ['aaaaaaabbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb'];

    expect(judgeRange(input({ history }))).toEqual({ kind: 'ready', since: 'ppppppp' });
  });

  it('記録したコミットが履歴にない → 欠けたコミットを示して実行しない', () => {
    expect(judgeRange(input({ recorded: ['aaaaaaa', 'bbbbbbb'] }))).toEqual({
      kind: 'notRun',
      reason: 'the recorded commit is not in the history: bbbbbbb',
    });
  });

  it('履歴に記録にないコミットが混ざる → 混ざったコミットを示して実行しない', () => {
    expect(
      judgeRange(
        input({ recorded: ['aaaaaaa', 'bbbbbbb'], history: ['bbbbbbb', 'ccccccc', 'aaaaaaa'] }),
      ),
    ).toEqual({
      kind: 'notRun',
      reason: 'the history has a commit that is not recorded: ccccccc',
    });
  });

  it('記録と履歴の順序が違う → 順序違いを示して実行しない', () => {
    expect(
      judgeRange(
        input({
          recorded: ['aaaaaaa', 'bbbbbbb', 'ccccccc'],
          history: ['bbbbbbb', 'ccccccc', 'aaaaaaa'],
        }),
      ),
    ).toEqual({ kind: 'notRun', reason: 'the recorded commits are in a different order' });
  });

  it('通常の Markdown だけが未コミット → 実行してよい', () => {
    const changes = [
      'issue/records/10wip/261130_AAA_01.md',
      'ROADMAP.md',
      'DEFINITION.md',
      'docs/roadmap.md',
      'memo.md',
    ];

    expect(judgeRange(input({ changes }))).toEqual({ kind: 'ready', since: 'ppppppp' });
  });

  it.each(['rules/roadmap.md', 'rules/readme.format.md'])(
    'テスト入力の %s が未コミット → そのファイルを示して実行しない',
    (file) => {
      expect(judgeRange(input({ changes: [file] }))).toEqual({
        kind: 'notRun',
        reason: `the working tree has changes: ${file}`,
      });
    },
  );

  it('Markdown と Markdown でない変更が混在 → 拒否するファイルだけを並べる', () => {
    const changes = [
      'memo.txt',
      'issue/records/10wip/261130_AAA_01.md',
      'issue/mutation-check/other.ts',
    ];

    expect(judgeRange(input({ changes }))).toEqual({
      kind: 'notRun',
      reason: 'the working tree has changes: memo.txt, issue/mutation-check/other.ts',
    });
  });
});
