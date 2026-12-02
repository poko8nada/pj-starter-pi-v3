/**
 * sound-notify の設定の解析 `parseSettings` と、その使い方 `settingsOrDefault` を試す。
 *
 * 通る文書は `settings.fixture.ts` の factory から作り、型が違う文書はケースごとに書く。ファイルの読み込みは入口 `index.test.ts` が見る。
 */

import { describe, expect, it } from 'vitest';
import { aSettings, aSettingsText, type SettingsOverride } from '../settings.fixture.ts';
import { defaultSettings, parseSettings, settingsOrDefault } from './schema.ts';

describe('parseSettings', () => {
  it('(happy) 5 種類の sounds とフラグを持つ文書 → 入力値がそのまま返る', () => {
    const overrides: SettingsOverride = {
      enabled: false,
      notifications: false,
      sounds: {
        permission: 'Basso',
        question: 'Blow',
        done: 'Ping',
        commit: 'Glass',
        compact: 'Pop',
      },
    };

    expect(parseSettings(aSettingsText(overrides))).toEqual({
      kind: 'ok',
      settings: aSettings(overrides),
    });
  });

  it('(empty) 空の文書 → defaultSettings() が返る', () => {
    expect(parseSettings('{}')).toEqual({ kind: 'ok', settings: defaultSettings() });
  });

  it('(error) enabled が文字列 → broken を返す', () => {
    expect(parseSettings(JSON.stringify({ enabled: 'yes' })).kind).toBe('broken');
  });

  it('(error) sounds.permission が数値 → broken を返す', () => {
    expect(parseSettings(JSON.stringify({ sounds: { permission: 7 } })).kind).toBe('broken');
  });

  it('(happy) 未知のキーを持つ文書 → 未知のキーを無視して既定と入力値を返す', () => {
    const expected = aSettings({ enabled: false, sounds: { commit: 'Basso' } });
    const document = { ...expected, unknown: 1, sounds: { commit: 'Basso' } };

    expect(parseSettings(JSON.stringify(document))).toEqual({ kind: 'ok', settings: expected });
  });
});

describe('settingsOrDefault', () => {
  it('(error) broken の読み → defaultSettings() を返す', () => {
    const broken = { kind: 'broken', reason: 'sound-notify settings: must be an object' } as const;

    expect(settingsOrDefault(broken)).toEqual(defaultSettings());
  });

  it('(happy) ok の読み → その設定をそのまま返す', () => {
    const settings = aSettings({ enabled: false });

    expect(settingsOrDefault({ kind: 'ok', settings })).toBe(settings);
  });
});
