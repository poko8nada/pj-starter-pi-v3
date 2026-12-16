import { describe, expect, it } from 'vitest';
import { extractReport } from './index.ts';

function gap(file: string, key: string): Readonly<Record<string, unknown>> {
  return {
    key,
    file,
    line: 2,
    column: 3,
    coveredByCount: 1,
    gap: 'notInfected',
    original: 'n >= 2',
    replacement: 'n > 2',
    scope: { id: 'ok', startLine: 1, endLine: 3, source: 'function ok(n) { return n >= 2; }' },
    coveredBy: ['src/a.test.ts#boundary'],
    childProcess: true,
  };
}

function raw(
  gaps: readonly unknown[],
  warnings: readonly unknown[] = [],
  fields: Record<string, unknown> = {},
): string {
  return JSON.stringify({
    version: 1,
    scope: 'diff',
    comparison: 'unavailable',
    findings: [],
    score: gaps.length ? 0 : null,
    counts: gaps.length ? { Survived: gaps.length } : {},
    gaps,
    warnings,
    ...fields,
  });
}

const changes = new Map([['src/a.ts', [{ first: 2, last: 2 }]]]);

describe('extractReport', () => {
  it('(happy) 変更テストが選んだだけの変異 → 比較できなくても参考に留める', () => {
    const selectionReasons = [{ key: 'k1', reason: 'changedTest', tests: ['a.test.ts#changed'] }];
    const input = raw([gap('src/b.ts', 'k1')], [], { selectionReasons });
    expect(extractReport(input, changes)).toMatchObject({
      comparison: 'unavailable',
      actionable: [],
      reference: 1,
    });
  });

  it('(happy) 標準レポートが検出能力の低下を示す → 通常の見逃しと区別する', () => {
    const item = gap('src/b.ts', 'k1');
    const findings = [
      { kind: 'detectionRegression', key: 'k1' },
      { kind: 'mutationGap', key: 'k2' },
      { kind: 'testNotMeasured', test: 'a.test.ts#added', reason: 'notReached' },
    ];
    const input = raw([item, gap('src/b.ts', 'k2')], [], { comparison: 'available', findings });
    expect(extractReport(input, changes)).toMatchObject({
      comparison: 'available',
      actionable: [{ reasons: ['regression'], variants: [{ key: 'k1' }] }],
      reference: 1,
    });
  });

  it.each([
    ['未知のバージョン', { version: 2 }],
    ['負のスコア', { score: -0.01 }],
    ['上限を超えるスコア', { score: 1.01 }],
    ['数値でないスコア', { score: '0' }],
    ['文字列の件数表', { counts: '' }],
    ['配列の件数表', { counts: [] }],
    ['負の件数', { counts: { Killed: -1 } }],
    ['小数の件数', { counts: { Killed: 1.5 } }],
    ['ファイルのない変異', { gaps: [{ ...gap('a.ts', 'k'), file: undefined }] }],
    ['キーのない変異', { gaps: [{ ...gap('a.ts', 'k'), key: undefined }] }],
    ['行番号のない変異', { gaps: [{ ...gap('a.ts', 'k'), line: undefined }] }],
    ['0 始まりの行番号', { gaps: [{ ...gap('a.ts', 'k'), line: 0 }] }],
    ['0 始まりの列番号', { gaps: [{ ...gap('a.ts', 'k'), column: 0 }] }],
    ['負のテスト件数', { gaps: [{ ...gap('a.ts', 'k'), coveredByCount: -1 }] }],
    ['変異後のコードの欠落', { gaps: [{ ...gap('a.ts', 'k'), replacement: undefined }] }],
    ['判定できない子プロセスの印', { gaps: [{ ...gap('a.ts', 'k'), childProcess: 'true' }] }],
    ['種類のない検査所見', { findings: [{ key: 'k' }] }],
    ['原因のない変異', { gaps: [{ ...gap('a.ts', 'k'), gap: undefined }] }],
    ['種類のない警告', { warnings: [{ message: 'skipped' }] }],
    ['詳細のない警告', { warnings: [{ kind: 'skippedTest' }] }],
    ['空の警告要素', { warnings: [null] }],
    ['変異前のコードの欠落', { gaps: [{ ...gap('a.ts', 'k'), original: undefined }] }],
    ['判定できない重要度', { gaps: [{ ...gap('a.ts', 'k'), critical: 'true' }] }],
    ['不明な簡素化の種類', { gaps: [{ ...gap('a.ts', 'k'), simplify: 'unknown' }] }],
    ['不明な比較状態', { comparison: 'other' }],
    ['変異を特定できない検出能力の低下', { findings: [{ kind: 'detectionRegression' }] }],
  ] as const)('(error) %s → 結果として扱わない', (_name, fields) => {
    expect(() => extractReport(raw([], [], fields), changes)).toThrow(
      'invalid mutator agent report',
    );
  });

  it('(happy) 同じ行に抽出理由の異なる変異と参考扱いの変異がある → 対応対象だけが判断材料を保ったまま抽出理由別にまとまり、件数は変異単位になる', () => {
    const file = 'src/a.ts';
    const input = raw(
      [
        gap(file, 'k1'),
        { ...gap(file, 'k2'), critical: true },
        {
          ...gap(file, 'k3'),
          column: 8,
          original: '2',
          replacement: '3',
          childProcess: false,
          simplify: 'condition',
        },
        gap('src/b.ts', 'k4'),
      ],
      [],
      { findings: [{ kind: 'detectionRegression', key: 'k2' }] },
    );
    const result = extractReport(input, changes);
    expect(result.actionableCount).toBe(3);
    expect(result.reference).toBe(1);
    const first = {
      key: 'k1',
      column: 3,
      gap: 'notInfected',
      original: 'n >= 2',
      replacement: 'n > 2',
      coveredByCount: 1,
      childProcess: true,
    };
    expect(result.actionable).toEqual([
      {
        file,
        line: 2,
        reasons: ['changed'],
        variants: [
          first,
          {
            key: 'k3',
            column: 8,
            gap: 'notInfected',
            original: '2',
            replacement: '3',
            coveredByCount: 1,
            simplify: 'condition',
          },
        ],
      },
      {
        file,
        line: 2,
        reasons: ['changed', 'regression', 'critical'],
        variants: [{ ...first, key: 'k2' }],
      },
    ]);
  });

  it('(happy) simplify の全種別 → 判断材料として保つ', () => {
    const kinds = ['statement', 'block', 'condition', 'optionalChain', 'methodCall'] as const;
    const input = raw(
      kinds.map((simplify, index) => ({ ...gap('src/a.ts', `k${index}`), simplify })),
    );
    const result = extractReport(input, changes);
    expect(
      result.actionable.flatMap((group) => group.variants.map((variant) => variant.simplify)),
    ).toEqual(kinds);
  });

  it('(happy) 警告が混在する → 子プロセスの警告だけを件数に置き換える', () => {
    const child = {
      kind: 'childProcessTest',
      test: 'a.test.ts#run',
      command: 'node a.ts',
      message: 'child',
    };
    const skipped = { kind: 'skippedTest', file: 'b.test.ts', line: 5, message: 'skipped' };
    const result = extractReport(raw([], [child, skipped, child]), changes);
    expect(result).toMatchObject({ childProcessTest: 2, warnings: [skipped] });
  });
});
