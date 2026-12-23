/**
 * `scripts/product-ready/cli.mjs` の `planLines` と `parseArgs` の振る舞いを試す。
 *
 * 子プロセスは開かない。表示の行は `test/scripts.fixture.ts` の `countLine` と `indented` から組み立てる。
 */
import { describe, expect, it } from 'vitest';
import {
  ONLY_FLAG,
  RUN_FLAG,
  countLine,
  indented,
  onlyEquals,
} from '../../test/scripts.fixture.ts';
import { parseArgs, planLines } from './cli.mjs';

describe('planLines', () => {
  it('(empty) 空 → 消える物が無い旨の1行', () => {
    const label = 'tests';
    expect(planLines([{ label, verb: 'remove' }], [])).toEqual([`no ${label} to remove`]);
  });

  it('(empty) 記録の初期化対象がない → 記録の削除対象がないことを示す', () => {
    const detail = 'the whole issue records will be removed.';
    expect(planLines([{ label: 'issues', verb: 'remove', detail }], [])).toEqual([
      'no issues to remove',
    ]);
  });

  it('(happy) 記録全体の削除予定 → 件数もパスも出さず全体の削除と示す', () => {
    const detail = 'the whole issue records will be removed.';
    expect(
      planLines(
        [{ label: 'issues', verb: 'remove', detail }],
        [{ action: 'remove', label: 'issues' }],
      ),
    ).toEqual([`issues: ${detail}`]);
  });

  it('(happy) removeの2件 → 見出しと2件の3行', () => {
    const label = 'tests';
    const ats = ['a', 'b'];
    const entries = ats.map((at) => ({ label, at, path: `/${at}` }));
    expect(planLines([{ label, verb: 'remove' }], entries)).toEqual([
      countLine(label, entries.length),
      ...entries.map((entry) => indented(entry.at)),
    ]);
  });

  it('(happy) harnessとissuesが空でtests1件 → 空ごとに1行とtestsの2行', () => {
    const label = 'tests';
    const at = 'a';
    const entries = [{ label, at, path: `/${at}` }];
    const lines = planLines(
      [
        { label: 'harness', verb: 'remove' as const },
        { label, verb: 'remove' as const },
        { label: 'issues', verb: 'remove' as const },
      ],
      entries,
    );
    expect(lines).toContain('no harness to remove');
    expect(lines).toContain(countLine(label, entries.length));
    expect(lines).toContain(indented(at));
    expect(lines).toContain('no issues to remove');
  });

  it('(happy) 1件のheadings付き → headings行を出す', () => {
    const label = 'tests';
    const at = 'a';
    const headings = ['Roadmap & Issue', 'Agent'];
    expect(
      planLines([{ label, verb: 'remove' }], [{ label, at, path: `/${at}` }], headings),
    ).toEqual([
      countLine(label, 1),
      indented(at),
      `headings: README headings to fill: ${headings.join(', ')}`,
    ]);
  });

  it('(happy) detail付きの1件 → 見出しの後に説明が付く', () => {
    const label = 'issues';
    const at = 'a';
    const detail = 'these directories will be removed.';
    expect(planLines([{ label, verb: 'remove', detail }], [{ label, at, path: `/${at}` }])).toEqual(
      [`${countLine(label, 1)} ${detail}`, indented(at)],
    );
  });
});

describe('parseArgs', () => {
  it('(empty) 引数無し → run:falseでonly無し', () => {
    expect(parseArgs([])).toEqual({ run: false, only: undefined });
  });

  it('(happy) --runあり → 実行する', () => {
    expect(parseArgs([RUN_FLAG])).toEqual({
      run: true,
      only: undefined,
    });
  });

  it('(error) --bogus → 投げる', () => {
    expect(() => parseArgs(['--bogus'])).toThrow();
  });

  it('(happy) --onlyと値の2語 → onlyに読む', () => {
    const only = 'tests';
    expect(parseArgs([ONLY_FLAG, only])).toEqual({
      run: false,
      only,
    });
  });

  it('(happy) --only=値の1語 → onlyに読む', () => {
    const only = 'tests';
    expect(parseArgs([onlyEquals(only)])).toEqual({
      run: false,
      only,
    });
  });

  it('(error) --onlyの値が無い → 投げる', () => {
    expect(() => parseArgs([ONLY_FLAG])).toThrow();
  });

  it('(empty) --only=の値が空 → 投げる', () => {
    expect(() => parseArgs([onlyEquals('')])).toThrow();
  });
});
