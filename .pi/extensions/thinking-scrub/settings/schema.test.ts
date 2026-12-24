import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { configDirOf, defaultSettings, parseSettings } from './schema.ts';

describe('configDirOf', () => {
  it('(happy) 拡張のルート → 同じ .pi の config ディレクトリを返す', () => {
    const extensionDir = join('/repo', '.pi', 'extensions', 'thinking-scrub');
    expect(configDirOf(extensionDir)).toBe(join('/repo', '.pi', 'config'));
  });
});

describe('設定の解析', () => {
  it('(happy) 3 グループとフラグを持つ文書 → その値の設定になる', () => {
    const input = JSON.stringify({
      enabled: false,
      show: false,
      live: { minThinking: 8000, scanEvery: 1000, tail: 20000, maxAborts: 1 },
      sentence: { minCycles: 2, minRunChars: 350, maxPeriodUnits: 32 },
      char: { minPeriod: 4, maxPeriod: 60, minRepeats: 2, minLength: 30 },
    });
    expect(parseSettings(input)).toEqual({
      kind: 'ok',
      settings: {
        enabled: false,
        show: false,
        live: { minThinking: 8000, scanEvery: 1000, tail: 20000, maxAborts: 1 },
        sentence: { minCycles: 2, minRunChars: 350, maxPeriodUnits: 32 },
        char: { minPeriod: 4, maxPeriod: 60, minRepeats: 2, minLength: 30 },
      },
    });
  });

  it('(empty) 空の文書 → 既定の設定になる', () => {
    expect(parseSettings('{}')).toEqual({ kind: 'ok', settings: defaultSettings() });
  });

  it('(error) enabled が文字列 → broken になる', () => {
    expect(parseSettings('{"enabled":"no"}').kind).toBe('broken');
  });

  it('(error) live.minThinking が文字列 → broken になる', () => {
    expect(parseSettings('{"live":{"minThinking":"no"}}').kind).toBe('broken');
  });

  it('(boundary) live.scanEvery が 0 → broken になる', () => {
    expect(parseSettings('{"live":{"scanEvery":0}}').kind).toBe('broken');
  });

  it('(boundary) live.scanEvery が tail と等しい → ok になり両方その値になる', () => {
    const input = JSON.stringify({ live: { scanEvery: 2000, tail: 2000 } });
    const read = parseSettings(input);
    expect(read.kind).toBe('ok');
    if (read.kind !== 'ok') {
      throw new Error('must be ok');
    }
    expect(read.settings.live.scanEvery).toBe(2000);
    expect(read.settings.live.tail).toBe(2000);
  });

  it('(error) live.scanEvery だけが既定の tail より大きい → broken になり理由に両方が入る', () => {
    const read = parseSettings(JSON.stringify({ live: { scanEvery: 30000 } }));
    expect(read.kind).toBe('broken');
    if (read.kind !== 'broken') {
      throw new Error('must be broken');
    }
    expect(read.reason).toContain('live.scanEvery');
    expect(read.reason).toContain('live.tail');
  });

  it('(boundary) sentence.minCycles が 1 → broken になる', () => {
    expect(parseSettings('{"sentence":{"minCycles":1}}').kind).toBe('broken');
  });

  it('(error) char.minPeriod が char.maxPeriod より大きい → broken になる', () => {
    const input = JSON.stringify({ char: { minPeriod: 5, maxPeriod: 4 } });
    expect(parseSettings(input).kind).toBe('broken');
  });

  it('(boundary) char.minRepeats が 1 → broken になる', () => {
    expect(parseSettings('{"char":{"minRepeats":1}}').kind).toBe('broken');
  });

  it('(happy) live.scanEvery だけを指定 → 他の項目は既定になる', () => {
    const read = parseSettings(JSON.stringify({ live: { scanEvery: 3000 } }));
    expect(read).toEqual({
      kind: 'ok',
      settings: { ...defaultSettings(), live: { ...defaultSettings().live, scanEvery: 3000 } },
    });
  });

  it('(happy) 未知のキーだけを持つ文書 → 既定の設定になる', () => {
    const input = JSON.stringify({ live: { sampleChars: 100 } });
    expect(parseSettings(input)).toEqual({ kind: 'ok', settings: defaultSettings() });
  });

  it.each(['{"enabled":', 'null', '[]'])(
    '(error) %s は設定の文書として読めない → broken になる',
    (input) => {
      expect(parseSettings(input).kind).toBe('broken');
    },
  );
});
