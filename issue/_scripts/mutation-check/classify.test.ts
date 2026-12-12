import { describe, expect, it } from 'vitest';
import { classifyGaps, type AgentGap } from './classify.ts';

/** 変異の 1 件。省略した項目は lib/a.ts の指摘になる */
function aGap(parts: Partial<AgentGap> = {}): AgentGap {
  return {
    key: 'k1',
    gap: 'notDetected',
    file: 'lib/a.ts',
    line: 4,
    ...parts,
  };
}

describe('classifyGaps', () => {
  it('(happy) 変異のファイルが issue の差分にある → 対応対象', () => {
    const result = classifyGaps({ gaps: [aGap()], files: ['lib/a.ts'], tests: [], reasons: [] });
    expect(result.actionable).toHaveLength(1);
    expect(result.reference).toHaveLength(0);
  });

  it('(happy) 変異を選んだテストが issue の差分にある → 対応対象', () => {
    const result = classifyGaps({
      gaps: [aGap({ file: 'lib/z.ts' })],
      files: ['lib/a.test.ts'],
      tests: ['lib/a.test.ts'],
      reasons: [{ key: 'k1', tests: ['lib/a.test.ts#[harness] behaves'] }],
    });
    expect(result.actionable).toHaveLength(1);
  });

  it('(boundary) 変更したテストが別の変異を選んだ → 参考', () => {
    const result = classifyGaps({
      gaps: [aGap({ file: 'lib/z.ts' })],
      files: ['lib/a.test.ts'],
      tests: ['lib/a.test.ts'],
      reasons: [{ key: 'k2', tests: ['lib/a.test.ts#[harness] behaves'] }],
    });
    expect(result.actionable).toHaveLength(0);
    expect(result.reference).toHaveLength(1);
  });
});
