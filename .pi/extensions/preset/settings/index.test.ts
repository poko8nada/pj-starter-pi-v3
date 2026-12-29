import { describe, expect, it } from 'vitest';
import { readShortcut } from './index.ts';

/** 不正な指定から戻る既定のキー。実装の定数ではなく仕様の値で確かめる */
const DEFAULT_KEY = 'ctrl+alt+m';

describe('readShortcut', () => {
  it.each([
    { name: '修飾キー 1 つと文字', written: 'alt+z' },
    { name: '修飾キー 2 つと数字', written: 'ctrl+shift+1' },
    { name: '修飾キー 3 つと数字', written: 'ctrl+shift+alt+9' },
    { name: '修飾キー 4 つと文字', written: 'ctrl+shift+alt+super+m' },
  ])('$name → 指定したキーを受理する', ({ written }) => {
    expect(readShortcut(written)).toEqual({ kind: 'shortcut', shortcut: written });
  });

  it.each([
    { name: 'キーが大文字', written: 'ctrl+alt+P' },
    { name: 'キーが 2 文字', written: 'ctrl+alt+ab' },
    { name: 'キーが記号', written: 'ctrl+alt+@' },
    { name: 'キーが無い', written: 'ctrl+alt+' },
    { name: '修飾キーが未知', written: 'ctrl+hyper+m' },
    { name: '修飾キーが大文字', written: 'CTRL+alt+m' },
    { name: '修飾キーが無い', written: 'm' },
  ])('$name → 不正として既定のキーに戻す', ({ written }) => {
    expect(readShortcut(written)).toEqual({
      kind: 'fallback',
      written,
      shortcut: DEFAULT_KEY,
    });
  });
});
