/**
 * コードファイルの収集境界を試す。
 *
 * 外部ディレクトリへのリンクは探索しないが、コードファイルへのリンクは対象に含める。
 */
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../test-support/file-tree.fixture.ts';
import { collectFiles } from './index.ts';

describe('collectFiles', () => {
  it('(boundary) 外部ディレクトリ・サブディレクトリ・非コードファイルへのリンクがある → コードファイルのリンクだけを対象にする', () => {
    const root = fakeRoot();
    const outside = fakeRoot();
    writeFile(root, 'real.ts', 'export const value = 1;\n');
    writeFile(root, 'sub/real.ts', 'export const sub = 1;\n');
    writeFile(root, 'a.md', '# hi\n');
    writeFile(outside, 'leak.ts', 'export const leak = 1;\n');
    symlinkSync(outside, join(root, 'linked-dir'), 'dir');
    symlinkSync(join(root, 'real.ts'), join(root, 'linked-file.ts'));
    symlinkSync(join(root, 'sub/real.ts'), join(root, 'sub/linked.ts'));
    symlinkSync(join(root, 'a.md'), join(root, 'linked.md'));

    expect(collectFiles(root)).toEqual([
      'linked-file.ts',
      'real.ts',
      'sub/linked.ts',
      'sub/real.ts',
    ]);
  });
});
