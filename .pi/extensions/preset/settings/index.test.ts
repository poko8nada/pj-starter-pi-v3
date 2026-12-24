import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { aPreset, settingsText } from '../preset.fixture.ts';
import { DEFAULT_SHORTCUT, readSettings, readShortcut, settingsFileOf } from './index.ts';

describe('settingsFileOf', () => {
  it('(happy) 拡張のルート → 同じ .pi の config 配下の preset.json を返す', () => {
    const extensionDir = join('/repo', '.pi', 'extensions', 'preset');
    expect(settingsFileOf(extensionDir)).toBe(join('/repo', '.pi', 'config', 'preset.json'));
  });
});

describe('readShortcut', () => {
  it('(empty) 空と未指定 → 既定のキー', () => {
    expect([undefined, ''].map(readShortcut)).toEqual([
      { kind: 'shortcut', shortcut: DEFAULT_SHORTCUT },
      { kind: 'shortcut', shortcut: DEFAULT_SHORTCUT },
    ]);
  });

  it('(happy) 修飾キーを 3 つ使う指定 → そのキー', () => {
    expect(readShortcut('ctrl+shift+alt+p')).toEqual({
      kind: 'shortcut',
      shortcut: 'ctrl+shift+alt+p',
    });
  });

  it('(error) 修飾キーが重複 → 既定のキー', () => {
    expect(readShortcut('ctrl+ctrl+m')).toEqual({
      kind: 'fallback',
      written: 'ctrl+ctrl+m',
      shortcut: DEFAULT_SHORTCUT,
    });
  });

  it('(error) 修飾キーが未知 → 既定のキー', () => {
    expect(readShortcut('ctrl+hyper+m')).toEqual({
      kind: 'fallback',
      written: 'ctrl+hyper+m',
      shortcut: DEFAULT_SHORTCUT,
    });
  });

  it('(error) 修飾キーが多すぎる → 既定のキー', () => {
    expect(readShortcut('ctrl+shift+alt+super+ctrl+m')).toEqual({
      kind: 'fallback',
      written: 'ctrl+shift+alt+super+ctrl+m',
      shortcut: DEFAULT_SHORTCUT,
    });
  });
});

describe('readSettings', () => {
  it('(happy) 正しい本文 → 設定', () => {
    const preset = aPreset();
    expect(readSettings(settingsText([preset]))).toEqual({
      kind: 'settings',
      settings: { presets: [preset] },
    });
  });

  it('(error) JSON が壊れている → 構文の誤り', () => {
    expect(readSettings('{')).toEqual({ kind: 'failure', failure: { kind: 'invalid-json' } });
  });

  it('(error) 名前が空 → 形の誤り', () => {
    const read = readSettings(settingsText([aPreset({ name: '' })]));
    expect(read.kind === 'failure' && read.failure.kind).toBe('bad-shape');
  });

  it('(error) presets が無い → 形の誤り', () => {
    const read = readSettings(JSON.stringify({ shortcut: '' }));
    expect(read.kind === 'failure' && read.failure.kind).toBe('bad-shape');
  });
});
