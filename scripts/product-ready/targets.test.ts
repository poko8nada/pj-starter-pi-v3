/**
 * `scripts/product-ready/targets.mjs` の `plan` と `skeletonFor` の振る舞いを試す。
 *
 * ツリーは `tempDir()` で作り、記録の初期化は管理側に問い合わせる。
 * 入口 `index.mjs` の通しは `index.test.ts` で試す。
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFile } from '../../test/scripts.fixture.ts';
import { tempDir } from '../../test/temp-dir.fixture.ts';
import { issueAt } from './product-ready.fixture.ts';
import { plan, skeletonFor } from './targets.mjs';

describe('plan', () => {
  it('(empty) 記録領域がない → 削除対象を返さない', () => {
    const root = tempDir();
    expect(plan(root)).toEqual([]);
  });

  it('(happy) 記録領域に記録がある → 記録全体の削除1行だけを返す', () => {
    const root = tempDir();
    const at = issueAt('01not_yet');
    mkdirSync(join(root, at), { recursive: true });
    expect(plan(root)).toEqual([{ action: 'remove', label: 'issues' }]);
  });

  it('(boundary) 記録領域が空のフォルダとして存在する → 削除対象を返す', () => {
    const root = tempDir();
    mkdirSync(join(root, 'issue', 'records'), { recursive: true });
    expect(plan(root)).toEqual([{ action: 'remove', label: 'issues' }]);
  });

  it("(happy) plan(root, 'issues') → issuesの行だけ", () => {
    const root = tempDir();
    const at = issueAt('01not_yet');
    mkdirSync(join(root, at), { recursive: true });
    expect(plan(root, 'issues')).toEqual([{ action: 'remove', label: 'issues' }]);
  });

  it('(empty) 知らないlabelのonly → []', () => {
    const root = tempDir();
    const at = issueAt('01not_yet');
    mkdirSync(join(root, at), { recursive: true });
    expect(plan(root, 'harness')).toEqual([]);
  });

  it('(empty) 何も無いroot → []', () => {
    const root = tempDir();
    expect(plan(root)).toEqual([]);
  });
});

describe('replace', () => {
  it('(happy) ROADMAP.mdがある → 差し替える1行とそのテンプレート', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', '');
    writeFile(root, 'rules/roadmap.md', '');
    const found = plan(root);
    expect(found).toEqual([
      { action: 'replace', label: 'replace', at: 'ROADMAP.md', path: join(root, 'ROADMAP.md') },
    ]);
    expect(skeletonFor(root, 'ROADMAP.md')).toEqual({
      file: 'rules/roadmap.md',
      heading: '## Skeleton',
    });
  });

  it('(happy) DEFINITION.md があっても差し替え対象に含めない', () => {
    const root = tempDir();
    writeFile(root, 'DEFINITION.md', '記入済み');
    expect(plan(root, 'replace')).toEqual([]);
    expect(() => skeletonFor(root, 'DEFINITION.md')).toThrow('no skeleton for: DEFINITION.md');
  });

  it('(happy) issue1件とROADMAPありでonlyがreplace → ROADMAP行だけ', () => {
    const root = tempDir();
    const at = issueAt('01not_yet');
    mkdirSync(join(root, at), { recursive: true });
    writeFile(root, 'ROADMAP.md', '');
    expect(plan(root, 'replace')).toEqual([
      {
        action: 'replace',
        label: 'replace',
        at: 'ROADMAP.md',
        path: join(root, 'ROADMAP.md'),
      },
    ]);
  });

  it('(empty) ROADMAP.mdが無い → 差し替える行を返さない', () => {
    const root = tempDir();
    writeFile(root, 'rules/roadmap.md', '');
    expect(plan(root, 'replace')).toEqual([]);
  });

  it('(error) テンプレートのファイルが無い → そのパスを入れて投げる', () => {
    const root = tempDir();
    writeFile(root, 'ROADMAP.md', '');
    expect(() => skeletonFor(root, 'ROADMAP.md')).toThrow(/rules\/roadmap\.md/);
  });
});
