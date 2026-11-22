/**
 * `scripts/checks/suppression-check.mjs` の検出・収集・照合を試す（Unit）。
 *
 * 検出と照合は文字列を `findSuppressions` に渡して試す。入口は `scripts/checks.integration.test.ts` で試す。
 */

import { describe, expect, it } from 'vitest';
import { findSuppressions, hasReason, judge } from './suppression-check.mjs';

describe('suppression-check scan', () => {
  it('(boundary) 文字列の中の//と指令 → コメントとして読まず報告しない', () => {
    const out = findSuppressions(
      'a.ts',
      'const s = "// eslint-disable-next-line max-params -- x";\n',
    );
    expect(out).toEqual([]);
  });

  it('(boundary) ブロックコメントが行をまたぐ → 開始行で1件', () => {
    const out = findSuppressions(
      'a.ts',
      '/* eslint-disable max-params -- x\nstill comment */\ncode\n',
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.line).toBe(1);
    expect(out[0]?.directive).toBe('eslint-disable');
  });

  it('(boundary) 閉じない引用符 → 行末でcodeに戻り次の行のコメントを読む', () => {
    const out = findSuppressions(
      'a.ts',
      "const s = 'oops\n// eslint-disable-next-line max-params -- x\ncode\n",
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.line).toBe(2);
  });

  it('(boundary) 正規表現の中の指令のない// → 報告しない', () => {
    const out = findSuppressions('a.ts', 'const re = /ab//cd/;\n');
    expect(out).toEqual([]);
  });
});

describe('suppression-check directive', () => {
  it('(happy) oxlint-disable → scopeがblock', () => {
    const out = findSuppressions('a.ts', '// oxlint-disable max-params -- x\n');
    expect(out[0]?.scope).toBe('block');
    expect(out[0]?.tool).toBe('oxlint');
  });

  it('(happy) oxlint-disable-line → scopeがline', () => {
    const out = findSuppressions('a.ts', '// oxlint-disable-line max-params -- x\n');
    expect(out[0]?.scope).toBe('line');
    expect(out[0]?.tool).toBe('oxlint');
  });

  it('(happy) oxlint-disable-next-line → scopeがnext-line', () => {
    const out = findSuppressions('a.ts', '// oxlint-disable-next-line max-params -- x\n');
    expect(out[0]?.scope).toBe('next-line');
    expect(out[0]?.tool).toBe('oxlint');
  });

  it('(happy) eslint-disable-next-lineを渡す → toolがeslint', () => {
    const out = findSuppressions('a.ts', '// eslint-disable-next-line max-params -- x\n');
    expect(out).toHaveLength(1);
    expect(out[0]?.tool).toBe('eslint');
    expect(out[0]?.directive).toBe('eslint-disable-next-line');
  });

  it('(happy) biome-ignore → scopeがnext-line', () => {
    const out = findSuppressions('a.ts', '// biome-ignore lint/style/useConst: reason\n');
    expect(out[0]?.tool).toBe('biome');
    expect(out[0]?.scope).toBe('next-line');
  });

  it('(happy) biome-ignore-all → scopeがfile', () => {
    const out = findSuppressions('a.ts', '// biome-ignore-all lint/style/useConst: reason\n');
    expect(out[0]?.tool).toBe('biome');
    expect(out[0]?.scope).toBe('file');
  });

  it('(happy) biome-ignore-start → scopeがblock', () => {
    const out = findSuppressions('a.ts', '// biome-ignore-start lint/style/useConst: reason\n');
    expect(out[0]?.tool).toBe('biome');
    expect(out[0]?.scope).toBe('block');
  });

  it('(happy) @ts-expect-error → rulesが空', () => {
    const out = findSuppressions('a.ts', '// @ts-expect-error\n');
    expect(out).toHaveLength(1);
    expect(out[0]?.tool).toBe('tsc');
    expect(out[0]?.rules).toEqual([]);
  });

  it('(boundary) oxlint-enable → 記録に残らない', () => {
    expect(findSuppressions('a.ts', '// oxlint-enable max-params\n')).toEqual([]);
  });

  it('(boundary) コメント本文の途中の語 → 記録に残らない', () => {
    const out = findSuppressions('a.ts', '// please use eslint-disable-next-line here\n');
    expect(out).toEqual([]);
  });
});

describe('suppression-check rules', () => {
  it('(happy) カンマ区切り → 2つの名前', () => {
    const out = findSuppressions(
      'a.ts',
      '// eslint-disable-next-line max-params, no-await-in-loop -- x\n',
    );
    expect(out[0]?.rules).toEqual(['max-params', 'no-await-in-loop']);
  });

  it('(happy) --の後の理由 → 理由を除いた名前', () => {
    const out = findSuppressions(
      'a.ts',
      '// eslint-disable-next-line max-params -- this is reason\n',
    );
    expect(out[0]?.rules).toEqual(['max-params']);
  });

  it('(happy) biomeの(値) → 値付きの名前', () => {
    const out = findSuppressions('a.ts', '// biome-ignore lint/style/useConst(value): reason\n');
    expect(out[0]?.rules).toEqual(['lint/style/useConst']);
  });

  it('(empty) ルール名を省く → 空の配列', () => {
    const out = findSuppressions('a.ts', '// eslint-disable-next-line\n');
    expect(out).toHaveLength(1);
    expect(out[0]?.rules).toEqual([]);
  });
});

