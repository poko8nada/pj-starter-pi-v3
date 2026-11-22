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
  it('happy: JSON のパス、または空 → test-exclude と config の 2 行', () => {
    for (const value of [
      { exclude: 'scripts/product-ready/test-exclude.json', config: 'vitest.config.ts' },
      { exclude: '', config: '' },
    ]) {
      expect(switchLines(value)).toEqual([
        testExcludeLine(value.exclude),
        configLine(value.config),
      ]);
    }
  });
});

describe('planLines', () => {
  it('空 → 消える物が無い旨の1行', () => {
    const label = 'tests';
    expect(planLines([{ label, verb: 'remove' }], [])).toEqual([`no ${label} to remove`]);
  });

  it('無い label → 表示だけ', () => {
    const missing = 'no-such-label';
    expect(planLines([{ label: missing, verb: 'replace' }], [])).toEqual([
      `no ${missing} to replace`,
    ]);
  });

  it('2件 → 見出しと2件の3行', () => {
    const label = 'tests';
    const ats = ['a', 'b'];
    const entries = ats.map((at) => ({ label, at, path: `/${at}` }));
    expect(planLines([{ label, verb: 'remove' }], entries)).toEqual([
      countLine(label, entries.length),
      ...entries.map((entry) => indented(entry.at)),
    ]);
  });

  it('(happy) 空の label がある → 空の label ごとに 1 行を出す', () => {
    const label = 'tests';
    const at = 'a';
    const entries = [{ label, at, path: `/${at}` }];
    const lines = planLines(
      [
        { label: 'harness', verb: 'remove' as const },
        { label, verb: 'remove' as const },
        { label: 'cycles', verb: 'remove' as const },
      ],
      entries,
    );
    expect(lines).toContain('no harness to remove');
    expect(lines).toContain(countLine(label, entries.length));
    expect(lines).toContain(indented(at));
    expect(lines).toContain('no cycles to remove');
  });

  it('label ごとにまとめ、at を出す', () => {
    const first = 'harness';
    const second = 'tests';
    const firstAt = 'a';
    const secondAt = 'b';
    const entries = [
      { label: second, at: secondAt, path: `/${secondAt}` },
      { label: first, at: firstAt, path: `/${firstAt}` },
    ];
    const lines = planLines(
      [
        { label: first, verb: 'remove' },
        { label: second, verb: 'remove' },
      ],
      entries,
    );
    expect(lines).toEqual([
      countLine(first, entries.filter((entry) => entry.label === first).length),
      indented(firstAt),
      countLine(second, entries.filter((entry) => entry.label === second).length),
      indented(secondAt),
    ]);
  });

  it('見出し付き → headings の行を出す', () => {
    const label = 'tests';
    const at = 'a';
    const headings = ['Roadmap & Cycle', 'Agent'];
    expect(
      planLines([{ label, verb: 'remove' }], [{ label, at, path: `/${at}` }], headings),
    ).toEqual([countLine(label, 1), indented(at), `headings: ${headings.join(', ')}`]);
  });
});

describe('parseArgs', () => {
  it('無し → 表示だけ', () => {
    expect(parseArgs([])).toEqual({ run: false, only: undefined });
  });

  it('旗あり → 実行する', () => {
    expect(parseArgs([RUN_FLAG])).toEqual({
      run: true,
      only: undefined,
    });
  });

  it('未知の引数 → 投げる', () => {
    expect(() => parseArgs(['--bogus'])).toThrow();
  });

  it('旗と値の2語を読む', () => {
    const only = 'tests';
    expect(parseArgs([ONLY_FLAG, only])).toEqual({
      run: false,
      only,
    });
  });

  it('等号つきの1語も読む', () => {
    const only = 'tests';
    expect(parseArgs([onlyEquals(only)])).toEqual({
      run: false,
      only,
    });
  });

  it('値が無い → 投げる', () => {
    expect(() => parseArgs([ONLY_FLAG])).toThrow();
    expect(() => parseArgs([onlyEquals('')])).toThrow();
  });
});
