import { describe, expect, it } from 'vitest';
import { extractReport } from './report.ts';

function gap(file: string, key: string): Readonly<Record<string, unknown>> {
  return {
    key,
    file,
    line: 2,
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

describe('extractReport', () => {
  it('(boundary) 全変異を検出 → スコアと件数をそのまま返す', () => {
    const counts = { Killed: 3, Survived: 0 };
    expect(extractReport(raw([], [], { score: 1, counts }), [])).toMatchObject({
      score: 1,
      counts,
    });
  });

  it('(happy) 差分にテストと実装がある → 変更したテストによる選定だけを根拠にする', () => {
    const item = gap('src/a.ts', 'k1');
    const selectionReasons = [
      { key: 'k1', reason: 'changedTest', tests: ['other.test.ts#first', 'a.spec.ts#changed'] },
      { key: 'k2', reason: 'changedTest', tests: ['helper.ts#other'] },
    ];
    const input = raw([item, gap('src/b.ts', 'k2')], [], { selectionReasons });
    expect(extractReport(input, ['a.spec.ts', 'helper.ts']).actionable).toEqual([item]);
  });

  it.each([
    ['未知のバージョン', { version: 2 }],
    ['負のスコア', { score: -0.01 }],
    ['上限を超えるスコア', { score: 1.01 }],
    ['数値でないスコア', { score: '0' }],
    ['配列の件数表', { counts: [] }],
    ['負の件数', { counts: { Killed: -1 } }],
    ['小数の件数', { counts: { Killed: 1.5 } }],
    ['ファイルのない変異', { gaps: [{ ...gap('a.ts', 'k'), file: undefined }] }],
    ['キーのない変異', { gaps: [{ ...gap('a.ts', 'k'), key: undefined }] }],
    ['行番号のない変異', { gaps: [{ ...gap('a.ts', 'k'), line: undefined }] }],
    ['原因のない変異', { gaps: [{ ...gap('a.ts', 'k'), gap: undefined }] }],
    ['種類のない警告', { warnings: [{ message: 'skipped' }] }],
    ['詳細のない警告', { warnings: [{ kind: 'skippedTest' }] }],
    ['空の警告要素', { warnings: [null] }],
    ['配列でない選定理由', { selectionReasons: {} }],
    ['変異を特定できない選定理由', { selectionReasons: [{ tests: [] }] }],
    ['配列でないテスト一覧', { selectionReasons: [{ key: 'k1', tests: 'a.test.ts' }] }],
    ['壊れたテストIDの混在', { selectionReasons: [{ key: 'k1', tests: ['a.test.ts', null] }] }],
  ] as const)('(error) %s → 結果として扱わない', (_name, fields) => {
    expect(() => extractReport(raw([], [], fields), [])).toThrow('invalid mutator agent report');
  });
  it('(happy) テストの診断情報がある → 対応対象の全項目を残す', () => {
    const item = gap('src/a.ts', 'k1');
    expect(extractReport(raw([item]), ['src/a.ts']).actionable).toEqual([item]);
  });

  it('(happy) 対応対象と参考が混在する → 参考の変異だけを数える', () => {
    const input = raw([gap('src/a.ts', 'k1'), gap('src/b.ts', 'k2'), gap('src/b.ts', 'k3')]);
    expect(extractReport(input, ['src/a.ts']).reference).toBe(2);
  });

  it('(happy) 警告が混在する → 子プロセスの警告だけを件数に置き換える', () => {
    const child = {
      kind: 'childProcessTest',
      test: 'a.test.ts#run',
      command: 'node a.ts',
      message: 'child',
    };
    const skipped = { kind: 'skippedTest', file: 'b.test.ts', line: 5, message: 'skipped' };
    const result = extractReport(raw([], [child, skipped, child]), []);
    expect(result).toMatchObject({ childProcessTest: 2, warnings: [skipped] });
  });
});
