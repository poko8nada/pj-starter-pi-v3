import { describe, expect, it } from 'vitest';
import { aGap, anAgentReport } from './agent-report.fixture.ts';
import { judge, type MutatorRun } from './result.ts';

/** mutator の実行を組み立てる。省略した項目は、対象のない正常終了になる */
function aRun(parts: Partial<MutatorRun> = {}): MutatorRun {
  return { exitCode: 0, stdout: anAgentReport(), stderr: '', ...parts };
}

describe('judge', () => {
  it('(empty) 変異の対象がない正常終了 → 対象なし', () => {
    expect(judge({ kind: 'present' }, aRun())).toEqual({ kind: 'noTargets' });
  });

  it('(boundary) 変異はあるが 1 つも実行されない → 対象なしにしない', () => {
    const judgement = judge(
      { kind: 'present' },
      aRun({ stdout: anAgentReport({ counts: { NoCoverage: 1 } }) }),
    );
    expect(judgement.kind).toBe('result');
  });

  it('(error) 変異を加える前のテストが失敗 → 実行エラー', () => {
    const judgement = judge({ kind: 'present' }, aRun({ exitCode: 4, stderr: 'the test failed' }));
    expect(judgement.kind).toBe('error');
  });

  it('(error) mutator が未導入 → 手動セットアップを要する実行エラー', () => {
    const judgement = judge({ kind: 'missing' }, aRun());
    expect(judgement.kind).toBe('error');
    expect(judgement).toHaveProperty(
      'detail',
      expect.stringContaining('pnpm add -D @mizchi/mutator'),
    );
  });

  it('(happy) 変異が実行された → 実行結果', () => {
    const judgement = judge(
      { kind: 'present' },
      aRun({ stdout: anAgentReport({ counts: { Killed: 2, Survived: 1 }, gaps: [aGap()] }) }),
    );
    expect(judgement).toEqual({
      kind: 'result',
      report: {
        selectionReasons: [],
        counts: { Killed: 2, Survived: 1 },
        gaps: [
          {
            key: 'k1',
            reason: 'notDetected',
            file: 'lib/a.ts',
            line: 4,
            original: 'a > b',
            replacement: 'a >= b',
          },
        ],
      },
    });
  });

  it('(happy) テストの変更を根拠に選ばれた変異 → 理由がレポートに残る', () => {
    const judgement = judge(
      { kind: 'present' },
      aRun({
        stdout: anAgentReport({
          counts: { Killed: 1 },
          reasons: [{ key: 'k1', reason: 'changedTest', tests: ['src/a.test.ts#[harness] x'] }],
        }),
      }),
    );
    expect(judgement).toHaveProperty('report.selectionReasons', [
      { key: 'k1', tests: ['src/a.test.ts#[harness] x'] },
    ]);
  });

  it('(error) レポートが JSON でない → 実行エラー', () => {
    expect(judge({ kind: 'present' }, aRun({ stdout: 'no report' })).kind).toBe('error');
  });
});
