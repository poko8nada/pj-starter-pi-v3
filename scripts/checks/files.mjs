// チェックが扱うコードファイルの収集と、コマンドライン引数のパス解決を行う。
import * as fs from 'node:fs';
import * as path from 'node:path';

/** lint 対象の拡張子である。 */
const CODE_EXTENSIONS = new Set(['.js', '.jsx', '.ts', '.tsx', '.mts', '.cts', '.mjs', '.cjs']);
const SKIP_DIRS = new Set(['node_modules', 'dist', '.next', '.git']);

/**
 * ルートの下からコードファイルを集める。
 * @param {string} root
 * @returns {readonly string[]} root からの相対パス（/ 区切り）
 */
export function collectFiles(root) {
  const out = [];
  const stack = [{ dir: root, rel: '' }];
  while (stack.length > 0) {
    const cur = stack.pop();
    if (!cur) {
      continue;
    }
    const entries = fs.readdirSync(cur.dir, { withFileTypes: true });
    for (const entry of entries) {
      const name = entry.name;
      const rel = cur.rel === '' ? name : `${cur.rel}/${name}`;
      if (entry.isSymbolicLink()) {
        let stat = null;
        try {
          stat = fs.statSync(path.join(cur.dir, name));
        } catch {
          continue;
        }
        if (stat.isDirectory()) {
          continue;
        }
        if (stat.isFile() && CODE_EXTENSIONS.has(path.extname(name))) {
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
      if (entry.isFile() && CODE_EXTENSIONS.has(path.extname(name))) {
        out.push(rel);
      }
    }
  }
  out.sort();
  return out;
}

/**
 * 引数のパスを、存在するコードファイルの相対パスに解決する。無いパスは飛ばし、ファイルでないパスは投げる。
 * @param {string} root
 * @param {readonly string[]} paths
 * @returns {readonly string[]}
 */
export function resolveTargets(root, paths) {
  const out = [];
  for (const p of paths) {
    const abs = path.isAbsolute(p) ? p : path.join(root, p);
    if (!fs.existsSync(abs)) {
      continue;
    }
    if (!fs.statSync(abs).isFile()) {
      throw new Error(`not a file: ${p}`);
    }
    if (!CODE_EXTENSIONS.has(path.extname(abs))) {
      continue;
    }
    out.push(path.relative(root, abs).split(path.sep).join('/'));
  }
  out.sort();
  return out;
}
