/**
 * `scripts/harness-sync/path/index.mjs` の振る舞いを fake root で試す。
 *
 * `resolvePath` は純粋に `~` と相対を開いて絶対パスを返す。
 * `resolveStarter` は存在を確認して `self` か `other` を返す。
 */

import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.ts';
import { resolvePath, toHome } from './index.mjs';

describe('resolvePath', () => {
  it('(happy) ~/starter → home の下の starter', () => {
    const home = toHome(tempDir());
    expect(resolvePath(tempDir(), '~/starter', home)).toBe(join(home, 'starter'));
  });

  it('(boundary) 裸の ~ → home', () => {
    const home = toHome(tempDir());
    expect(resolvePath(tempDir(), '~', home)).toBe(resolve(home));
  });

  it('(happy) ../starter → root からの絶対パス', () => {
    const root = tempDir();
    expect(resolvePath(root, '../starter', toHome(tempDir()))).toBe(resolve(root, '../starter'));
  });

  it('(happy) 絶対の starter → そのパス', () => {
    const target = tempDir();
    expect(resolvePath(tempDir(), target, toHome(tempDir()))).toBe(resolve(target));
  });
});

describe('toHome', () => {
  it('(error) 相対の home → 1 行のエラー', () => {
    let message = '';
    try {
      toHome('relative');
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain('absolute');
    expect(message.trim().split('\n')).toHaveLength(1);
  });
});
