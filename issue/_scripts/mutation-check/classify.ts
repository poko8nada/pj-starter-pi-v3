/** 検査に選ばれた理由と、今回の issue で対応する根拠を区別する。 */
export interface AgentGap {
  readonly key: string;
  readonly file: string;
  readonly gap: string;
  readonly line: number;
  readonly original: string;
  readonly critical?: boolean;
}

export interface ChangedLines {
  readonly first: number;
  readonly last: number;
}

/** コンテキストなしの Git 差分から、変更後の行だけを取り出す。 */
export function changedLines(patch: string): ChangedLines[] {
  const ranges: ChangedLines[] = [];
  for (const match of patch.matchAll(/^@@ -\d+(?:,\d+)? \+(\d+)(?:,(\d+))? @@/gm)) {
    const first = Number(match[1]);
    const count = Number(match[2] ?? 1);
    if (count > 0) ranges.push({ first, last: first + count - 1 });
  }
  return ranges;
}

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
