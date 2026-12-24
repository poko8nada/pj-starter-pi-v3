/**
 * `temp-dir.fixture.ts` がテストファイルごとに作った一時領域を `afterEach` で片付けることを、
 * 一時プロジェクトのテストを独立して実行して確かめる。
 */
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { fakeRoot, linkNodeModule, writeFile } from './file-tree.fixture.ts';

const ROOT = process.cwd();
const VITEST = join(ROOT, 'node_modules', '.bin', 'vitest');
const FIXTURE = fileURLToPath(new URL('./temp-dir.fixture.ts', import.meta.url));

const CHILD_TEST = `import { writeFileSync } from 'node:fs';
import { expect, it } from 'vitest';
import { tempDir } from './tooling/test-support/temp-dir.fixture.ts';

it('(happy) 一時プロジェクトで複数の作業領域を作る → それぞれ別のパスが返る', () => {
  const first = tempDir('temp-dir-first-');
  const second = tempDir('temp-dir-second-');
  writeFileSync(process.env.MANIFEST ?? '', JSON.stringify([first, second]));
  expect(first).not.toBe(second);
});
`;

function tempProject(): { readonly root: string; readonly manifest: string } {
  const root = fakeRoot();
  const manifest = join(fakeRoot(), 'created.json');
  linkNodeModule(root, 'vitest');
  writeFile(root, 'package.json', '{"type":"module"}\n');
  writeFile(
    root,
    join('tooling', 'test-support', 'temp-dir.fixture.ts'),
    readFileSync(FIXTURE, 'utf8'),
  );
  writeFile(root, 'workspaces.test.ts', CHILD_TEST);
  return { root, manifest };
}

describe('tempDir', () => {
  it('(happy) 一時プロジェクトに複数の作業領域を作るテストを独立して実行する → 終了後に作成先がすべて片付く', () => {
    const { root, manifest } = tempProject();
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
    for (const dir of created) {
      expect(existsSync(dir)).toBe(false);
    }
  });
});
