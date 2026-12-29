import { describe, expect, it } from 'vitest';
import { defaultSettings, parseSettings } from './schema.ts';

const defaults = defaultSettings();

describe('parseSettings', () => {
  it.each([
    {
      name: '空の文書',
      input: {},
      expected: defaults,
    },
    {
      name: 'live.scanEvery だけを指定',
      input: { live: { scanEvery: 3000 } },
      expected: { ...defaults, live: { ...defaults.live, scanEvery: 3000 } },
    },
    {
      name: 'sentence だけを指定',
      input: { sentence: { minCycles: 2, minRunChars: 350, maxPeriodUnits: 32 } },
      expected: {
        ...defaults,
        sentence: { minCycles: 2, minRunChars: 350, maxPeriodUnits: 32 },
      },
    },
    {
      name: 'char だけを指定',
      input: { char: { minPeriod: 5, maxPeriod: 60, minRepeats: 2, minLength: 30 } },
      expected: {
        ...defaults,
        char: { minPeriod: 5, maxPeriod: 60, minRepeats: 2, minLength: 30 },
      },
    },
    {
      name: 'フラグだけを指定',
      input: { enabled: false, show: false },
      expected: { ...defaults, enabled: false, show: false },
    },
    {
      name: '未知のキーだけを指定',
      input: { live: { sampleChars: 100 } },
      expected: defaults,
    },
    {
      name: 'scanEvery と tail が等しい',
      input: { live: { scanEvery: 2000, tail: 2000 } },
      expected: { ...defaults, live: { ...defaults.live, scanEvery: 2000, tail: 2000 } },
    },
    {
      name: 'char.minPeriod と maxPeriod が等しい',
      input: { char: { minPeriod: 4, maxPeriod: 4 } },
      expected: { ...defaults, char: { ...defaults.char, minPeriod: 4, maxPeriod: 4 } },
    },
    {
      name: '停止上限と最小反復数が下限ちょうど',
      input: { live: { maxAborts: 0 }, char: { minRepeats: 2 } },
      expected: {
        ...defaults,
        live: { ...defaults.live, maxAborts: 0 },
        char: { ...defaults.char, minRepeats: 2 },
      },
    },
  ])('$name → 指定した値と既定値からなる設定になる', ({ input, expected }) => {
    expect(parseSettings(JSON.stringify(input))).toEqual({ kind: 'ok', settings: expected });
  });

  it.each([
    {
      name: 'enabled が文字列',
      input: JSON.stringify({ enabled: 'no' }),
      reasons: ['enabled'],
    },
    {
      name: 'live がオブジェクトでない',
      input: JSON.stringify({ live: [] }),
      reasons: ['live'],
    },
    {
      name: 'live.minThinking が文字列',
      input: JSON.stringify({ live: { minThinking: 'no' } }),
      reasons: ['live.minThinking'],
    },
    {
      name: 'live.scanEvery が 0',
      input: JSON.stringify({ live: { scanEvery: 0 } }),
      reasons: ['live.scanEvery'],
    },
    {
      name: 'live.scanEvery が tail を 1 超える',
      input: JSON.stringify({ live: { scanEvery: 2001, tail: 2000 } }),
      reasons: ['live.scanEvery', 'live.tail'],
    },
    {
      name: 'sentence.minCycles が 1',
      input: JSON.stringify({ sentence: { minCycles: 1 } }),
      reasons: ['sentence.minCycles'],
    },
    {
      name: 'sentence.minRunChars が非整数',
      input: JSON.stringify({ sentence: { minRunChars: 1.5 } }),
      reasons: ['sentence.minRunChars'],
    },
    {
      name: 'char.minPeriod が maxPeriod を 1 超える',
      input: JSON.stringify({ char: { minPeriod: 5, maxPeriod: 4 } }),
      reasons: ['char.minPeriod', 'char.maxPeriod'],
    },
    {
      name: 'char.minRepeats が 1',
      input: JSON.stringify({ char: { minRepeats: 1 } }),
      reasons: ['char.minRepeats'],
    },
    {
      name: 'char.minLength が 0',
      input: JSON.stringify({ char: { minLength: 0 } }),
      reasons: ['char.minLength'],
    },
    { name: 'JSON として壊れている', input: '{"enabled":', reasons: ['not JSON'] },
    { name: '文書がオブジェクトでない', input: 'null', reasons: ['must be an object'] },
  ])('$name → broken になり理由に対象を含む', ({ input, reasons }) => {
    const read = parseSettings(input);
    expect(read.kind).toBe('broken');
    if (read.kind !== 'broken') {
      throw new Error('設定は broken になる必要がある');
    }
    for (const reason of reasons) {
      expect(read.reason).toContain(reason);
    }
  });
});
