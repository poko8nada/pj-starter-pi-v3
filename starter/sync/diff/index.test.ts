/**
 * `starter/sync/diff/index.ts` の振る舞いを一時ディレクトリで試す。
 *
 * 共有 `fakeRoot` で 2 つのツリーを作り、更新日時ではなく中身で比較する。
 */

import { mkdirSync, utimesSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from '../../../tooling/test-support/file-tree.fixture.ts';
import { diffPaths, sameFile } from './index.ts';

describe('diffPaths', () => {
  it('(happy) 片側だけに通常ファイルがある → 同期先にないファイルが新規コピー対象になる', () => {
    const rel = 'tooling/a.ts';
    expect(diffPaths([rel], [], () => true)).toEqual([rel]);
  });

  it('(boundary) 更新日時が同じでバイト列が異なる → 上書き対象になる', () => {
    const fromRoot = fakeRoot();
    const toRoot = fakeRoot();
    const rel = 'tooling/a.ts';
    const time = new Date('2026-01-01T00:00:00Z');
    writeFile(fromRoot, rel, 'B\n');
    writeFile(toRoot, rel, 'A\n');
    utimesSync(join(fromRoot, rel), time, time);
    utimesSync(join(toRoot, rel), time, time);
    expect(diffPaths([rel], [rel], (r) => sameFile(fromRoot, toRoot, r))).toEqual([rel]);
  });

  it('(boundary) 更新日時だけ異なる → 同一内容のファイルはコピー対象にならない', () => {
    const fromRoot = fakeRoot();
    const toRoot = fakeRoot();
    const rel = 'tooling/a.ts';
    writeFile(fromRoot, rel, 'same\n');
    writeFile(toRoot, rel, 'same\n');
    utimesSync(
      join(fromRoot, rel),
      new Date('2026-01-01T00:00:00Z'),
      new Date('2026-01-01T00:00:00Z'),
    );
    utimesSync(
      join(toRoot, rel),
      new Date('2026-01-02T00:00:00Z'),
      new Date('2026-01-02T00:00:00Z'),
    );
    expect(diffPaths([rel], [rel], (r) => sameFile(fromRoot, toRoot, r))).toEqual([]);
  });

  it('(happy) 未整列の複数ファイル → 辞書順の一覧になる', () => {
    const rels = ['tooling/z.ts', 'tooling/a.ts', 'tooling/m.ts'];
    expect(diffPaths(rels, [], () => true)).toEqual([
      'tooling/a.ts',
      'tooling/m.ts',
      'tooling/z.ts',
    ]);
  });
});

describe('sameFile', () => {
  it('(error) 比較対象のファイルを読めない → 読み取り失敗で投げる', () => {
    const fromRoot = fakeRoot();
    const toRoot = fakeRoot();
    const rel = 'tooling/a.ts';
    writeFile(fromRoot, rel, 'x\n');
    mkdirSync(join(toRoot, rel), { recursive: true });
    expect(() => sameFile(fromRoot, toRoot, rel)).toThrow();
  });
});
