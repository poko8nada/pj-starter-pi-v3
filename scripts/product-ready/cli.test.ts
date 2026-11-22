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

  it('(empty) JSONが空 → test-excludeとconfigの2行', () => {
    const value = { exclude: '', config: '' };
    expect(switchLines(value)).toEqual([testExcludeLine(value.exclude), configLine(value.config)]);
  });
});

describe('planLines', () => {
  it('(empty) 空 → 消える物が無い旨の1行', () => {
    const label = 'tests';
    expect(planLines([{ label, verb: 'remove' }], [])).toEqual([`no ${label} to remove`]);
  });

  it('(empty) 無いlabel → 表示だけ', () => {
    const missing = 'no-such-label';
    expect(planLines([{ label: missing, verb: 'replace' }], [])).toEqual([
      `no ${missing} to replace`,
    ]);
  });

  it('(happy) 2件 → 見出しと2件の3行', () => {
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

  it('(happy) labelごとにまとめる → atを出す', () => {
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

  it('(happy) 見出し付き → headingsの行を出す', () => {
    const label = 'tests';
    const at = 'a';
    const headings = ['Roadmap & Cycle', 'Agent'];
    expect(
      planLines([{ label, verb: 'remove' }], [{ label, at, path: `/${at}` }], headings),
    ).toEqual([countLine(label, 1), indented(at), `headings: ${headings.join(', ')}`]);
  });
});

describe('parseArgs', () => {
  it('(empty) 無し → 表示だけ', () => {
    expect(parseArgs([])).toEqual({ run: false, only: undefined });
  });

  it('(happy) 旗あり → 実行する', () => {
    expect(parseArgs([RUN_FLAG])).toEqual({
      run: true,
      only: undefined,
    });
  });

  it('(error) 未知の引数 → 投げる', () => {
    expect(() => parseArgs(['--bogus'])).toThrow();
  });

  it('(happy) 旗と値の2語 → 読む', () => {
    const only = 'tests';
    expect(parseArgs([ONLY_FLAG, only])).toEqual({
      run: false,
      only,
    });
  });

  it('(happy) 等号つきの1語 → 読む', () => {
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
