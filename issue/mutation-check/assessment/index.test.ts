import { describe, expect, it } from 'vitest';
import { verifyReport, type MutationReport } from '../../../tooling/mutator/index.ts';
import { candidatesTable, extractReport } from './index.ts';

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
): MutationReport {
  return verifyReport(
    JSON.stringify({
      version: 1,
      scope: 'diff',
      comparison: 'unavailable',
      findings: [],
      score: gaps.length ? 0 : null,
      counts: gaps.length ? { Survived: gaps.length } : {},
      gaps,
      warnings,
      ...fields,
    }),
  );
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

describe('candidatesTable', () => {
  it('(boundary) 1 組 53 件と次の組 → 01a・01z・01aa・01az・01ba・02a を含む全 ID が一意で各変異と 9 列の対応を保つ', () => {
    const gaps = [
      ...Array.from({ length: 53 }, (_, index) => gap('src/a.ts', `a${index}`)),
      gap('src/b.ts', 'b0'),
    ];
    const allChanges = new Map([
      ['src/a.ts', [{ first: 2, last: 2 }]],
      ['src/b.ts', [{ first: 2, last: 2 }]],
    ]);
    const table = candidatesTable(extractReport(raw(gaps), allChanges));
    const rows = table
      .split('\n')
      .slice(2)
      .map((line) =>
        line
          .slice(1, -1)
          .split(/(?<!\\)\|/)
          .map((cell) => cell.trim()),
      );
    expect(rows).toHaveLength(54);
    for (const row of rows) {
      expect(row).toHaveLength(9);
    }
    const ids = rows.map((row) => row[0]);
    expect(new Set(ids).size).toBe(54);
    expect(ids[0]).toBe('01a');
    expect(ids[25]).toBe('01z');
    expect(ids[26]).toBe('01aa');
    expect(ids[51]).toBe('01az');
    expect(ids[52]).toBe('01ba');
    expect(ids[53]).toBe('02a');
    expect(rows[0]?.[3]).toBe('a0');
    expect(rows[52]?.[3]).toBe('a52');
    expect(rows[53]?.[3]).toBe('b0');
  });
});
