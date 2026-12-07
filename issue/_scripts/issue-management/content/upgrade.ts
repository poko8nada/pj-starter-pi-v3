/**
 * upgrade 専用 issue の種別と本文を扱う。
 */

import type { Priority } from './index.ts';

/** 作成する issue の種別 */
export type IssueKind = 'standard' | 'upgrade';

/** タイトル直後に置く種別マーカー。本文中の引用は種別として扱わない。 */
const MARKER = '<!-- issue-kind: upgrade -->';

/** レビューと監査の記録を置く見出し */
export const UPGRADE_REVIEW = '## Review & Audit';

/**
 * upgrade 専用 issue の初期本文を作る。
 * @param title issue のタイトル
 * @param priority 優先度
 * @returns 専用の本文
 */
export function scaffoldUpgrade(title: string, priority: Priority): string {
  return `# ${title}:${priority}

${MARKER}

## Target & Decisions

## Changes & Verification
`;
}

/**
 * タイトル直後のマーカーから upgrade 専用 issue か判別する。
 * @param body issue の本文
 * @returns upgrade 専用なら true
 */
export function isUpgradeIssue(body: string): boolean {
  const [title, blank, marker] = body.split(/\r?\n/, 3);
  return title.startsWith('# ') && blank === '' && marker === MARKER;
}
