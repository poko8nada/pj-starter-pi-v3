/** 対応対象かどうかを、対応する根拠から決める。 */
import type { AgentGap } from './types.ts';
import type { ChangedLines } from './range.ts';

interface ClassifyInput {
  readonly gaps: readonly AgentGap[];
  readonly changes: ReadonlyMap<string, readonly ChangedLines[]>;
  readonly regressions: ReadonlySet<string>;
}

/** 対応対象は変更行に重なる変異、検出能力が低下した変異、重要な変異。 */
export function classifyGaps({ gaps, changes, regressions }: ClassifyInput): readonly AgentGap[] {
  return gaps.filter((gap) => {
    if (gap.critical || regressions.has(gap.key)) return true;
    const last = gap.line + gap.original.split('\n').length - 1;
    return changes.get(gap.file)?.some((range) => gap.line <= range.last && range.first <= last);
  });
}
