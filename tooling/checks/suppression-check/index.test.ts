/**
 * `tooling/checks/suppression-check/index.ts` の検出・収集・照合を試す（Unit）。
 *
 * 検出と照合は文字列を `findSuppressions` に渡して試す。入口は `tooling/checks/checks.integration.test.ts` で試す。
 * ディレクティブと `Reason:` 行は `test/checks.fixture.ts` の factory から作る。
 */

import { describe, expect, it } from 'vitest';
import { aDirective, aReason, anAllow } from '../../../test/checks.fixture.ts';
import { findSuppressions, hasReason, judge, type Suppression } from './index.ts';

/** 最初の 1 件を返し、検出できなければ失敗にする。 */
function firstSuppression(file: string, text: string): Suppression {
  const [record] = findSuppressions(file, text);
  if (record === undefined) {
    throw new Error('suppression was not found');
  }
  return record;
}

describe('suppression-check scan', () => {
  it('(boundary) 文字列の中の//と指令 → コメントとして読まず報告しない', () => {
    for (const quote of ["'", '"', '`']) {
      const out = findSuppressions(
        'a.ts',
        `const s = ${quote}// ${aDirective({ tool: 'eslint', scope: 'next-line' })}${quote};\n`,
      );
      expect(out).toEqual([]);
    }
    const escaped = findSuppressions(
      'a.ts',
      `const s = "a\\" // ${aDirective({ tool: 'eslint', scope: 'next-line' })}";\n`,
    );
    expect(escaped).toEqual([]);
  });

  it('(boundary) 文字列の中に文字と//指令 → コメントとして読まず報告しない', () => {
    const out = findSuppressions(
      'a.ts',
      `const s = "a // ${aDirective({ tool: 'eslint', scope: 'next-line' })}";`,
    );
    expect(out).toEqual([]);
  });

  it('(boundary) 閉じた文字列の後の次の行の指令 → 検出する', () => {
    const out = findSuppressions(
      'a.ts',
      `const s = "a";\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.line).toBe(2);
  });

  it('(boundary) 単一引用符の中の二重引用符と//指令 → 検出しない', () => {
    const out = findSuppressions(
      'a.ts',
      `const s = 'a" // ${aDirective({ tool: 'eslint', scope: 'next-line' })}' ;\n`,
    );
    expect(out).toEqual([]);
  });

  it('(boundary) 閉じた文字列の後ろと同じ行の指令 → 検出する', () => {
    const single = findSuppressions(
      'a.ts',
      `const s = 'x'; // ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    const double = findSuppressions(
      'a.ts',
      `const s = "x"; // ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    expect(single).toHaveLength(1);
    expect(double).toHaveLength(1);
  });

  it('(boundary) 本文に*や/と指令らしき文字列を含むブロックコメント → 抑制として検出しない', () => {
    const out = findSuppressions(
      'a.ts',
      `/* a * / // ${aDirective({ tool: 'eslint', scope: 'next-line' })} */\n`,
    );
    expect(out).toEqual([]);
  });

  it('(boundary) ブロックコメント末尾のバッククォートの後の次の行の指令 → 検出する', () => {
    const out = findSuppressions(
      'a.ts',
      `/* comment \` */\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.line).toBe(2);
  });

  it('(boundary) 複数行コメントの後にも指令がある → それぞれの開始行で検出する', () => {
    const out = findSuppressions(
      'a.ts',
      `/* ${aDirective({ tool: 'eslint', scope: 'block' })}\nstill comment */\n// ${aDirective({ tool: 'tsc', scope: 'next-line' })}\n`,
    );
    expect(out).toHaveLength(2);
    expect(out[0]?.line).toBe(1);
    expect(out[0]?.directive).toBe('eslint-disable');
    expect(out[0]?.tool).toBe('eslint');
    expect(out[1]?.line).toBe(3);
    expect(out[1]?.directive).toBe('@ts-expect-error');
    expect(out[1]?.tool).toBe('tsc');
  });

  it('(boundary) 閉じない引用符 → 行末でcodeに戻り次の行のコメントを読む', () => {
    const out = findSuppressions(
      'a.ts',
      `const s = 'oops\n// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\ncode\n`,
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
  it('(boundary) コメント記号と指令の間の空白が0個または複数 → 指令を検出する', () => {
    const noSpace = findSuppressions(
      'a.ts',
      `//${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    const extra = findSuppressions(
      'a.ts',
      `/*  ${aDirective({ tool: 'eslint', scope: 'block' })} */\n`,
    );
    expect(noSpace).toHaveLength(1);
    expect(extra).toHaveLength(1);
  });

  it('(boundary) 末尾に改行がない行コメント → 指令を検出する', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}`,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.directive).toBe('eslint-disable-next-line');
  });

  it('(happy) oxlint-disable → scopeがblock', () => {
    const out = findSuppressions('a.ts', `// ${aDirective({ tool: 'oxlint', scope: 'block' })}\n`);
    expect(out[0]?.scope).toBe('block');
    expect(out[0]?.tool).toBe('oxlint');
  });

  it('(happy) oxlint-disable-line → scopeがline', () => {
    const out = findSuppressions('a.ts', `// ${aDirective({ tool: 'oxlint', scope: 'line' })}\n`);
    expect(out[0]?.scope).toBe('line');
    expect(out[0]?.tool).toBe('oxlint');
  });

  it('(happy) oxlint-disable-next-line → scopeがnext-line', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'oxlint', scope: 'next-line' })}\n`,
    );
    expect(out[0]?.scope).toBe('next-line');
    expect(out[0]?.tool).toBe('oxlint');
  });

  it('(happy) eslint-disable-next-lineを渡す → toolがeslint', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.tool).toBe('eslint');
    expect(out[0]?.directive).toBe('eslint-disable-next-line');
  });

  it('(happy) biome-ignore → scopeがnext-line', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'biome', scope: 'next-line', rules: ['lint/style/useConst'] })}\n`,
    );
    expect(out[0]?.tool).toBe('biome');
    expect(out[0]?.scope).toBe('next-line');
  });

  it('(happy) biome-ignore-all → scopeがfile', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'biome', scope: 'file', rules: ['lint/style/useConst'] })}\n`,
    );
    expect(out[0]?.tool).toBe('biome');
    expect(out[0]?.scope).toBe('file');
  });

  it('(happy) biome-ignore-start → scopeがblock', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'biome', scope: 'block', rules: ['lint/style/useConst'] })}\n`,
    );
    expect(out[0]?.tool).toBe('biome');
    expect(out[0]?.scope).toBe('block');
  });

  it('(happy) @ts-expect-errorの説明文付き → rulesが空', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'tsc', scope: 'next-line' })} third-party typings\n`,
    );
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
      `// ${aDirective({
        tool: 'eslint',
        scope: 'next-line',
        rules: ['max-params', 'no-await-in-loop'],
      })}\n`,
    );
    expect(out[0]?.rules).toEqual(['max-params', 'no-await-in-loop']);
  });

  it('(happy) --の後の理由 → 理由を除いた名前', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line', reason: 'this is reason' })}\n`,
    );
    expect(out[0]?.rules).toEqual(['max-params']);
  });

  it('(happy) --のない指令 → ルール名をそのまま読む', () => {
    const out = findSuppressions('a.ts', '// eslint-disable-next-line max-params\n');
    expect(out[0]?.rules).toEqual(['max-params']);
  });

  it('(happy) biomeの(値) → 値付きの名前', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({
        tool: 'biome',
        scope: 'next-line',
        rules: ['lint/style/useConst'],
        value: 'value',
      })}\n`,
    );
    expect(out[0]?.rules).toEqual(['lint/style/useConst']);
  });

  it('(happy) biomeの値なし → ルール名の前後の空白を除く', () => {
    const out = findSuppressions('a.ts', '// biome-ignore lint/style/useConst: x\n');
    expect(out[0]?.rules).toEqual(['lint/style/useConst']);
  });

  it('(empty) ルール名を省く → 空の配列', () => {
    const out = findSuppressions(
      'a.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line', rules: [] })}\n`,
    );
    expect(out).toHaveLength(1);
    expect(out[0]?.rules).toEqual([]);
  });
});

