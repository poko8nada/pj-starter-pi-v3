/**
 * 一時テスト支援が、独立して起動したテストで複数の一時ルートの内容を混ぜず、
 * テスト終了後に作った一時領域だけを片付けることを確かめる。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fakeRoot, linkNodeModule, writeFile } from './file-tree.fixture.ts';

const ROOT = process.cwd();
const VITEST = join(ROOT, 'node_modules', '.bin', 'vitest');
const FIXTURE_DIR = fileURLToPath(new URL('./', import.meta.url));

const CHILD_TEST = `import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { expect, it } from 'vitest';
import { fakeRoot, writeFile } from './tooling/test-support/file-tree.fixture.ts';

it('(happy) 複数の一時ルートに同じ相対パスを書く → 内容が混ざらず、終了後に作成分が消える', () => {
  const first = fakeRoot();
  const second = fakeRoot();
  const rel = 'nested/value.txt';
  writeFile(first, rel, 'first\\n');
  writeFile(second, rel, 'second\\n');
  expect(readFileSync(join(first, rel), 'utf8')).toBe('first\\n');
  expect(readFileSync(join(second, rel), 'utf8')).toBe('second\\n');
  writeFileSync(process.env.MANIFEST ?? '', JSON.stringify([first, second]));
});
`;

function tempProject(): { readonly root: string; readonly manifest: string } {
  const root = fakeRoot();
  const manifest = join(fakeRoot(), 'created.json');
  linkNodeModule(root, 'vitest');
  writeFile(root, 'package.json', '{"type":"module"}\n');
  for (const fixture of ['temp-dir.fixture.ts', 'file-tree.fixture.ts']) {
    writeFile(
      root,
      join('tooling', 'test-support', fixture),
      readFileSync(join(FIXTURE_DIR, fixture), 'utf8'),
    );
  }
  writeFile(root, 'workspaces.test.ts', CHILD_TEST);
  return { root, manifest };
}

describe('共通テスト支援', () => {
  it('(happy) 一時プロジェクトで複数の一時ルートへ同じ相対パスを書くテストを独立して実行する → 内容は混ざらず、終了後に作成分だけが片付く', () => {
    const { root, manifest } = tempProject();
    writeFile(root, 'keep.txt', 'keep\n');
    const result = spawnSync(VITEST, ['run', '--root', root], {
      cwd: ROOT,
      encoding: 'utf8',
      env: { ...process.env, MANIFEST: manifest },
    });

    expect(result.status).toBe(0);
    const created: unknown = JSON.parse(readFileSync(manifest, 'utf8'));
    if (
      !Array.isArray(created) ||
      !created.every((value): value is string => typeof value === 'string')
    ) {
      throw new Error('manifest must be an array of paths');
    }
    expect(created).toHaveLength(2);
    expect(new Set(created).size).toBe(2);
    for (const dir of created) {
      expect(existsSync(dir)).toBe(false);
    }
    expect(existsSync(join(root, 'keep.txt'))).toBe(true);
  });
});
