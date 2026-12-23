import { expect, it } from 'vitest';
import { isUpgradeIssue, upgradeHeaderLength } from './upgrade.ts';

it('(boundary) 通常 issue の本文中に種別マーカーを引用 → upgrade 専用と判別しない', () => {
  const referenced = [
    '# 通常 issue:mid',
    '',
    '## Purpose & Description',
    '',
    '```md',
    '<!-- issue-kind: upgrade -->',
    '```',
  ].join('\n');

  expect(isUpgradeIssue(referenced)).toBe(false);
});

it('(happy) タイトル直後に種別マーカーがある本文 → upgrade 専用で、マーカーは3行目までを占める', () => {
  const upgrade = [
    '# 依存更新:mid',
    '',
    '<!-- issue-kind: upgrade -->',
    '',
    '## Purpose & Description',
  ].join('\n');

  expect(isUpgradeIssue(upgrade)).toBe(true);
  expect(upgradeHeaderLength(upgrade)).toBe(3);
});
