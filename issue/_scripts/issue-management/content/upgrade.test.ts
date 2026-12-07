import { expect, it } from 'vitest';
import { isUpgradeIssue } from './upgrade.ts';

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
