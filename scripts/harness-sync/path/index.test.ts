/**
 * `scripts/harness-sync/path/index.mjs` の振る舞いを fake root で試す。
 *
 * `resolvePath` は純粋に `~` と相対を開いて絶対パスを返す。
 * `resolveStarter` は存在を確認して `self` か `other` を返す。
 */

import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { tempDir } from '../../../test/temp-dir.ts';
import { resolvePath, resolveStarter, toHome } from './index.mjs';

describe('resolvePath', () => {
  it('happy: ~/starter → home の下の starter', () => {
    const home = toHome(tempDir());
    expect(resolvePath(tempDir(), '~/starter', home)).toBe(join(home, 'starter'));
  });

  it('happy: ~foo → home の下の foo', () => {
    const home = toHome(tempDir());
    expect(resolvePath(tempDir(), '~foo', home)).toBe(join(home, 'foo'));
  });

  it('boundary: 裸の ~ → home', () => {
    const home = toHome(tempDir());
    expect(resolvePath(tempDir(), '~', home)).toBe(resolve(home));
  });

  it('happy: ../starter → root からの絶対パス', () => {
    const root = tempDir();
    expect(resolvePath(root, '../starter', toHome(tempDir()))).toBe(resolve(root, '../starter'));
  });

  it('happy: sub → root からの絶対パス', () => {
    const root = tempDir();
    expect(resolvePath(root, 'sub', toHome(tempDir()))).toBe(resolve(root, 'sub'));
  });

  it('happy: 絶対の starter → そのパス', () => {
    const target = tempDir();
    expect(resolvePath(tempDir(), target, toHome(tempDir()))).toBe(resolve(target));
  });
});

describe('resolveStarter', () => {
  it('happy: ルートと同じ starter → self', () => {
    const root = tempDir();
    expect(resolveStarter(root, root, toHome(tempDir()))).toEqual({
      kind: 'self',
      path: resolve(root),
    });
  });

  it('happy: ルートと違う starter → other', () => {
    const origin = tempDir();
    const local = tempDir();
    expect(resolveStarter(local, origin, toHome(tempDir()))).toEqual({
      kind: 'other',
      path: resolve(origin),
    });
  });

  it('error: 存在しない starter → 1 行のエラー', () => {
    const local = tempDir();
    const missing = join(local, 'no-such-starter');
    let message = '';
    try {
      resolveStarter(local, missing, toHome(tempDir()));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain(missing);
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('happy: ~で home を指す starter → other', () => {
    const home = toHome(tempDir());
    const root = tempDir();
    expect(resolveStarter(root, '~', home)).toEqual({
      kind: 'other',
      path: resolve(home),
    });
  });

  it('error: ~経由で存在しない starter → 1 行のエラー', () => {
    const home = toHome(tempDir());
    const root = tempDir();
    const missing = join(home, 'no-such-starter');
    let message = '';
    try {
      resolveStarter(root, '~/no-such-starter', home);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain(missing);
    expect(message.trim().split('\n')).toHaveLength(1);
  });
});

describe('toHome', () => {
  it('error: 相対の home → 1 行のエラー', () => {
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
