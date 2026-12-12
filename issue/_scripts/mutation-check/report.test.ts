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

function raw(gaps: readonly unknown[], warnings: readonly unknown[] = []): string {
  return JSON.stringify({
    version: 1,
    scope: 'diff',
    comparison: 'unavailable',
    findings: [],
    score: gaps.length ? 0 : null,
    counts: gaps.length ? { Survived: gaps.length } : {},
    gaps,
    warnings,
  });
}

describe('extractReport', () => {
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
