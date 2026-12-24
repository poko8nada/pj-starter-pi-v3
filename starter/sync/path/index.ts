// 相手のパスを解決する（`~` と相対を開く）。
import * as fs from 'node:fs';
import * as path from 'node:path';

/** ホームの絶対パス */
export type Home = string;

/**
 * 相手が自分か他かと、解決した絶対のパス
 *
 * - `self`: 実パスが自分のルートと同じ
 * - `other`: 別のディレクトリ
 */
export interface Starter {
  readonly kind: 'self' | 'other';
  readonly path: string;
}

/** ホームのパスを確かめる（絶対パスだけを受け取る） */
export function toHome(value: string): Home {
  if (!path.isAbsolute(value)) {
    throw new Error(`home must be an absolute path: ${value}`);
  }
  return value;
}

/** 相手のパスを、`~` と相対を解決する（副作用なし） */
export function resolvePath(root: string, starter: string, home: Home): string {
  let expanded = starter;
  if (expanded === '~') {
    expanded = home;
  } else if (expanded.startsWith('~/')) {
    expanded = path.join(home, expanded.slice(2));
  }
  const rootAbs = path.resolve(root);
  if (path.isAbsolute(expanded)) {
    return path.resolve(expanded);
  }
  return path.resolve(rootAbs, expanded);
}

/** 実パスで `parent` が `child` の祖先か（同じパスは含めない） */
function isAncestor(parent: string, child: string): boolean {
  const rel = path.relative(parent, child);
  return rel !== '' && rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel);
}

/** 存在とディレクトリを確かめる */
function requireDirectory(starterPath: string): void {
  let stat: fs.Stats;
  try {
    stat = fs.statSync(starterPath);
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      throw new Error(`no such directory: ${starterPath}`, { cause: error });
    }
    throw error;
  }
  if (!stat.isDirectory()) {
    throw new Error(`not a directory: ${starterPath}`);
  }
}

/**
 * 相手のパスを決め、実パスの関係を確認する。
 * 存在しない・ディレクトリでない・入れ子のルートは拒否する。
 */
export function resolveStarter(root: string, starter: string, home: Home): Starter {
  const starterPath = resolvePath(root, starter, home);
  requireDirectory(starterPath);
  const rootAbs = path.resolve(root);
  const rootReal = fs.realpathSync(rootAbs);
  const starterReal = fs.realpathSync(starterPath);
  if (starterReal === rootReal) {
    return { kind: 'self', path: starterPath };
  }
  if (isAncestor(rootReal, starterReal) || isAncestor(starterReal, rootReal)) {
    throw new Error(`the sync roots overlap: ${rootAbs} and ${starterPath}`);
  }
  return { kind: 'other', path: starterPath };
}
