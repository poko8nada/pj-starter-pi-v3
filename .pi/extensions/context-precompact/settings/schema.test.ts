import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  DEFAULT_KEEP_RECENT_TOKENS,
  MAX_THRESHOLD_RATIO,
  MIN_THRESHOLD_RATIO,
} from './constants.ts';
import { configDirOf, defaultSettings, parseSettings } from './schema.ts';

const KEEP_RECENT_TOKENS = DEFAULT_KEEP_RECENT_TOKENS * 2;
const THRESHOLD_RATIO = (MIN_THRESHOLD_RATIO + MAX_THRESHOLD_RATIO) / 2;

function documentOf(overrides: Record<string, unknown> = {}): Record<string, unknown> {
  return { keepRecentTokens: KEEP_RECENT_TOKENS, thresholdRatio: THRESHOLD_RATIO, ...overrides };
}

describe('configDirOf', () => {
  it('(happy) 拡張のルート → 同じ .pi の config ディレクトリを返す', () => {
    const extensionDir = join('/repo', '.pi', 'extensions', 'context-precompact');
    expect(configDirOf(extensionDir)).toBe(join('/repo', '.pi', 'config'));
  });
});

describe('parseSettings の解析', () => {
  it('(empty) 空の文書 → 既定の 3 値になる', () => {
    expect(parseSettings('{}')).toEqual({ kind: 'ok', settings: defaultSettings() });
  });

  it('(happy) keepRecentTokens と thresholdRatio を書く → その 2 値と既定の enabled になる', () => {
    const read = parseSettings(JSON.stringify(documentOf()));
    expect(read).toEqual({
      kind: 'ok',
      settings: {
        enabled: true,
        keepRecentTokens: KEEP_RECENT_TOKENS,
        thresholdRatio: THRESHOLD_RATIO,
      },
    });
  });

  it('(error) 知らないキーを書く → broken になる', () => {
    expect(parseSettings(JSON.stringify(documentOf({ unknown: 1 }))).kind).toBe('broken');
  });

  it('(error) 比率を百分率の数値で指定 → 範囲外の設定を拒否する', () => {
    expect(parseSettings(JSON.stringify(documentOf({ thresholdRatio: 80 }))).kind).toBe('broken');
  });
});
