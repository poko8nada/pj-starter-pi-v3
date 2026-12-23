// 検査が扱うコードファイルの収集と、コマンドライン引数のパス解決を行う。
import * as fs from 'node:fs';
import * as path from 'node:path';

/** コードファイルの拡張子である。 */
const CODE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.mjs', '.cjs']);

/** コードファイルかどうかを判定する。 */
export function isCodeFile(file: string): boolean {
  return CODE_EXTENSIONS.has(path.extname(file).toLowerCase());
}
/** 探索しないディレクトリの名前である。 */
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', '.git']);

/**
 * ルートの下からコードファイルを集める。
 * @param root 探索するルートの絶対パス
 * @returns ルートからの相対パス（/ 区切り）
 */
export function collectFiles(root: string): readonly string[] {
  const out: string[] = [];
  const stack: { readonly dir: string; readonly rel: string }[] = [{ dir: root, rel: '' }];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (cur === undefined) {
      continue;
    }
    const entries = fs.readdirSync(cur.dir, { withFileTypes: true });
    for (const entry of entries) {
      const name = entry.name;
      const rel = cur.rel === '' ? name : `${cur.rel}/${name}`;
      if (entry.isSymbolicLink()) {
        let stat: fs.Stats | null = null;
        try {
          stat = fs.statSync(path.join(cur.dir, name));
        } catch {
          continue;
        }
        if (stat.isDirectory()) {
          continue;
        }
        if (stat.isFile() && isCodeFile(name)) {
          out.push(rel);
        }
        continue;
      }
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(name)) {
          continue;
        }
        stack.push({ dir: path.join(cur.dir, name), rel });
        continue;
      }
      if (entry.isFile() && isCodeFile(name)) {
        out.push(rel);
      }
    }
  }
  out.sort();
  return out;
}

/**
 * 引数のパスを、存在するコードファイルの相対パスに解決する。無いパスは飛ばし、ファイルでないパスは投げる。
 * @param root ルートの絶対パス
 * @param paths 指定されたパス（相対または絶対）
 * @returns ルートからの相対パス（/ 区切り）
 */
export function resolveTargets(root: string, paths: readonly string[]): readonly string[] {
  const out: string[] = [];
  for (const p of paths) {
    const abs = path.isAbsolute(p) ? p : path.join(root, p);
    if (!fs.existsSync(abs)) {
      continue;
    }
    if (!fs.statSync(abs).isFile()) {
      throw new Error(`not a file: ${p}`);
    }
    if (!isCodeFile(abs)) {
      continue;
    }
    out.push(path.relative(root, abs).split(path.sep).join('/'));
  }
  out.sort();
  return out;
}
