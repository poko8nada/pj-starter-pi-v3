import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolvePath } from './path.ts';

const ROOT = '/work/product';
const HOME = '/home/owner';

describe('resolvePath', () => {
  it('~ だけを指定する → ホームディレクトリ自身を指す', () => {
    expect(resolvePath(ROOT, '~', HOME)).toBe(resolve(HOME));
  });

  it('~/ 配下を指定する → ホームディレクトリの下に解決する', () => {
    expect(resolvePath(ROOT, '~/starter', HOME)).toBe(resolve(HOME, 'starter'));
  });

  it('~ に似た名前を指定する → ホームとして展開せずプロダクト相対で解決する', () => {
    expect(resolvePath(ROOT, '~starter', HOME)).toBe(resolve(ROOT, '~starter'));
  });

  it('~/ 配下の似た名前 → それぞれ別の場所に解決する', () => {
    expect(resolvePath(ROOT, '~/starter', HOME)).toBe(resolve(HOME, 'starter'));
    expect(resolvePath(ROOT, '~/starter-other', HOME)).toBe(resolve(HOME, 'starter-other'));
  });

  it('プロダクト相対の指定 → プロダクトのルートを基準に解決する', () => {
    expect(resolvePath(ROOT, '../starter', HOME)).toBe(resolve(ROOT, '../starter'));
  });

  it('絶対パスの指定 → プロダクトにもホームにも依存せず指定先を指す', () => {
    expect(resolvePath(ROOT, '/opt/starter', HOME)).toBe(resolve('/opt/starter'));
  });
});