describe('suppression-check match', () => {
  it('(happy) globが一致しReasonがある → allowed', () => {
    const record = findSuppressions('src/a.ts', '// eslint-disable-next-line max-params -- x\n')[0];
    const out = judge({ ...record, file: 'src/a.ts', before: '// Reason: owner approved' }, [
      { path: 'src/*.ts', rules: ['max-params'] },
    ]);
    expect(out.kind).toBe('allowed');
  });

  it('(boundary) **/*.{ts,tsx}は.pi/x.tsに当たらない → not-listed', () => {
    const record = findSuppressions('.pi/x.ts', '// eslint-disable-next-line max-params -- x\n')[0];
    const out = judge({ ...record, file: '.pi/x.ts', before: '// Reason: owner approved' }, [
      { path: '**/*.{ts,tsx}', rules: ['max-params'] },
    ]);
    expect(out.kind).toBe('not-listed');
  });

  it('(happy) **/.*/**/*.{ts,tsx}は.pi/x.tsに当たる → allowed', () => {
    const record = findSuppressions('.pi/x.ts', '// eslint-disable-next-line max-params -- x\n')[0];
    const out = judge({ ...record, file: '.pi/x.ts', before: '// Reason: owner approved' }, [
      { path: '**/.*/**/*.{ts,tsx}', rules: ['max-params'] },
    ]);
    expect(out.kind).toBe('allowed');
  });

  it('(happy) .*.{ts,tsx}は.foo.tsに当たる → allowed', () => {
    const record = findSuppressions('.foo.ts', '// eslint-disable-next-line max-params -- x\n')[0];
    const out = judge({ ...record, file: '.foo.ts', before: '// Reason: owner approved' }, [
      { path: '.*.{ts,tsx}', rules: ['max-params'] },
    ]);
    expect(out.kind).toBe('allowed');
  });

  it('(happy) ルール名のすべてを含む → allowed', () => {
    const record = findSuppressions(
      'a.ts',
      '// eslint-disable-next-line max-params, no-await-in-loop -- x\n',
    )[0];
    const out = judge({ ...record, file: 'a.ts', before: '// Reason: owner approved' }, [
      { path: 'a.ts', rules: ['max-params', 'no-await-in-loop', 'other'] },
    ]);
    expect(out.kind).toBe('allowed');
  });

  it('(boundary) ルール名の1つが欠ける → not-listed', () => {
    const record = findSuppressions(
      'a.ts',
      '// eslint-disable-next-line max-params, no-await-in-loop -- x\n',
    )[0];
    const out = judge({ ...record, file: 'a.ts', before: '// Reason: owner approved' }, [
      { path: 'a.ts', rules: ['max-params'] },
    ]);
    expect(out.kind).toBe('not-listed');
  });

  it('(boundary) 項目は当たるがReasonがない → no-reason', () => {
    const record = findSuppressions('a.ts', '// eslint-disable-next-line max-params -- x\n')[0];
    const out = judge({ ...record, file: 'a.ts', before: 'const x = 1;' }, [
      { path: 'a.ts', rules: ['max-params'] },
    ]);
    expect(out.kind).toBe('no-reason');
  });

  it('(happy) ルール名を持たないeslint-disable → 指令の名前でallowed', () => {
    const record = findSuppressions('a.ts', '// eslint-disable\n')[0];
    const out = judge({ ...record, file: 'a.ts', before: '// Reason: owner approved' }, [
      { path: 'a.ts', rules: ['eslint-disable'] },
    ]);
    expect(out.kind).toBe('allowed');
  });

  it('(happy) ルール名を持たない@ts-expect-error → 指令の名前でallowed', () => {
    const record = findSuppressions('a.ts', '// @ts-expect-error\n')[0];
    const out = judge({ ...record, file: 'a.ts', before: '// Reason: owner approved' }, [
      { path: 'a.ts', rules: ['@ts-expect-error'] },
    ]);
    expect(out.kind).toBe('allowed');
  });
});

describe('suppression-check reason', () => {
  it('(happy) 直前の1行 → Reasonがある', () => {
    expect(hasReason('// Reason: owner approved')).toBe(true);
  });

  it('(boundary) 行の途中 → Reasonがない', () => {
    expect(hasReason('code // Reason: owner approved')).toBe(false);
  });

  it('(boundary) 空白以外の文字がない → Reasonがない', () => {
    expect(hasReason('// Reason:   ')).toBe(false);
  });
});
