/** 対応対象かどうかを、対応する根拠から決める。 */
import type { MutationGap } from '../../../../tooling/mutator/index.ts';
import type { Reason } from './types.ts';
import type { ChangedLines } from '../range/index.ts';

interface ClassifyInput {
  readonly gaps: readonly MutationGap[];
  readonly changes: ReadonlyMap<string, readonly ChangedLines[]>;
  readonly regressions: ReadonlySet<string>;
}

interface ClassifiedGap {
  readonly gap: MutationGap;
  readonly reasons: readonly Reason[];
}

/** 対応対象は変更行に重なる変異、検出能力が低下した変異、重要な変異。 */
export function classifyGaps({
  gaps,
  changes,
  regressions,
}: ClassifyInput): readonly ClassifiedGap[] {
  const selected: ClassifiedGap[] = [];
  for (const gap of gaps) {
    const reasons: Reason[] = [];
    const last = gap.line + gap.original.split('\n').length - 1;
    if (changes.get(gap.file)?.some((range) => gap.line <= range.last && range.first <= last)) {
      reasons.push('changed');
    }
    if (regressions.has(gap.key)) reasons.push('regression');
    if (gap.critical) reasons.push('critical');
    if (reasons.length > 0) selected.push({ gap, reasons });
  }
  return selected;
}
