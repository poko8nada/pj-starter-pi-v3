/**
 * 一時ツリーの fixture が、別々のルートの同じ相対パスを混ぜずに読み書きできることを確かめる。
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { fakeRoot, writeFile } from './file-tree.fixture.ts';

describe('fakeRoot', () => {
  it('(happy) 別々に用意した一時ルートに同じ相対パスを使う → 同じ相対パスでも各ルートからはそれぞれに書いた内容が読み戻せる', () => {
    const first = fakeRoot();
    const second = fakeRoot();
    const rel = 'nested/value.txt';

    writeFile(first, rel, 'first\n');
    writeFile(second, rel, 'second\n');

    expect(readFileSync(join(first, rel), 'utf8')).toBe('first\n');
    expect(readFileSync(join(second, rel), 'utf8')).toBe('second\n');
  });
});
