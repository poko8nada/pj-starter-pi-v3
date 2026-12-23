import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { hasRecords, initializeRecords } from '../../issue/management/index.ts';

/** テンプレートの出所 */
/** @typedef {{ readonly file: string, readonly heading: string }} Skeleton */

/** 消す対象の 1 行 */
/** @typedef {{ readonly action: 'remove', readonly label: 'issues' }} RemoveTarget */

/** テンプレートに差し替える対象の 1 行 */
/** @typedef {{ readonly action: 'replace', readonly label: string, readonly at: string }} ReplaceTarget */

/** 見つけた 1 行 */
/** @typedef {(RemoveTarget | (ReplaceTarget & { readonly path: string }))} FoundEntry */

/** 表示する 1 行 */
/** @typedef {{ readonly label: string, readonly verb: 'remove' | 'replace', readonly detail?: string }} Label */

/** スターターだけの物のうち、消す物。記録の初期化は管理側に依頼する */
export const REMOVE_TARGETS = [{ action: 'remove', label: 'issues' }];

/** スターターだけの物のうち、テンプレートに差し替える物 */
export const REPLACE_TARGETS = [
  { action: 'replace', label: 'replace', at: 'ROADMAP.md' },
  { action: 'replace', label: 'replace', at: 'README.md' },
  { action: 'replace', label: 'replace', at: 'README.ja.md' },
];

/** 表示する並び */
export const LABELS = [
  {
    label: 'issues',
    verb: 'remove',
    detail: 'the whole issue records will be removed.',
  },
  {
    label: 'replace',
    verb: 'replace',
    detail: 'these files will be replaced from rules/ templates.',
  },
];

/** 何もしない label に付ける動詞 */
const FALLBACK_VERB = 'remove';

/**
 * テンプレートを組み立てる（副作用なし）。`file` か `heading` が空なら投げる。
 *
 * @param {string} file テンプレートを持つファイル（ルートからのパス）
 * @param {string} heading その中の見出し
 * @returns {Skeleton}
 */
export function skeleton(file, heading) {
  if (file === '' || heading === '') {
    throw new Error(`a skeleton needs a file and a heading: ${file} / ${heading}`);
  }
  return { file, heading };
}

/** 差し替える対象ごとのテンプレート */
const SKELETONS = new Map([
  ['ROADMAP.md', skeleton('rules/roadmap.md', '## Skeleton')],
  ['README.md', skeleton('rules/readme.format.md', '## Skeleton')],
  ['README.ja.md', skeleton('rules/readme.format.md', '## Skeleton')],
]);

/**
 * `at` のテンプレートを返す（副作用なし）。表に無ければ投げ、テンプレートのファイルが `root` の下に無ければそのパスを入れて投げる。
 *
 * @param {string} root リポジトリのルート
 * @param {string} at 差し替える対象
 * @returns {Skeleton}
 */
export function skeletonFor(root, at) {
  const found = SKELETONS.get(at);
  if (found === undefined) {
    throw new Error(`no skeleton for: ${at}`);
  }
  const path = join(root, found.file);
  if (!existsSync(path)) {
    throw new Error(`no skeleton file: ${path}`);
  }
  return found;
}

/**
 * 消す物と差し替える物を集める（副作用なし）。記録の初期化は管理側に記録専用領域の有無だけを聞き、保存先を探索しない。
 *
 * @param {string} root リポジトリのルート
 * @param {string} [only] 絞る label（undefined なら全行）
 * @returns {readonly FoundEntry[]} 見つけた物
 */
export function plan(root, only) {
  if (!existsSync(root)) {
    throw new Error(`no such directory: ${root}`);
  }
  const rows = [...REMOVE_TARGETS, ...REPLACE_TARGETS].filter(
    (row) => only === undefined || row.label === only,
  );
  /** @type {FoundEntry[]} */
  const out = [];
  for (const row of rows) {
    if (row.action === 'remove') {
      if (hasRecords(root)) {
        out.push({ action: 'remove', label: row.label });
      }
      continue;
    }
    if (!existsSync(join(root, row.at))) {
      continue;
    }
    out.push({ action: 'replace', label: row.label, at: row.at, path: join(root, row.at) });
  }
  return out;
}

/**
 * 消す物を消す（副作用）。記録の初期化は管理側に依頼する。無い物は飛ばす。
 *
 * @param {string} root リポジトリのルート
 * @param {readonly FoundEntry[]} entries 消す物
 * @returns {readonly string[]} 初期化した物の label
 */
export function remove(root, entries) {
  const removed = [];
  for (const entry of entries) {
    if (entry.action !== 'remove') {
      continue;
    }
    initializeRecords(root);
    removed.push(entry.label);
  }
  return removed;
}

/**
 * 表示する label（一覧の順、重複なし）。only があればその 1 つ。
 *
 * @param {string} [only] 絞る label（undefined なら全 label）
 * @returns {readonly Label[]} label
 */
export function labels(only) {
  if (only !== undefined) {
    const known = LABELS.find((item) => item.label === only);
    return [known ?? { label: only, verb: FALLBACK_VERB }];
  }
  return [...LABELS];
}
