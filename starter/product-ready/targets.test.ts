import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFile } from '../../tooling/test-support/file-tree.fixture.ts';
import { tempDir } from '../../tooling/test-support/temp-dir.fixture.ts';
import { issueAt } from './product-ready.fixture.ts';
import { plan, skeletonFor } from './targets.ts';

describe('plan', () => {
  it('(empty) 記録領域がない → 削除対象を返さない', () => {
    const root = tempDir();
    expect(plan(root)).toEqual([]);
  });

  it('(happy) 複数状態の記録がある → 記録専用領域全体の削除1行だけを返す', () => {
    const root = tempDir();
    writeFile(root, join(issueAt('01not_yet'), '261130_CIM_01.md'), '記録\n');
    writeFile(root, join(issueAt('10wip'), '261130_CIM_02.md'), '記録\n');
    writeFile(root, join(issueAt('30done'), '261130_CIM_03.md'), '記録\n');
    expect(plan(root)).toEqual([{ action: 'remove', label: 'issues' }]);
  });

  it('(happy) 記録と文書が存在し --only issues → 記録だけを対象にする', () => {
    const root = tempDir();
    writeFile(root, join(issueAt('01not_yet'), '261130_CIM_01.md'), '記録\n');
    writeFile(root, 'ROADMAP.md', '');
    writeFile(root, 'README.md', '');
    expect(plan(root, 'issues')).toEqual([{ action: 'remove', label: 'issues' }]);
  });

  it('(happy) 記録と文書が存在し --only replace → 文書だけを対象にする', () => {
    const root = tempDir();
    writeFile(root, join(issueAt('01not_yet'), '261130_CIM_01.md'), '記録\n');
    writeFile(root, 'ROADMAP.md', '');
    writeFile(root, 'README.md', '');
    writeFile(root, 'README.ja.md', '');
    expect(plan(root, 'replace')).toEqual([
      { action: 'replace', label: 'replace', at: 'ROADMAP.md', path: join(root, 'ROADMAP.md') },
      { action: 'replace', label: 'replace', at: 'README.md', path: join(root, 'README.md') },
      {
        action: 'replace',
        label: 'replace',
        at: 'README.ja.md',
        path: join(root, 'README.ja.md'),
      },
    ]);
  });

  it('(happy) 一部の置換対象文書が存在しない → 存在する文書だけを対象にする', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', '');
    writeFile(root, 'README.md', '');
    expect(plan(root, 'replace')).toEqual([
      { action: 'replace', label: 'replace', at: 'ROADMAP.md', path: join(root, 'ROADMAP.md') },
      { action: 'replace', label: 'replace', at: 'README.md', path: join(root, 'README.md') },
    ]);
  });

  it('(error) --onlyに未対応の値を指定する → 対象なしとして続行せず不正な指定として拒否する', () => {
    const root = tempDir();
    mkdirSync(join(root, issueAt('01not_yet')), { recursive: true });
    expect(() => plan(root, 'harness')).toThrow(/invalid value for --only/);
  });

  it('(happy) DEFINITION.md があっても差し替え対象に含めない', () => {
    const root = tempDir();
    writeFile(root, 'DEFINITION.md', '記入済み');
    expect(plan(root, 'replace')).toEqual([]);
    expect(() => skeletonFor(root, 'DEFINITION.md')).toThrow('no skeleton for: DEFINITION.md');
  });
});

describe('skeletonFor', () => {
  it('(happy) テンプレートがある → 対応するファイルと見出しを返す', () => {
    const root = tempDir();
    writeFile(root, 'rules/roadmap.md', '');
    writeFile(root, 'rules/readme.format.md', '');
    expect(skeletonFor(root, 'ROADMAP.md')).toEqual({
      file: 'rules/roadmap.md',
      heading: '## Skeleton',
    });
    expect(skeletonFor(root, 'README.md')).toEqual({
      file: 'rules/readme.format.md',
      heading: '## Skeleton',
    });
    expect(skeletonFor(root, 'README.ja.md')).toEqual({
      file: 'rules/readme.format.md',
      heading: '## Skeleton',
    });
  });

  it('(error) テンプレートのファイルが無い → そのパスを入れて投げる', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', '');
    expect(() => skeletonFor(root, 'ROADMAP.md')).toThrow(/rules\/roadmap\.md/);
  });
});