describe('suppression-check match', () => {
  it('(happy) globが一致しReasonがある → allowed', () => {
    const record = firstSuppression(
      'src/a.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    const out = judge({ ...record, file: 'src/a.ts', before: aReason() }, [anAllow('src/*.ts')]);
    expect(out.kind).toBe('allowed');
  });

  it('(boundary) **/*.{ts,tsx}は.pi/x.tsに当たらない → not-listed', () => {
    const record = firstSuppression(
      '.pi/x.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    const out = judge({ ...record, file: '.pi/x.ts', before: aReason() }, [
      anAllow('**/*.{ts,tsx}'),
    ]);
    expect(out.kind).toBe('not-listed');
  });

  it('(happy) **/.*/**/*.{ts,tsx}は.pi/x.tsに当たる → allowed', () => {
    const record = firstSuppression(
      '.pi/x.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    const out = judge({ ...record, file: '.pi/x.ts', before: aReason() }, [
      anAllow('**/.*/**/*.{ts,tsx}'),
    ]);
    expect(out.kind).toBe('allowed');
  });

  it('(happy) .*.{ts,tsx}は.foo.tsに当たる → allowed', () => {
    const record = firstSuppression(
      '.foo.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    const out = judge({ ...record, file: '.foo.ts', before: aReason() }, [anAllow('.*.{ts,tsx}')]);
    expect(out.kind).toBe('allowed');
  });

  it('(happy) ルール名のすべてを含む → allowed', () => {
    const record = firstSuppression(
      'a.ts',
      `// ${aDirective({
        tool: 'eslint',
        scope: 'next-line',
        rules: ['max-params', 'no-await-in-loop'],
      })}\n`,
    );
    const out = judge({ ...record, file: 'a.ts', before: aReason() }, [
      anAllow('a.ts', ['max-params', 'no-await-in-loop', 'other']),
    ]);
    expect(out.kind).toBe('allowed');
  });

  it('(boundary) ルール名の1つが欠ける → not-listed', () => {
    const record = firstSuppression(
      'a.ts',
      `// ${aDirective({
        tool: 'eslint',
        scope: 'next-line',
        rules: ['max-params', 'no-await-in-loop'],
      })}\n`,
    );
    const out = judge({ ...record, file: 'a.ts', before: aReason() }, [anAllow('a.ts')]);
    expect(out.kind).toBe('not-listed');
  });

  it('(boundary) 項目は当たるがReasonがない → no-reason', () => {
    const record = firstSuppression(
      'a.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'next-line' })}\n`,
    );
    const out = judge({ ...record, file: 'a.ts', before: 'const x = 1;' }, [anAllow('a.ts')]);
    expect(out.kind).toBe('no-reason');
  });

  it('(happy) ルール名を持たないeslint-disable → 指令の名前でallowed', () => {
    const record = firstSuppression(
      'a.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'block', rules: [] })}\n`,
    );
    const out = judge({ ...record, file: 'a.ts', before: aReason() }, [
      anAllow('a.ts', ['eslint-disable']),
    ]);
    expect(out.kind).toBe('allowed');
  });

  it('(boundary) ルール名を持たない別名の指令だけ許可 → not-listed', () => {
    const record = firstSuppression(
      'a.ts',
      `// ${aDirective({ tool: 'eslint', scope: 'block', rules: [] })}\n`,
    );
    const out = judge({ ...record, file: 'a.ts', before: aReason() }, [
      anAllow('a.ts', ['eslint-disable-next-line']),
    ]);
    expect(out.kind).toBe('not-listed');
  });
});

describe('suppression-check reason', () => {
  it('(happy) 直前の1行（インデント・空白なしの日本語理由を含む） → Reasonがある', () => {
    expect(hasReason(`  ${aReason()}`)).toBe(true);
    expect(hasReason(aReason('承認'))).toBe(true);
  });

  it('(boundary) 行の途中 → Reasonがない', () => {
    expect(hasReason(`code ${aReason()}`)).toBe(false);
  });

  it('(boundary) 空白以外の文字がない → Reasonがない', () => {
    expect(hasReason(aReason(''))).toBe(false);
  });
});
