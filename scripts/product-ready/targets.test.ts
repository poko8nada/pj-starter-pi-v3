/**
 * `scripts/product-ready/targets.mjs` の `plan`、`skeletonFor`、`remove` の振る舞いを試す。
 *
 * ツリーは `tempDir()` で作り、issue のディレクトリとテンプレートを置く。
 * 入口 `index.mjs` の通しは `index.test.ts` で試す。
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { writeFile } from '../../test/scripts.fixture.ts';
import { tempDir } from '../../test/temp-dir.ts';
import { issueAt, makeIssueDirs } from './product-ready.fixture.ts';
import { plan, remove, skeletonFor } from './targets.mjs';

describe('plan', () => {
  it('(happy) issueに2件と_scriptsがある → 2件を集め_scriptsは入れない', () => {
    const names = makeIssueDirs();
    const root = tempDir();
    for (const name of names) {
      mkdirSync(join(root, issueAt(name)), { recursive: true });
    }
    mkdirSync(join(root, issueAt('_scripts')), { recursive: true });
    const found = plan(root);
    expect(found).toHaveLength(names.length);
    for (const name of names) {
      const at = issueAt(name);
      expect(found).toContainEqual({ action: 'remove', label: 'issues', at, path: join(root, at) });
    }
  });

  it("(happy) plan(root, 'issues') → issuesの行だけ", () => {
    const only = 'issues';
    const name = '01not_yet';
    const root = tempDir();
    mkdirSync(join(root, issueAt(name)), { recursive: true });
    const at = issueAt(name);
    expect(plan(root, only)).toEqual([{ action: 'remove', label: only, at, path: join(root, at) }]);
  });

  it('(empty) 知らないlabelのonly → []', () => {
    const unknown = 'harness';
    const root = tempDir();
    mkdirSync(join(root, issueAt('01not_yet')), { recursive: true });
    expect(plan(root, unknown)).toEqual([]);
  });

  it('(empty) 何も無いroot → []', () => {
    const root = tempDir();
    expect(plan(root)).toEqual([]);
  });

  it('(happy) 作った順が逆でも → planがat昇順で返す', () => {
    const names = ['b', 'a'];
    const root = tempDir();
    for (const name of names) {
      mkdirSync(join(root, issueAt(name)), { recursive: true });
    }
    const found = plan(root);
    const sorted = [...names].toSorted();
    expect(found).toEqual(
      sorted.map((name) => {
        const at = issueAt(name);
        return { action: 'remove', label: 'issues', at, path: join(root, at) };
      }),
    );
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
      part: { kind: 'whole' },
    });
  });

  it('(happy) DEFINITION.mdとテンプレートあり → sectionsでProduct/Whatのskeleton', () => {
    const root = tempDir();
    writeFile(root, 'DEFINITION.md', '');
    writeFile(root, 'rules/definition.format.md', '');
    expect(skeletonFor(root, 'DEFINITION.md')).toEqual({
      file: 'rules/definition.format.md',
      heading: '## Skeleton',
      part: { kind: 'sections', headings: ['## Product', '### What'] },
    });
  });

  it('(happy) issue1件とROADMAPありでonlyがreplace → ROADMAP行だけ', () => {
    const root = tempDir();
    mkdirSync(join(root, issueAt('01not_yet')), { recursive: true });
    writeFile(root, 'ROADMAP.md', '');
    const found = plan(root, 'replace');
    expect(found.map((entry) => entry.at)).toEqual(['ROADMAP.md']);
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

describe('remove', () => {
  it('(happy) issueに1件 → 消したatを返す', () => {
    const root = tempDir();
    mkdirSync(join(root, issueAt('01not_yet')), { recursive: true });
    const removing = plan(root).filter((entry) => entry.action === 'remove');
    expect(remove(removing)).toEqual(removing.map((entry) => entry.at));
    expect(plan(root)).toEqual([]);
    expect(remove(removing)).toEqual([]);
  });
});
