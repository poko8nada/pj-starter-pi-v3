/**
 * `tooling/checks/typecheck/index.ts` の指定ファイル検査と一時設定の後始末を試す。
 */
import { spawnSync } from 'node:child_process';
import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../test/scripts.fixture.ts';
import { stubTsc } from '../../../test/tsc.fixture.ts';

const TYPECHECK_SCRIPT = join(process.cwd(), 'tooling', 'checks', 'typecheck', 'index.ts');

describe('typecheck CLI', () => {
  it('(error) 指定ファイル用の一時設定でtscが失敗する → 後始末の後に元の設定だけが残る', () => {
    const root = fakeRoot();
    stubTsc(root);
    writeFile(root, 'tsconfig.json', '{}\n');
    const file = writeFile(root, 'a.ts', 'export const value = 1;\n');

    const result = spawnSync('node', [TYPECHECK_SCRIPT, '--files', file], {
      encoding: 'utf8',
      cwd: root,
      env: { ...process.env, STUB_FAIL: root },
    });

    expect(result.status).toBe(1);
    expect(readdirSync(root).filter((name) => name.startsWith('.typecheck-staged-'))).toEqual([]);
    expect(readdirSync(root)).toContain('tsconfig.json');
  });
});
