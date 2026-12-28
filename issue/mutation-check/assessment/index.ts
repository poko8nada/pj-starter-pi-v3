import { classifyGaps } from './classify.ts';
import type { ChangedLines } from '../range/index.ts';
import type { Reason, Variant } from './types.ts';
import type { MutationReport, MutationWarning } from '../../../tooling/mutator/index.ts';

interface GapGroup {
  readonly file: string;
  readonly line: number;
  readonly reasons: readonly Reason[];
  readonly variants: readonly Variant[];
}

export interface WorkReport {
  readonly score: number | null;
  readonly counts: Readonly<Record<string, number>>;
  readonly warnings: readonly MutationWarning[];
  readonly comparison: 'available' | 'unavailable';
  readonly actionableCount: number;
  readonly actionable: readonly GapGroup[];
  readonly reference: number;
  readonly childProcessTest: number;
}

/** 同じファイル・開始行・抽出理由ごとにまとめ、詳細は元のレポートに残す。 */
function groupGaps(selected: ReturnType<typeof classifyGaps>): readonly GapGroup[] {
  const groups = new Map<string, GapGroup & { readonly variants: Variant[] }>();
  for (const { gap, reasons } of selected) {
    const {
      file,
      line,
      key,
      column,
      original,
      replacement,
      coveredByCount,
      simplify,
      childProcess,
    } = gap;
    const id = JSON.stringify([file, line, reasons]);
    const variant: Variant = {
      key,
      column,
      gap: gap.gap,
      original,
      replacement,
      coveredByCount,
      ...(simplify ? { simplify } : {}),
      ...(childProcess ? { childProcess } : {}),
    };
    const group = groups.get(id);
    if (group) group.variants.push(variant);
    else groups.set(id, { file, line, reasons, variants: [variant] });
  }
  return [...groups.values()];
}

export function extractReport(
  report: MutationReport,
  changes: ReadonlyMap<string, readonly ChangedLines[]>,
): WorkReport {
  const regressions = new Set<string>();
  for (const finding of report.findings) {
    if (finding.kind === 'detectionRegression' && finding.key !== undefined) {
      regressions.add(finding.key);
    }
  }
  const selected = classifyGaps({ gaps: report.gaps, changes, regressions });
  const warnings = report.warnings.filter((warning) => warning.kind !== 'childProcessTest');
  return {
    score: report.score,
    counts: report.counts,
    actionableCount: selected.length,
    actionable: groupGaps(selected),
    comparison: report.comparison,
    reference: report.gaps.length - selected.length,
    childProcessTest: report.warnings.length - warnings.length,
    warnings,
  };
}

const TABLE_HEADER = [
  '| ID | File | Line | Key | Reason | Mutation | Gap | Simplify | Cov |',
  '| --- | --- | --- | --- | --- | --- | --- | --- | --- |',
];

const CODE_LIMIT = 40;

/** 表のセルを崩さないよう、改行と縦棒を逃がす。長いコードは末尾を省く。 */
function code(value: string): string {
  const escaped = value.replaceAll('\r\n', '\n').replaceAll('\n', '\\n').replaceAll('|', '\\|');
  const text = escaped.length > CODE_LIMIT ? `${escaped.slice(0, CODE_LIMIT)}…` : escaped;
  return text.includes('`') ? `\`\` ${text} \`\`` : `\`${text}\``;
}

/** 変異の添字を小文字の英字列にする（0→a、25→z、26→aa） */
function lettersOf(index: number): string {
  let n = index;
  let letters = '';
  for (;;) {
    letters = String.fromCharCode(97 + (n % 26)) + letters;
    n = Math.floor(n / 26) - 1;
    if (n < 0) {
      return letters;
    }
  }
}

/** 候補を1変異1行の表にする。ID はグループ番号と変異の英字で、表の上書き後も判断を照合する。 */
export function candidatesTable(report: WorkReport): string {
  const lines = [...TABLE_HEADER];
  let previousFile: string | null = null;
  for (const [groupIndex, group] of report.actionable.entries()) {
    const number = String(groupIndex + 1).padStart(2, '0');
    for (const [variantIndex, variant] of group.variants.entries()) {
      const first = variantIndex === 0;
      const id = `${number}${lettersOf(variantIndex)}`;
      const file = first && group.file !== previousFile ? group.file : '';
      const line = first ? String(group.line) : '';
      const reason = first ? group.reasons.join(', ') : '';
      const mutation = `${code(variant.original)} → ${code(variant.replacement)}`;
      const simplify = variant.simplify ?? '-';
      const cov = `${variant.coveredByCount}${variant.childProcess ? ' (childProcess)' : ''}`;
      lines.push(
        `| ${id} | ${file} | ${line} | ${variant.key} | ${reason} | ${mutation} | ${variant.gap} | ${simplify} | ${cov} |`,
      );
    }
    previousFile = group.file;
  }
  return lines.join('\n');
}
