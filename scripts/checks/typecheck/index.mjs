// すべての型チェックを回す。
// 使い方: node scripts/checks/typecheck/index.mjs
// 仕組み: ルートの下で tsconfig.json を持つディレクトリを探し（node_modules と .git を除く）、
// それぞれに tsc -p --noEmit を回す。ルートは最初に回す
import { spawnSync } from 'node:child_process';
import * as fs from 'node:fs';
import * as path from 'node:path';

/** 探索しないディレクトリの名 */
const SKIP = new Set(['node_modules', '.git']);

const root = process.cwd();
const bin = path.join(root, 'node_modules', '.bin', 'tsc');

/**
 * tsconfig.json を持つディレクトリを、ルートからの相対パスで返す（副作用なし）。ルートは '' で表す。
 * @param {string} dir 探索する絶対パス
 * @param {string} rel ルートからの相対パス
 * @returns {readonly string[]}
 */
function findConfigDirs(dir, rel) {
  /** @type {string[]} */
  const found = fs.existsSync(path.join(dir, 'tsconfig.json')) ? [rel] : [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    if (!entry.isDirectory() || SKIP.has(entry.name)) {
      continue;
    }
    const name = rel === '' ? entry.name : path.join(rel, entry.name);
    found.push(...findConfigDirs(path.join(dir, entry.name), name));
  }
  return found;
}

const places = findConfigDirs(root, '').toSorted((a, b) => (a < b ? -1 : a > b ? 1 : 0));

if (places.length === 0) {
  console.error('no tsconfig.json found');
  process.exit(1);
}

let failed = false;
for (const place of places) {
  const tsconfig = path.join(root, place, 'tsconfig.json');
  const name = place === '' ? 'root' : place;
  const result = spawnSync(bin, ['-p', tsconfig, '--noEmit'], { stdio: 'inherit' });
  if (result.error) {
    console.error(`[typecheck] Failed to run tsc: ${result.error.message}`);
    console.log(`${name}: failed`);
    failed = true;
    continue;
  }
  if (result.status !== 0) {
    console.log(`${name}: failed`);
    failed = true;
    continue;
  }
  console.log(`${name}: ok`);
}

process.exit(failed ? 1 : 0);
