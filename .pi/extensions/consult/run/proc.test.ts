import { describe, expect, it } from 'vitest';
import { psArgs } from './proc.ts';

// `ps` の引数の組み立てだけを試す。生死の判定は入口（index.process.test.ts）が持つ。

describe('ps の引数', () => {
  it('(happy) pid → -p と lstart の書式で組み立てる', () => {
    expect(psArgs(123)).toEqual(['-p', '123', '-o', 'lstart=']);
  });
});
