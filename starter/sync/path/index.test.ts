/**
 * `starter/sync/path/index.ts` の振る舞いを一時ディレクトリで試す。
 *
 * `resolvePath` は `~` と相対を開いて絶対パスを返し、`resolveStarter` は存在・ディレクトリ・
 * 実パスの親子関係を確かめて `self` か `other` を返す。
 */

import { chmodSync, mkdirSync, symlinkSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../tooling/test-support/file-tree.fixture.ts';
import { tempDir } from '../../../tooling/test-support/temp-dir.fixture.ts';
import { resolvePath, resolveStarter, toHome } from './index.ts';

describe('resolvePath', () => {
  it('(happy) ホーム配下の相対位置を~/で指定した → 指定したホーム配下の絶対パスになる', () => {
    const home = toHome(tempDir());
    expect(resolvePath(tempDir(), '~/starter', home)).toBe(join(home, 'starter'));
  });

  it('(boundary) 同期相手に~だけを指定した → ホームディレクトリ自体を指す', () => {
    const home = toHome(tempDir());
    expect(resolvePath(tempDir(), '~', home)).toBe(resolve(home));
  });

  it('(happy) starterに../starterを指定した → プロダクトのルートを基準に解決する', () => {
    const root = fakeRoot();
    const home = toHome(tempDir());
    mkdirSync(join(root, 'starter', 'config'), { recursive: true });
    expect(resolvePath(root, '../starter', home)).toBe(resolve(root, '../starter'));
  });

  it('(happy) starterに絶対パスを指定した → 作業ディレクトリに左右されず指定先を指す', () => {
    const target = tempDir();
    expect(resolvePath(fakeRoot(), target, toHome(tempDir()))).toBe(resolve(target));
  });
});

describe('toHome', () => {
  it('(error) ホームが相対パスで渡された → 不正なホームとして拒否する', () => {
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

describe('resolveStarter', () => {
  it('(boundary) 別々のルートの名前が前方一致する → 兄弟ディレクトリを親子と誤判定しない', () => {
    const base = fakeRoot();
    const root = join(base, 'work');
    const sibling = join(base, 'work-other');
    mkdirSync(root);
    mkdirSync(sibling);
    expect(resolveStarter(root, sibling, toHome(base))).toEqual({
      kind: 'other',
      path: resolve(sibling),
    });
  });

  it('(happy) リンク経由で自身のルートを指定した → 同じ実体として判定する', () => {
    const base = fakeRoot();
    const root = join(base, 'root');
    const link = join(base, 'link');
    mkdirSync(root);
    symlinkSync(root, link, 'dir');
    expect(resolveStarter(root, link, toHome(base)).kind).toBe('self');
  });

  it('(happy) ホームとプロダクトが独立している → 別の同期相手として扱う', () => {
    const home = fakeRoot();
    const root = fakeRoot();
    expect(resolveStarter(root, '~', toHome(home))).toEqual({
      kind: 'other',
      path: resolve(home),
    });
  });

  it('(error) 同期相手に通常ファイルを指定した → ディレクトリではないため拒否する', () => {
    const root = fakeRoot();
    const file = writeFile(root, 'starter.txt');
    expect(() => resolveStarter(root, file, toHome(root))).toThrow(/not a directory/u);
  });

  it('(error) 同期相手が存在しない → 存在しない場所と no such directory を示す1行エラーになる', () => {
    const root = fakeRoot();
    const missing = join(root, 'no-such-starter');
    let message = '';
    try {
      resolveStarter(root, missing, toHome(root));
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    expect(message).toContain(missing);
    expect(message).toContain('no such directory');
    expect(message.trim().split('\n')).toHaveLength(1);
  });

  it('(error) 同期相手の確認で権限エラーになる → 存在しない扱いにせず元のエラーを投げる', () => {
    const base = fakeRoot();
    const locked = join(base, 'locked');
    const child = join(locked, 'child');
    mkdirSync(child, { recursive: true });
    chmodSync(locked, 0o000);
    try {
      let message = '';
      try {
        resolveStarter(base, child, toHome(base));
      } catch (error) {
        message = error instanceof Error ? error.message : String(error);
      }
      expect(message).not.toContain('no such directory');
      expect(message).toMatch(/EACCES|permission denied/u);
    } finally {
      chmodSync(locked, 0o755);
    }
  });

  it('(boundary) 実パスで一方が他方の祖先になる → リンク経由を含め入れ子のルートを拒否する', () => {
    const base = fakeRoot();
    const parent = join(base, 'starter');
    const child = join(parent, 'product');
    const link = join(base, 'link');
    const deep = join(child, 'deep');
    mkdirSync(deep, { recursive: true });
    symlinkSync(child, link, 'dir');
    expect(() => resolveStarter(child, parent, toHome(base))).toThrow(/overlap/u);
    expect(() => resolveStarter(parent, child, toHome(base))).toThrow(/overlap/u);
    expect(() => resolveStarter(parent, link, toHome(base))).toThrow(/overlap/u);
    expect(() => resolveStarter(deep, parent, toHome(base))).toThrow(/overlap/u);
    expect(() => resolveStarter(parent, deep, toHome(base))).toThrow(/overlap/u);
  });
});
