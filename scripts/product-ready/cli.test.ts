/**
 * `scripts/product-ready/cli.mjs` の `switchLines`、`planLines`、`parseArgs` の振る舞いを試す。
 *
 * 子プロセスは開かない。表示の行は `test/scripts.fixture.ts` の `countLine`、`indented`、`configLine`、`testExcludeLine` から組み立てる。
 */
import { describe, expect, it } from 'vitest';
import {
  ONLY_FLAG,
  RUN_FLAG,
  configLine,
  countLine,
  indented,
  onlyEquals,
  testExcludeLine,
} from '../../test/scripts.fixture.ts';
import { parseArgs, planLines, switchLines } from './cli.mjs';

describe('switchLines', () => {
  it('(happy) JSONのパス → test-excludeとconfigの2行', () => {
    const value = {
      exclude: 'scripts/product-ready/test-exclude.json',
      config: 'vitest.config.ts',
    };
    expect(switchLines(value)).toEqual([testExcludeLine(value.exclude), configLine(value.config)]);
  });
});

describe('planLines', () => {
  it('(empty) 空 → 消える物が無い旨の1行', () => {
    const label = 'tests';
    expect(planLines([{ label, verb: 'remove' }], [])).toEqual([`no ${label} to remove`]);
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
    ).toEqual([countLine(label, 1), indented(at), `headings: ${headings.join(', ')}`]);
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
