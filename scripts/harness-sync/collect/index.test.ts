/**
 * `scripts/harness-sync/collect/index.mjs` の展開を fake root で試す。
 *
 * `collect` は一覧の項目を `fs.globSync` で展開し、一致が 0 件の項目を `missing` に集める。
 */

import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../tooling/test-support/file-tree.fixture.ts';
import { collect } from './index.mjs';

describe('collect', () => {
  it('(happy) 一覧の項目がコピー元にだけある → paths にそのパスが入る', () => {
    const root = fakeRoot();
    const rel = '.pi/a.ts';
    writeFile(root, rel);
    const got = collect(root, [rel]);
    expect(got.paths).toEqual([rel]);
    expect(got.missing).toEqual([]);
  });

  it('(empty) 一致 0 件の glob → missing にその項目が入る', () => {
    const root = fakeRoot();
    mkdirSync(join(root, '.pi'), { recursive: true });
    const pattern = '.pi/*.nomatch';
    const got = collect(root, [pattern]);
    expect(got.paths).toEqual([]);
    expect(got.missing).toEqual([pattern]);
  });

  it('(happy) node_modules と .git の中のファイル → paths に入らない', () => {
    const root = fakeRoot();
    writeFile(root, '.pi/a.ts', 'x\n');
    writeFile(root, '.pi/node_modules/b.js', 'x\n');
    writeFile(root, '.pi/.git/c.js', 'x\n');
    const got = collect(root, ['.pi']);
    expect(got.paths).toEqual(['.pi/a.ts']);
    expect(got.missing).toEqual([]);
  });

  it('(happy) ディレクトリの項目 → その下のファイルが paths に入る', () => {
    const root = fakeRoot();
    writeFile(root, '.pi/a.ts', 'a\n');
    writeFile(root, '.pi/sub/b.ts', 'b\n');
    const got = collect(root, ['.pi']);
    expect(got.paths).toEqual(['.pi/a.ts', '.pi/sub/b.ts']);
    expect(got.missing).toEqual([]);
  });
  it('(happy) 直接指定と glob が重なる → 一致するパスだけを一度ずつ返す', () => {
    const root = fakeRoot();
    for (const name of ['a.ts', 'b.ts', 'guide.md', 'other.md']) {
      writeFile(root, join('.pi', name), 'x\n');
    }
    const got = collect(root, ['.pi/guide.md', '.pi/a.ts', '.pi/*.ts']);
    expect(got.paths).toEqual(['.pi/a.ts', '.pi/b.ts', '.pi/guide.md']);
    expect(got.missing).toEqual([]);
  });
});
