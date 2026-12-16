// ハーネスの一覧を読む。
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as path from 'node:path';

/**
 * `harness.config.ts` の `sync` の形
 * @typedef {{ readonly starter: string, readonly copy: readonly string[], readonly push: readonly string[] }} HarnessList
 */

const require = createRequire(import.meta.url);

/**
 * 同期設定を読む。無い / 読めない / `starter` が文字列でない / `copy` が配列でない / `push` が配列でない → パスを入れた 1 つのエラーで投げる。
 * @param {string} root リポジトリのルート
 * @returns {HarnessList}
 */
export function readList(root) {
  const file = path.join(root, 'harness.config.ts');
  if (!fs.existsSync(file)) {
    throw new Error(`no such file: ${file}`);
  }
  let data;
  try {
    const loaded = require(file);
    data = loaded?.default?.sync;
  } catch (error) {
    throw new Error(`the sync configuration cannot be read: ${file}`, { cause: error });
  }
  if (typeof data !== 'object' || data === null) {
    throw new Error(`the sync configuration is invalid: ${file}`);
  }
  const starter = data.starter;
  if (typeof starter !== 'string' || starter === '') {
    throw new Error(`the sync configuration is invalid: ${file}`);
  }
  const copy = data.copy === undefined ? [] : data.copy;
  const push = data.push === undefined ? [] : data.push;
  if (!Array.isArray(copy) || !Array.isArray(push)) {
    throw new Error(`the sync configuration is invalid: ${file}`);
  }
  return { starter, copy, push };
}
